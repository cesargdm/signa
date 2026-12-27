import type { LanguageId } from "../languages";
import { analyzeHand, describePose, type HandAnalysis, type Point3 } from "./features";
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

type TemplateEntry = {
  pose: number[];
  bio: number[];
  landmarks: number[][];
  motion?: boolean;
};

// Numbers whose handshape and orientation are geometrically disjoint from all alphabet letters
// (measured min distance >= 20 against every letter template), so merging them causes zero letter regressions.
export const DISJOINT_NUMBERS: Record<LanguageId, readonly string[]> = {
  lsm: ["1", "5", "6", "8"],
  asl: ["3", "5", "7", "8"],
};

const UNIFIED_BANKS: Record<LanguageId, Record<string, TemplateEntry>> = {
  lsm: {
    ...templates.lsm.letters,
    ...Object.fromEntries(DISJOINT_NUMBERS.lsm.map((n) => [n, (templates.lsm.numbers as Record<string, TemplateEntry>)[n]!])),
  },
  asl: {
    ...templates.asl.letters,
    ...Object.fromEntries(DISJOINT_NUMBERS.asl.map((n) => [n, (templates.asl.numbers as Record<string, TemplateEntry>)[n]!])),
  },
};

const templateBank = (language: LanguageId, mode: RecognizeMode): Record<string, TemplateEntry> =>
  mode === "unified"
    ? UNIFIED_BANKS[language]
    : (templates[language] as Record<"letters" | "numbers", Record<string, TemplateEntry>>)[mode];

const DEPTH_WEIGHT = 0.35;

// Per-feature weights for the 35-element biomechanical vector in features.ts:
// [0..4] curls, [5..9] MCP angles, [10..14] PIP angles, [15..19] tip-to-base,
// [20..23] thumb-to-tip, [24..27] thumb-to-PIP, [28..31] spreads & crossing, [32..34] orientation y/z
const BIO_WEIGHTS = [
  1.6, 1.8, 1.8, 1.7, 1.7,
  0.7, 0.8, 0.8, 0.7, 0.7,
  0.7, 0.8, 0.8, 0.7, 0.7,
  0.9, 1.0, 1.0, 0.9, 0.9,
  1.5, 1.5, 1.4, 1.4,
  1.3, 1.3, 1.2, 1.2,
  1.5, 1.3, 1.3, 1.6,
  1.5, 1.3, 0.9,
];
const BIO_WEIGHT_SUM = BIO_WEIGHTS.reduce((a, b) => a + b, 0);

// Motion-only letters that share their starting static handshape with another letter
// (I -> J, 1/D -> Z, N -> Ñ, P -> LSM K) are emitted by MotionTracker rather than static matching.
const MOTION_ONLY: Record<LanguageId, Set<string>> = {
  lsm: new Set(["J", "K", "Ñ", "Z"]),
  asl: new Set(["J", "Z"]),
};

// Only the first three entries per fingertip rotate. All other features are distances.
function tilt(input: number[], axis: 0 | 1, radians: number) {
  const tilted = input.slice();
  const c = Math.cos(radians), s = Math.sin(radians);
  for (let i = 0; i < 35; i += 7) {
    const position = input[i + axis]!;
    const depth = input[i + 2]! / DEPTH_WEIGHT;
    tilted[i + axis] = position * c - depth * s;
    tilted[i + 2] = (depth * c + position * s) * DEPTH_WEIGHT;
  }
  return tilted;
}

// Bounded least-squares alignment. Penalize rotation so orientation still separates K/P and G/Q.
function alignedError(input: number[], model: number[]) {
  let dot = 6500;
  let cross = 0;
  let sum = 0;
  for (let i = 0; i < 35; i += 7) {
    dot += input[i]! * model[i]! + input[i + 1]! * model[i + 1]!;
    cross += input[i]! * model[i + 1]! - input[i + 1]! * model[i]!;
  }
  for (let i = 0; i < input.length; i++) sum += (input[i]! - model[i]!) ** 2;
  const roll = Math.min(0.48, Math.atan2(Math.abs(cross), dot));
  return sum + 2 * (dot * (1 - Math.cos(roll)) - Math.abs(cross) * Math.sin(roll));
}

function bioDistance(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length, BIO_WEIGHTS.length);
  for (let i = 0; i < len; i++) {
    const d = a[i]! - b[i]!;
    sum += BIO_WEIGHTS[i]! * d * d;
  }
  return Math.sqrt(sum / BIO_WEIGHT_SUM);
}

function makeViews(input: number[]) {
  return [
    tilt(input, 0, -0.24),
    tilt(input, 0, 0.24),
    tilt(input, 1, -0.24),
    tilt(input, 1, 0.24),
  ];
}

function minPoseDistance(input: number[], views: number[][], models: readonly number[][]): number {
  let error = Infinity;
  for (let m = 0; m < models.length; m++) {
    const model = models[m]!;
    error = Math.min(error, alignedError(input, model));
    for (let v = 0; v < views.length; v++) {
      error = Math.min(error, alignedError(views[v]!, model) + 280);
    }
  }
  return Math.sqrt(error / input.length);
}

function distanceToConfidence(distance: number): number {
  // Smooth mapping: dist 0 -> 100%, dist 12 -> 86%, dist 20 -> 62%, dist 30 -> 26%, dist 42+ -> 0%
  return Math.round(Math.max(0, Math.min(100, 100 * Math.exp(-Math.pow(distance / 26, 2.1)))));
}

export function supportedSymbols(language: LanguageId, mode: RecognizeMode = "letters"): string[] {
  return Object.keys(templateBank(language, mode)).sort((a, b) => a.localeCompare(b, "es"));
}

export function getTemplateLandmarks(language: LanguageId, mode: RecognizeMode, symbol: string): Point3[] | undefined {
  const entry = templateBank(language, mode)[symbol];
  if (!entry) return undefined;
  return entry.landmarks.map((p) => ({ x: p[0]!, y: p[1]!, z: p[2]! }));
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
): RecognitionResult {
  const analysis = analyzeHand(points);
  if (!analysis) {
    return { label: "", confidence: 0, candidates: [], analysis: undefined, usedLeft: left };
  }

  const inputRight = describePose(points, false);
  const inputLeft = describePose(points, true);
  if (!inputRight.every(Number.isFinite) || !inputLeft.every(Number.isFinite)) {
    return { label: "", confidence: 0, candidates: [], analysis, usedLeft: left };
  }

  const viewsRight = makeViews(inputRight);
  const viewsLeft = makeViews(inputLeft);

  const bank = templateBank(language, mode);
  const captured: Record<string, Pick<TemplateEntry, "pose" | "bio">> = postures[language];
  const humanBank: Record<string, number[][]> = mode === "numbers" ? {} : poses[language];
  const motionSkip = mode === "numbers" ? undefined : MOTION_ONLY[language];

  // Evaluate both chiralities with only a tiny tie-break preference for MediaPipe's reported handedness.
  const evaluateChirality = (isLeft: boolean) => {
    const input = isLeft ? inputLeft : inputRight;
    const views = isLeft ? viewsLeft : viewsRight;
    const chiralityPenalty = isLeft === left ? 0 : 1.0;
    const scored: CandidateScore[] = [];

    for (const [name, tpl] of Object.entries(bank)) {
      if (motionSkip?.has(name)) continue;
      const rigPose = minPoseDistance(input, views, [tpl.pose]);
      const humanModels = humanBank[name];
      const humanPose = humanModels ? minPoseDistance(input, views, humanModels) : Infinity;
      const bio = bioDistance(analysis.bioVector, tpl.bio);

      // Blend pose geometry with rotation-invariant biomechanical distance.
      // Human templates carry slightly higher weight on raw pose since real finger proportions vary from the 3D rig.
      const rigScore = rigPose * 0.52 + bio * 0.48;
      const humanScore = Number.isFinite(humanPose) ? humanPose * 0.78 + bio * 0.22 : Infinity;
      const example = captured[name];
      const cameraPose = example ? minPoseDistance(input, views, [example.pose]) : Infinity;
      const cameraScore = example ? cameraPose * 0.6 + bioDistance(analysis.bioVector, example.bio) * 0.4 : Infinity;
      const distance = Math.min(rigScore, humanScore, cameraScore) + chiralityPenalty;
      const poseDist = Math.min(rigPose, humanPose, cameraPose);

      scored.push({
        label: name,
        confidence: distanceToConfidence(distance),
        distance: Number(distance.toFixed(2)),
        poseDistance: Number(poseDist.toFixed(2)),
        bioDistance: Number(bio.toFixed(2)),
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
  let label = "";
  if (best) {
    const marginOk = !next || best.distance < next.distance * 0.92 || (best.distance < 13 && best.distance < next.distance - 0.5);
    if (best.distance < 27 && marginOk) label = best.label;
  }

  return {
    label,
    confidence: best ? best.confidence : 0,
    candidates: candidates.slice(0, 5),
    analysis,
    usedLeft,
  };
}

/** Backward-compatible static sign recognition helper. */
export function recognize(points: readonly Point3[], left: boolean, language: LanguageId, mode: RecognizeMode = "letters"): string {
  return analyzeAndRecognize(points, left, language, mode).label;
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
 * Tracks dynamic/motion letters over a 1.1s sliding window:
 * - Z (LSM & ASL): extended index tracing a horizontal Z path
 * - J (LSM & ASL): extended pinky sweeping down and curving inward
 * - Ñ (LSM): downward N handshape oscillating side-to-side
 * - K (LSM): K handshape flicking upward
 */
export function createMotionTracker(language: LanguageId) {
  const isJShape = (a: HandAnalysis) =>
    a.fingers.pinky.extension > 0.6 &&
    a.fingers.index.curl > 0.55 &&
    a.fingers.middle.curl > 0.55 &&
    a.fingers.ring.curl > 0.55;

  let samples: MotionSample[] = [];
  let cooldownUntil = 0;

  return {
    reset() {
      samples = [];
      cooldownUntil = 0;
    },
    push(points: readonly Point3[], analysis: HandAnalysis | undefined, time: number): { letter: string; trail: Point3[]; moving: boolean } {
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
      const cutoff = time - 1100;
      while (samples.length > 0 && samples[0]!.time < cutoff) samples.shift();

      const pinkyUp = isJShape(analysis);
      const activeTrail = samples.map(s => pinkyUp ? s.pinkyTip : s.indexTip);

      // Ignore the approach to a hold, but give a slow J time to separate from I.
      const pw = Math.max(0.03, analysis.palmWidth);
      const win = samples.filter(s => time - s.time <= (pinkyUp ? 350 : 180));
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

      // 1. Z (LSM & ASL): index extended, middle/ring/pinky curled, tracing horizontal zig-zag (>=2 x-direction reversals + downward drop)
      const isZShape = (a: HandAnalysis) =>
        a.fingers.index.extension > 0.6 &&
        a.fingers.middle.curl > 0.55 &&
        a.fingers.ring.curl > 0.55 &&
        a.fingers.pinky.curl > 0.55;
      if (recent.filter((s) => isZShape(s.analysis)).length >= Math.max(5, Math.floor(recent.length * 0.7))) {
        let dir = 0;
        let reversals = 0;
        let lastX = recent[0]!.indexTip.x;
        let minX = lastX, maxX = lastX, minY = recent[0]!.indexTip.y, maxY = minY;
        for (let i = 1; i < recent.length; i++) {
          const p = recent[i]!.indexTip;
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
          const dx = p.x - lastX;
          if (Math.abs(dx) > pw * 0.16) {
            const nextDir = dx > 0 ? 1 : -1;
            if (dir !== 0 && nextDir !== dir) reversals++;
            dir = nextDir;
            lastX = p.x;
          }
        }
        const totalDrop = recent.at(-1)!.indexTip.y - recent[0]!.indexTip.y;
        if (reversals >= 2 && maxX - minX > pw * 0.55 && maxY - minY > pw * 0.35 && totalDrop > (maxY - minY) * 0.65) {
          cooldownUntil = time + 700;
          samples = [];
          return { letter: "Z", trail: activeTrail, moving: true };
        }
      }

      // 2. J (LSM & ASL): pinky extended, index/middle/ring curled, sweeping downward then curving sideways/up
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
        if (downSweep > pw * 0.45 && sideMove > pw * 0.35 && (hookUp > pw * 0.1 || lowestIdx < recent.length - 1)) {
          cooldownUntil = time + 700;
          samples = [];
          return { letter: "J", trail: activeTrail, moving: true };
        }
      }

      if (language === "lsm") {
        // 3. Ñ (LSM): downward N shape (index + middle pointing down, ring/pinky curled) oscillating horizontally
        const isNDown = (a: HandAnalysis) =>
          a.fingers.ring.curl > 0.55 &&
          a.fingers.pinky.curl > 0.55 &&
          a.fingers.index.extension > 0.3 &&
          a.fingers.middle.extension > 0.3 &&
          a.orientation.pointing.y > 0.35;
        if (recent.filter((s) => isNDown(s.analysis)).length >= Math.max(5, Math.floor(recent.length * 0.7))) {
          let dir = 0;
          let reversals = 0;
          let lastX = recent[0]!.indexTip.x;
          let minX = lastX, maxX = lastX;
          for (let i = 1; i < recent.length; i++) {
            const x = recent[i]!.indexTip.x;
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
          if (reversals >= 2 && maxX - minX > pw * 0.3) {
            cooldownUntil = time + 700;
            samples = [];
            return { letter: "Ñ", trail: activeTrail, moving: true };
          }
        }

        // 4. K (LSM): index + middle extended, ring/pinky curled, upward wrist flick
        const isKShape = (a: HandAnalysis) =>
          a.fingers.index.extension > 0.6 &&
          a.fingers.middle.extension > 0.5 &&
          a.fingers.ring.curl > 0.6 &&
          a.fingers.pinky.curl > 0.6 &&
          a.orientation.pointing.y < -0.2;
        const short = recent.filter((s) => time - s.time <= 550);
        if (short.length >= 4 && short.every((s) => isKShape(s.analysis))) {
          const rise = short[0]!.wrist.y - short.at(-1)!.wrist.y;
          const dt = short.at(-1)!.time - short[0]!.time;
          if (rise > pw * 0.48 && dt > 60 && dt < 550) {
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
};

/**
 * Webcam-tolerant spelling accumulator: defers static commits while a motion gesture is underway,
 * suppresses residual static shapes after a motion letter until release or pose change,
 * tolerates 1-frame jitter, and emits a letter once held steadily for `holdMs` (default 350ms).
 */
export function createSmoothSpeller(holdMs = 350, language: LanguageId = "lsm") {
  const starters = new Set([...MOTION_ONLY[language]].flatMap(key => [...MOTION_RESIDUAL_SHAPES[key]!]));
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
        // Brief pause with hand lowered inserts a single space between spelled words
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
        // Tolerate 1 brief dropout frame without resetting an in-progress hold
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
      // Once the user transitions to a genuinely different static pose, lift residual suppression.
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
