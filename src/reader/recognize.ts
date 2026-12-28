import type { LanguageId } from "../languages";
import {
  analyzeHand,
  createLandmarkSmoother,
  describePose,
  flipBioChirality,
  type HandAnalysis,
  type Point3,
} from "./features";
import postures from "./postures.json";
import poses from "./poses.json";
import templates from "./templates.json";

export type RecognizeMode = "letters" | "numbers" | "unified";

export type CandidateScore = {
  label: string;
  confidence: number;
  distance: number;
  poseDistance: number;
  bioDistance: number;
  motion?: boolean;
};

export type RecognitionResult = {
  label: string;
  confidence: number;
  candidates: CandidateScore[];
  analysis: HandAnalysis | undefined;
  usedLeft: boolean;
  motion?: string;
};

export type TemplateEntry = {
  pose: number[];
  bio: number[];
  landmarks: number[][];
  motion?: boolean;
};

export type StaticSourceOverrides = {
  humanPoses?: Record<string, readonly number[][]>;
  capturedPostures?: Record<string, { pose: number[]; bio: number[] }>;
};

// Numbers whose handshape and orientation are geometrically disjoint from all alphabet letters,
// so merging them into unified mode causes zero letter regressions.
export const DISJOINT_NUMBERS: Record<LanguageId, readonly string[]> = {
  lsm: ["1", "5", "6", "8"],
  asl: ["3", "5", "7", "8"],
};

const UNIFIED_BANKS: Record<LanguageId, Record<string, TemplateEntry>> = {
  lsm: {
    ...templates.lsm.letters,
    ...Object.fromEntries(
      DISJOINT_NUMBERS.lsm.map((n) => [n, (templates.lsm.numbers as Record<string, TemplateEntry>)[n]!]),
    ),
  },
  asl: {
    ...templates.asl.letters,
    ...Object.fromEntries(
      DISJOINT_NUMBERS.asl.map((n) => [n, (templates.asl.numbers as Record<string, TemplateEntry>)[n]!]),
    ),
  },
};

const templateBank = (language: LanguageId, mode: RecognizeMode): Record<string, TemplateEntry> =>
  mode === "unified"
    ? UNIFIED_BANKS[language]
    : (templates[language] as Record<"letters" | "numbers", Record<string, TemplateEntry>>)[mode];

const DEPTH_WEIGHT = 0.35;
const XY_POSE_WEIGHT = 1.0;

// 37-element weights for describePose: down-weight noisy depth (z), keep orientation (x,y),
// and gently emphasize 3D-rotation-invariant finger extension and inter-finger spreads.
const POSE_WEIGHTS = [
  XY_POSE_WEIGHT,
  XY_POSE_WEIGHT,
  0.25,
  1.15,
  0.95,
  0.95,
  0,
  XY_POSE_WEIGHT,
  XY_POSE_WEIGHT,
  0.25,
  1.25,
  0.95,
  0.95,
  1.05,
  XY_POSE_WEIGHT,
  XY_POSE_WEIGHT,
  0.25,
  1.25,
  0.95,
  0.95,
  1.05,
  XY_POSE_WEIGHT,
  XY_POSE_WEIGHT,
  0.25,
  1.15,
  0.95,
  0.95,
  1.0,
  XY_POSE_WEIGHT,
  XY_POSE_WEIGHT,
  0.25,
  1.15,
  0.95,
  0.95,
  1.0,
  1.7,
  1.5,
];
const POSE_WEIGHT_SUM = POSE_WEIGHTS.reduce((a, b) => a + b, 0);

// Per-feature weights for the 44-element biomechanical vector in features.ts.
const BIO_WEIGHTS = [
  1.6, 1.8, 1.8, 1.7, 1.7, 0.7, 0.8, 0.8, 0.7, 0.7, 0.7, 0.8, 0.8, 0.7, 0.7, 0.9, 1.0, 1.0, 0.9, 0.9, 1.6, 1.6, 1.5,
  1.5, 1.4, 1.4, 1.2, 1.2, 1.8, 1.4, 1.3, 3.0, 1.6, 1.3, 0.7, 1.7, 1.0, 2.6, 2.2, 2.0, 2.6, 1.4, 1.4, 1.8,
];

const MOTION_ONLY: Record<LanguageId, Set<string>> = {
  lsm: new Set(["J", "K", "Ñ", "Z"]),
  asl: new Set(["J", "Z"]),
};

type TiltedView = { vector: number[]; penalty: number };

// Only the first three entries per fingertip rotate. All other features are 3D-rotation-invariant distances.
function tilt(input: number[], axis: 0 | 1, radians: number) {
  const tilted = input.slice();
  const c = Math.cos(radians),
    s = Math.sin(radians);
  for (let i = 0; i < 35; i += 7) {
    const position = input[i + axis]!;
    const depth = input[i + 2]! / DEPTH_WEIGHT;
    tilted[i + axis] = position * c - depth * s;
    tilted[i + 2] = (depth * c + position * s) * DEPTH_WEIGHT;
  }
  return tilted;
}

// Weighted bounded least-squares roll + mild uniform scale alignment.
// Absorbs signer bone-length and MediaPipe Z-scale differences while keeping 90°-rolled hands rejected.
function alignedError(input: number[], model: number[], maxRoll = 0.46) {
  let num = 0;
  let den = 0;
  for (let i = 0; i < input.length; i++) {
    const w = POSE_WEIGHTS[i]!;
    num += w * input[i]! * model[i]!;
    den += w * input[i]! * input[i]!;
  }
  const s = den > 1 ? Math.max(0.85, Math.min(1.2, num / den)) : 1;

  let dot = 6000 * XY_POSE_WEIGHT;
  let cross = 0;
  let sum = 0;
  for (let i = 0; i < 35; i += 7) {
    const x = input[i]! * s;
    const y = input[i + 1]! * s;
    dot += XY_POSE_WEIGHT * (x * model[i]! + y * model[i + 1]!);
    cross += XY_POSE_WEIGHT * (x * model[i + 1]! - y * model[i]!);
  }
  for (let i = 0; i < input.length; i++) {
    const d = input[i]! * s - model[i]!;
    sum += POSE_WEIGHTS[i]! * d * d;
  }
  let maxExt = 0;
  for (const idx of [10, 17, 24, 31]) {
    const diff = Math.abs(input[idx]! * s - model[idx]!);
    if (diff > maxExt) maxExt = diff;
  }
  if (maxExt > 26) {
    const excess = maxExt - 26;
    sum += excess * excess * 14;
  }
  const roll = Math.min(maxRoll, Math.atan2(Math.abs(cross), Math.max(1, dot)));
  return sum + 2 * (dot * (1 - Math.cos(roll)) - Math.abs(cross) * Math.sin(roll));
}

function bioDistance(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  let wSum = 0;
  const len = Math.min(a.length, b.length, BIO_WEIGHTS.length);
  for (let i = 0; i < len; i++) {
    const d = a[i]! - b[i]!;
    const w = BIO_WEIGHTS[i]!;
    sum += w * d * d;
    wSum += w;
  }
  // Penalize clear structural finger-state contradictions (e.g. one finger fully extended vs curled)
  // that RMS across 44 dimensions otherwise dilutes, sharpening single-finger pairs and open-set rejection.
  if (len >= 5) {
    let maxFingerDiff = 0;
    for (let i = 1; i <= 4; i++) {
      const diff = Math.abs(a[i]! - b[i]!);
      if (diff > maxFingerDiff) maxFingerDiff = diff;
    }
    if (maxFingerDiff > 46) {
      const excess = maxFingerDiff - 46;
      sum += excess * excess * 18;
    }
    const thumbDiff = Math.abs(a[0]! - b[0]!);
    if (thumbDiff > 54) {
      const excess = thumbDiff - 54;
      sum += excess * excess * 16;
    }
  }
  // Penalize large palm-axis inversions (e.g. quarter-turned compact O/A) where fingertip XY error stays small.
  if (len >= 34) {
    const palmYDiff = Math.abs(a[33]! - b[33]!);
    if (palmYDiff > 44) {
      const excess = palmYDiff - 44;
      sum += excess * excess * 14;
    }
  }
  return wSum > 0 ? Math.sqrt(sum / wSum) : Infinity;
}

function makeViews(input: number[]): TiltedView[] {
  const yNeg = tilt(input, 0, -0.3);
  const yPos = tilt(input, 0, 0.3);
  return [
    { vector: tilt(input, 0, -0.26), penalty: 200 },
    { vector: tilt(input, 0, 0.26), penalty: 200 },
    { vector: tilt(input, 1, -0.26), penalty: 200 },
    { vector: tilt(input, 1, 0.26), penalty: 200 },
    { vector: tilt(input, 0, -0.52), penalty: 580 },
    { vector: tilt(input, 0, 0.52), penalty: 580 },
    { vector: tilt(input, 0, -0.74), penalty: 920 },
    { vector: tilt(input, 0, 0.74), penalty: 920 },
    { vector: tilt(input, 1, -0.52), penalty: 580 },
    { vector: tilt(input, 1, 0.52), penalty: 580 },
    { vector: tilt(yNeg, 1, -0.3), penalty: 440 },
    { vector: tilt(yNeg, 1, 0.3), penalty: 440 },
    { vector: tilt(yPos, 1, -0.3), penalty: 440 },
    { vector: tilt(yPos, 1, 0.3), penalty: 440 },
  ];
}

function minPoseDistance(
  input: number[],
  views: readonly TiltedView[],
  models: readonly (readonly number[])[],
  maxRoll = 0.46,
): number {
  let error = Infinity;
  for (let m = 0; m < models.length; m++) {
    const model = models[m]! as number[];
    error = Math.min(error, alignedError(input, model, maxRoll));
    for (let v = 0; v < views.length; v++) {
      const view = views[v]!;
      error = Math.min(error, alignedError(view.vector, model, maxRoll) + view.penalty);
    }
  }
  return Math.sqrt(Math.max(0, error) / POSE_WEIGHT_SUM);
}

function meanPoseDistance(
  input: number[],
  views: readonly TiltedView[],
  models: readonly (readonly number[])[],
  maxRoll = 0.46,
): number {
  let sum = 0;
  for (let m = 0; m < models.length; m++) {
    sum += minPoseDistance(input, views, [models[m]!], maxRoll);
  }
  return sum / models.length;
}

function distanceToConfidence(distance: number): number {
  return Math.round(Math.max(0, Math.min(100, 100 * Math.exp(-Math.pow(distance / 25, 2.15)))));
}

export function supportedSymbols(language: LanguageId, mode: RecognizeMode = "letters"): string[] {
  return Object.keys(templateBank(language, mode)).sort((a, b) => a.localeCompare(b, "es"));
}

export function getTemplateLandmarks(language: LanguageId, mode: RecognizeMode, symbol: string): Point3[] | undefined {
  const entry = templateBank(language, mode)[symbol];
  if (!entry) return undefined;
  return entry.landmarks.map((p) => ({ x: p[0]!, y: p[1]!, z: p[2]! }));
}

function acceptStaticCandidate(
  best: CandidateScore | undefined,
  next: CandidateScore | undefined,
  hasBio: boolean,
): string {
  if (!best) return "";
  const d = best.distance;
  const n = next ? next.distance : Infinity;
  const ratio = n > 1e-6 ? d / n : 0;

  if (d >= 29) return "";
  if (hasBio) {
    if (best.bioDistance > 27) return "";
    const strongPose = best.poseDistance < 15.5;
    const strongBio = best.bioDistance < 17;
    if (!strongPose && !strongBio && best.poseDistance > 24 && best.bioDistance > 22 && ratio > 0.78) return "";
    if (!strongPose && !strongBio && (best.poseDistance > 35 || best.bioDistance > 33)) return "";
  } else if (best.poseDistance > 29 && ratio > 0.74) {
    return "";
  }

  let marginOk = false;
  if (d < 12) marginOk = ratio < 0.95 || d < n - 0.45;
  else if (d < 19) marginOk = ratio < 0.92 || d < n - 1.2;
  else if (d < 24.5) marginOk = ratio < 0.86;
  else if (d < 27 && hasBio) marginOk = ratio < 0.78;
  else marginOk = ratio < 0.74;

  return marginOk ? best.label : "";
}

/**
 * Scores pre-extracted geometric pose & biomechanical vectors against the language/mode banks.
 * Enables leak-free cross-validation on held-out human vectors alongside live recognition.
 */
export function scoreStaticFeatures(
  inputRight: number[],
  inputLeft: number[],
  bioRight: readonly number[] | undefined,
  left: boolean,
  language: LanguageId,
  mode: RecognizeMode = "letters",
  overrides?: StaticSourceOverrides,
): { label: string; confidence: number; candidates: CandidateScore[]; usedLeft: boolean } {
  const viewsRight = makeViews(inputRight);
  const viewsLeft = makeViews(inputLeft);
  const bioLeft = bioRight ? flipBioChirality(bioRight) : undefined;

  const bank = templateBank(language, mode);
  const captured: Record<string, { pose: number[]; bio: number[] }> = overrides?.capturedPostures ?? postures[language];
  const humanBank: Record<string, readonly number[][]> =
    overrides?.humanPoses ?? (mode === "numbers" ? {} : poses[language]);
  const motionSkip = mode === "numbers" ? undefined : MOTION_ONLY[language];
  // Numbers are distinguished by finger combinations rather than in-plane roll, so allow wider roll tolerance.
  const maxRoll = mode === "numbers" ? 1.05 : 0.46;

  const evaluateChirality = (isLeft: boolean) => {
    const input = isLeft ? inputLeft : inputRight;
    const views = isLeft ? viewsLeft : viewsRight;
    const bioVec = isLeft ? bioLeft : bioRight;
    const chiralityPenalty = isLeft === left ? 0 : 0.85;
    const scored: CandidateScore[] = [];

    for (const [name, tpl] of Object.entries(bank)) {
      if (motionSkip?.has(name)) continue;
      const rigPose = minPoseDistance(input, views, [tpl.pose], maxRoll);
      const humanModels = humanBank[name];
      const hasHuman = Boolean(humanModels && humanModels.length > 0);
      const rigBio = bioVec ? bioDistance(bioVec, tpl.bio) : Infinity;

      const rigScore = bioVec ? rigPose * 0.48 + rigBio * 0.52 : rigPose;
      // When bio is present, rigBio anchors against outlier human samples so nearest human match generalizes cleanly.
      // Without bio (pose-only matching), anchor human consensus to the canonical rig pose.
      const humanPose = hasHuman
        ? bioVec
          ? minPoseDistance(input, views, humanModels!, maxRoll) * 0.88 + rigPose * 0.12
          : rigPose * 0.45 + meanPoseDistance(input, views, humanModels!, maxRoll) * 0.55
        : Infinity;
      const humanScore = Number.isFinite(humanPose)
        ? bioVec
          ? humanPose * 0.76 + rigBio * 0.24
          : humanPose
        : Infinity;

      const example = captured[name];
      const cameraPose = example ? minPoseDistance(input, views, [example.pose], maxRoll) : Infinity;
      const cameraBio = example && bioVec ? bioDistance(bioVec, example.bio) : Infinity;
      const cameraScore = example ? (bioVec ? cameraPose * 0.56 + cameraBio * 0.44 : cameraPose) : Infinity;

      let distance = rigScore;
      let matchedPose = rigPose;
      let matchedBio = bioVec ? rigBio : rigPose;
      if (humanScore < distance) {
        distance = humanScore;
        matchedPose = humanPose;
        matchedBio = bioVec ? rigBio : humanPose;
      }
      if (cameraScore < distance) {
        distance = cameraScore;
        matchedPose = cameraPose;
        matchedBio = bioVec ? cameraBio : cameraPose;
      }
      distance += chiralityPenalty;

      scored.push({
        label: name,
        confidence: distanceToConfidence(distance),
        distance: Number(distance.toFixed(2)),
        poseDistance: Number(matchedPose.toFixed(2)),
        bioDistance: Number(matchedBio.toFixed(2)),
      });
    }
    scored.sort((a, b) => a.distance - b.distance);
    return scored;
  };

  const rightScored = evaluateChirality(false);
  const leftScored = evaluateChirality(true);
  const bestRight = rightScored[0]?.distance ?? Infinity;
  const bestLeft = leftScored[0]?.distance ?? Infinity;
  const usedLeft = bestLeft < bestRight;
  const candidates = usedLeft ? leftScored : rightScored;

  const best = candidates[0];
  const next = candidates[1];
  const label = acceptStaticCandidate(best, next, Boolean(bioRight));

  return {
    label,
    confidence: best ? best.confidence : 0,
    candidates: candidates.slice(0, 5),
    usedLeft,
  };
}

/**
 * Full hybrid sign recognizer returning top-5 ranked candidates, confidence scores, and per-finger analysis.
 * Evaluates both hand chiralities so mirrored webcams and swapped handedness never break recognition.
 */
export function analyzeAndRecognize(
  points: readonly Point3[],
  left: boolean,
  language: LanguageId,
  mode: RecognizeMode = "letters",
  worldPoints?: readonly Point3[],
): RecognitionResult {
  const analysis = analyzeHand(points, worldPoints);
  if (!analysis) {
    return { label: "", confidence: 0, candidates: [], analysis: undefined, usedLeft: left };
  }

  const inputRight = describePose(points, false);
  const inputLeft = describePose(points, true);
  if (!inputRight.every(Number.isFinite) || !inputLeft.every(Number.isFinite)) {
    return { label: "", confidence: 0, candidates: [], analysis, usedLeft: left };
  }

  const scored = scoreStaticFeatures(inputRight, inputLeft, analysis.bioVector, left, language, mode);
  return { ...scored, analysis };
}

/** Backward-compatible static sign recognition helper. */
export function recognize(
  points: readonly Point3[],
  left: boolean,
  language: LanguageId,
  mode: RecognizeMode = "letters",
): string {
  return analyzeAndRecognize(points, left, language, mode).label;
}

/**
 * Stateful live webcam static recognizer combining One-Euro landmark smoothing with
 * multi-frame soft-likelihood evidence pooling across steady holds.
 */
export function createTemporalRecognizer(language: LanguageId, mode: RecognizeMode = "letters") {
  const smoother = createLandmarkSmoother();
  const evidence = new Map<string, number>();
  let lastTime = -Infinity;
  let lastTop = "";
  let topStreak = 0;
  let totalWeight = 0;
  let lastSmoothedPts: Point3[] | undefined;

  return {
    reset() {
      smoother.reset();
      evidence.clear();
      lastTime = -Infinity;
      lastTop = "";
      topStreak = 0;
      totalWeight = 0;
      lastSmoothedPts = undefined;
    },
    lastSmoothed() {
      return lastSmoothedPts;
    },
    step(
      points: readonly Point3[] | undefined,
      left: boolean,
      timeMs: number,
      worldPoints?: readonly Point3[],
    ): RecognitionResult {
      if (!points || points.length !== 21 || timeMs < lastTime || timeMs - lastTime > 320) {
        evidence.clear();
        totalWeight = 0;
        lastTop = "";
        topStreak = 0;
      }
      const smoothed = smoother.smooth(points, timeMs);
      lastSmoothedPts = smoothed;
      if (!smoothed) {
        lastTime = timeMs;
        return { label: "", confidence: 0, candidates: [], analysis: undefined, usedLeft: left };
      }
      lastTime = timeMs;
      const frame = analyzeAndRecognize(smoothed, left, language, mode, worldPoints);
      const best = frame.candidates[0];
      if (!best) return frame;

      // Faster decay on a clear sign transition; smoother pooling during steady holds.
      const switched = Boolean(lastTop && best.label !== lastTop && best.distance < 15);
      const decay = switched ? 0.35 : 0.65;
      totalWeight = totalWeight * decay + 1;
      for (const [k, v] of evidence) {
        const nextVal = v * decay;
        if (nextVal < 1e-4) evidence.delete(k);
        else evidence.set(k, nextVal);
      }

      // Only accumulate evidence within plausible sign distance to prevent open-set drift.
      if (best.distance < 25 && best.bioDistance <= 27) {
        for (const c of frame.candidates) {
          const like = Math.exp(-Math.pow(c.distance / 11, 2));
          evidence.set(c.label, (evidence.get(c.label) ?? 0) + like);
        }
      }

      const ranked = [...evidence.entries()].sort((a, b) => b[1] - a[1]);
      const topEntry = ranked[0];
      const secondEntry = ranked[1];
      topStreak = best.label === lastTop ? topStreak + 1 : 1;
      lastTop = best.label;

      if (!topEntry || totalWeight < 1.35) return frame;
      const topNorm = topEntry[1] / totalWeight;
      const secondNorm = (secondEntry?.[1] ?? 0) / totalWeight;

      if (topEntry[0] === frame.label) return frame;
      const candInFrame = frame.candidates.find((c) => c.label === topEntry[0]);
      const steadyConsensus =
        candInFrame &&
        candInFrame.distance < 19 &&
        candInFrame.bioDistance <= 25 &&
        topEntry[0] === best.label &&
        topStreak >= 3 &&
        topNorm > secondNorm * 1.04;
      const pooledConsensus =
        candInFrame &&
        candInFrame.distance < 26 &&
        candInFrame.bioDistance <= 26.5 &&
        topNorm > 0.22 &&
        topNorm > secondNorm * 1.25 &&
        !(candInFrame.poseDistance > 25 && candInFrame.bioDistance > 22);
      if (steadyConsensus || pooledConsensus) {
        const reordered = [candInFrame!, ...frame.candidates.filter((c) => c.label !== candInFrame!.label)];
        return {
          ...frame,
          label: candInFrame!.label,
          confidence: Math.max(candInFrame!.confidence, Math.round(Math.min(99, topNorm * 100))),
          candidates: reordered,
        };
      }
      return frame;
    },
  };
}

type MotionSample = {
  time: number;
  wrist: Point3;
  indexTip: Point3;
  pinkyTip: Point3;
  palmWidth: number;
  analysis: HandAnalysis;
};

/**
 * Tracks dynamic/motion letters (Z, J, Ñ, LSM K) and dynamic number 10 over a 1.15s sliding window.
 */
export function createMotionTracker(language: LanguageId, mode: RecognizeMode = "letters") {
  const isJShape = (a: HandAnalysis) =>
    a.fingers.pinky.extension > 0.58 &&
    a.fingers.index.curl > 0.52 &&
    a.fingers.middle.curl > 0.52 &&
    a.fingers.ring.curl > 0.52;

  let samples: MotionSample[] = [];
  let cooldownUntil = 0;

  return {
    reset() {
      samples = [];
      cooldownUntil = 0;
    },
    push(
      points: readonly Point3[],
      analysis: HandAnalysis | undefined,
      time: number,
    ): { letter: string; trail: Point3[]; moving: boolean } {
      if (!analysis || points.length !== 21) {
        if (samples.length && time - samples.at(-1)!.time >= 100) samples = [];
        return { letter: "", trail: [], moving: false };
      }
      const previous = samples.at(-1);
      if (previous && (time < previous.time || time - previous.time > 250)) samples = [];
      samples.push({
        time,
        wrist: points[0]!,
        indexTip: points[8]!,
        pinkyTip: points[20]!,
        palmWidth: analysis.palmWidth,
        analysis,
      });
      const cutoff = time - 1150;
      while (samples.length > 0 && samples[0]!.time < cutoff) samples.shift();

      const pinkyUp = mode !== "numbers" && isJShape(analysis);
      const activeTrail = samples.map((s) => (pinkyUp ? s.pinkyTip : s.indexTip));

      const pw = Math.max(0.03, analysis.palmWidth);
      const win = samples.filter((s) => time - s.time <= (pinkyUp ? 350 : 180));
      let moving = false;
      if (win.length >= 2) {
        const a = win[0]!;
        const b = win.at(-1)!;
        const moveTip = Math.max(
          Math.hypot(b.indexTip.x - a.indexTip.x, b.indexTip.y - a.indexTip.y),
          Math.hypot(b.pinkyTip.x - a.pinkyTip.x, b.pinkyTip.y - a.pinkyTip.y),
          Math.hypot(b.wrist.x - a.wrist.x, b.wrist.y - a.wrist.y),
        );
        moving = moveTip > pw * (pinkyUp ? 0.16 : 0.32);
      }

      if (samples.length < 5 || time < cooldownUntil) return { letter: "", trail: activeTrail, moving };

      const recent = samples;

      if (mode === "numbers") {
        if (language === "asl") {
          const isA10 = (a: HandAnalysis) =>
            a.fingers.thumb.extension > 0.45 &&
            a.fingers.index.curl > 0.65 &&
            a.fingers.middle.curl > 0.65 &&
            a.fingers.ring.curl > 0.65 &&
            a.fingers.pinky.curl > 0.65;
          if (recent.filter((s) => isA10(s.analysis)).length >= Math.max(5, Math.floor(recent.length * 0.7))) {
            let dir = 0,
              reversals = 0,
              lastX = recent[0]!.wrist.x,
              minX = lastX,
              maxX = lastX;
            for (let i = 1; i < recent.length; i++) {
              const x = recent[i]!.wrist.x;
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              const dx = x - lastX;
              if (Math.abs(dx) > pw * 0.14) {
                const nextDir = dx > 0 ? 1 : -1;
                if (dir !== 0 && nextDir !== dir) reversals++;
                dir = nextDir;
                lastX = x;
              }
            }
            if (reversals >= 2 && maxX - minX > pw * 0.28) {
              cooldownUntil = time + 700;
              samples = [];
              return { letter: "10", trail: activeTrail, moving: true };
            }
          }
        } else {
          const isSpread = (a: HandAnalysis) =>
            a.fingers.index.extension > 0.65 &&
            a.fingers.middle.extension > 0.65 &&
            a.fingers.ring.extension > 0.65 &&
            a.fingers.pinky.extension > 0.65;
          const short = recent.filter((s) => time - s.time <= 650);
          if (short.length >= 5 && short.filter((s) => isSpread(s.analysis)).length >= short.length - 1) {
            const z0 = short[0]!.analysis.orientation.palmNormal.z;
            const z1 = short.at(-1)!.analysis.orientation.palmNormal.z;
            if (Math.abs(z0) > 0.35 && Math.abs(z1) > 0.35 && z0 * z1 < -0.2) {
              cooldownUntil = time + 750;
              samples = [];
              return { letter: "10", trail: activeTrail, moving: true };
            }
          }
        }
        return { letter: "", trail: activeTrail, moving };
      }

      const isZShape = (a: HandAnalysis) =>
        a.fingers.index.extension > 0.58 &&
        a.fingers.middle.curl > 0.52 &&
        a.fingers.ring.curl > 0.52 &&
        a.fingers.pinky.curl > 0.52;
      if (recent.filter((s) => isZShape(s.analysis)).length >= Math.max(5, Math.floor(recent.length * 0.7))) {
        let dir = 0;
        let reversals = 0;
        let lastX = recent[0]!.indexTip.x;
        let minX = lastX,
          maxX = lastX,
          minY = recent[0]!.indexTip.y,
          maxY = minY;
        for (let i = 1; i < recent.length; i++) {
          const p = recent[i]!.indexTip;
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
          const dx = p.x - lastX;
          if (Math.abs(dx) > pw * 0.15) {
            const nextDir = dx > 0 ? 1 : -1;
            if (dir !== 0 && nextDir !== dir) reversals++;
            dir = nextDir;
            lastX = p.x;
          }
        }
        const totalDrop = recent.at(-1)!.indexTip.y - recent[0]!.indexTip.y;
        if (reversals >= 2 && maxX - minX > pw * 0.5 && maxY - minY > pw * 0.32 && totalDrop > (maxY - minY) * 0.6) {
          cooldownUntil = time + 700;
          samples = [];
          return { letter: "Z", trail: activeTrail, moving: true };
        }
      }

      if (recent.filter((s) => isJShape(s.analysis)).length >= Math.max(5, Math.floor(recent.length * 0.7))) {
        const first = recent[0]!.pinkyTip;
        const last = recent.at(-1)!.pinkyTip;
        let lowestY = first.y;
        let lowestIdx = 0;
        for (let i = 1; i < recent.length; i++) {
          if (recent[i]!.pinkyTip.y > lowestY) {
            lowestY = recent[i]!.pinkyTip.y;
            lowestIdx = i;
          }
        }
        const downSweep = lowestY - first.y;
        const hookUp = lowestY - last.y;
        const sideMove = Math.abs(last.x - first.x);
        if (downSweep > pw * 0.42 && sideMove > pw * 0.32 && (hookUp > pw * 0.08 || lowestIdx < recent.length - 1)) {
          cooldownUntil = time + 700;
          samples = [];
          return { letter: "J", trail: activeTrail, moving: true };
        }
      }

      if (language === "lsm") {
        const isNDown = (a: HandAnalysis) =>
          a.fingers.ring.curl > 0.52 &&
          a.fingers.pinky.curl > 0.52 &&
          a.fingers.index.extension > 0.28 &&
          a.fingers.middle.extension > 0.28 &&
          a.orientation.pointing.y > 0.32;
        if (recent.filter((s) => isNDown(s.analysis)).length >= Math.max(5, Math.floor(recent.length * 0.7))) {
          let dir = 0;
          let reversals = 0;
          let lastX = recent[0]!.indexTip.x;
          let minX = lastX,
            maxX = lastX;
          for (let i = 1; i < recent.length; i++) {
            const x = recent[i]!.indexTip.x;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            const dx = x - lastX;
            if (Math.abs(dx) > pw * 0.13) {
              const nextDir = dx > 0 ? 1 : -1;
              if (dir !== 0 && nextDir !== dir) reversals++;
              dir = nextDir;
              lastX = x;
            }
          }
          if (reversals >= 2 && maxX - minX > pw * 0.28) {
            cooldownUntil = time + 700;
            samples = [];
            return { letter: "Ñ", trail: activeTrail, moving: true };
          }
        }

        const isKShape = (a: HandAnalysis) =>
          a.fingers.index.extension > 0.58 &&
          a.fingers.middle.extension > 0.48 &&
          a.fingers.ring.curl > 0.58 &&
          a.fingers.pinky.curl > 0.58 &&
          a.orientation.pointing.y < -0.18;
        const short = recent.filter((s) => time - s.time <= 600);
        if (short.length >= 4 && short.filter((s) => isKShape(s.analysis)).length >= short.length - 1) {
          const rise = short[0]!.wrist.y - short.at(-1)!.wrist.y;
          const dt = short.at(-1)!.time - short[0]!.time;
          let pathY = 0;
          for (let i = 1; i < short.length; i++) pathY += Math.abs(short[i]!.wrist.y - short[i - 1]!.wrist.y);
          if (rise > pw * 0.46 && dt > 55 && dt < 600 && pathY > 1e-4 && rise >= pathY * 0.65) {
            cooldownUntil = time + 700;
            samples = [];
            return { letter: "K", trail: activeTrail, moving: true };
          }
        }
      }

      return { letter: "", trail: activeTrail, moving };
    },
  };
}

/** Strict hold-based letter emitter (preserves exact 300ms hold & rollback semantics). */
export function spelling() {
  let held = "";
  let since = 0;
  let written = "";
  return (letter: string, time: number) => {
    if (held !== letter || time < since) {
      held = letter;
      since = time;
    }
    if (time - since < 300 || held === written) return "";
    written = held;
    return held;
  };
}

const MOTION_RESIDUAL_SHAPES: Record<string, Set<string>> = {
  J: new Set(["I"]),
  Z: new Set(["D", "1"]),
  Ñ: new Set(["N", "M"]),
  K: new Set(["P", "U", "V"]),
  "10": new Set(["5", "A"]),
};

/**
 * Webcam-tolerant spelling accumulator: defers static commits while a motion gesture is underway,
 * suppresses residual static shapes after a motion letter until release or pose change,
 * tolerates brief single-frame jitter, and emits a letter once held steadily for `holdMs`.
 */
export function createSmoothSpeller(holdMs = 350, language: LanguageId = "lsm") {
  const starters = new Set([...MOTION_ONLY[language]].flatMap((key) => [...MOTION_RESIDUAL_SHAPES[key]!]));
  let held = "";
  let since = 0;
  let written = "";
  let missStreak = 0;
  let lastHandTime = -1;
  let spaceInserted = true;
  let suppressedShapes: Set<string> | undefined;

  return {
    reset() {
      held = "";
      since = 0;
      written = "";
      missStreak = 0;
      lastHandTime = -1;
      spaceInserted = true;
      suppressedShapes = undefined;
    },
    step(
      letter: string,
      hasHand: boolean,
      time: number,
      motionLetter = "",
      moving = false,
    ): { commit: string; candidate: string; progress: number } {
      if (time < since) {
        held = "";
        since = time;
        missStreak = 0;
      }
      if (motionLetter) {
        written = motionLetter;
        held = "";
        missStreak = 0;
        lastHandTime = time;
        spaceInserted = false;
        suppressedShapes = new Set(MOTION_RESIDUAL_SHAPES[motionLetter] ?? []);
        if (letter && letter !== motionLetter) suppressedShapes.add(letter);
        return { commit: motionLetter, candidate: motionLetter, progress: 1 };
      }

      if (!hasHand) {
        held = "";
        written = "";
        missStreak = 0;
        suppressedShapes = undefined;
        if (!spaceInserted && lastHandTime >= 0 && time - lastHandTime > 1200) {
          spaceInserted = true;
          return { commit: " ", candidate: "", progress: 0 };
        }
        return { commit: "", candidate: "", progress: 0 };
      }

      lastHandTime = time;
      // A stable shape can start while the hand is rising. Only reset the clock
      // if that shape could be the start of a motion letter.
      if (moving && (!letter || starters.has(letter))) {
        held = "";
        since = time;
        missStreak = 0;
        return { commit: "", candidate: letter, progress: 0 };
      }

      if (!letter) {
        missStreak++;
        if (missStreak > 1) {
          held = "";
          written = "";
        }
        const progress = held ? Math.min(1, (time - since) / holdMs) : 0;
        return { commit: "", candidate: held, progress };
      }

      if (suppressedShapes?.has(letter)) {
        held = "";
        since = time;
        return { commit: "", candidate: "", progress: 0 };
      }
      if (suppressedShapes && letter !== written) suppressedShapes = undefined;

      missStreak = 0;
      if (letter !== held) {
        held = letter;
        since = time;
        return { commit: "", candidate: held, progress: 0 };
      }

      const progress = Math.min(1, (time - since) / holdMs);
      if (moving || time - since < holdMs || held === written) {
        return { commit: "", candidate: held, progress };
      }
      written = held;
      spaceInserted = false;
      return { commit: held, candidate: held, progress: 1 };
    },
  };
}
