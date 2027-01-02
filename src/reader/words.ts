import {
  figureBodyFrame,
  handInBodySpace,
  signBodyProfile,
  type BodyLandmarks,
  type SignBodyProfile,
} from "../core/cues";
import type { Skeleton } from "../core/rig";
import { signStates } from "../core/timeline";
import type { Sign } from "../core/types";
import { normalize } from "../core/translate";
import { languages, type LanguageId } from "../languages";
import { dictionaryMatches, landmarks, matchesHold, project, wordSigns } from "./dictionary";
import recordings from "./recordings.json";
import variants from "./variants.json";
import { matchSequence, validHand, type Observation } from "./sequence";

export { wordSigns } from "./dictionary";

// These short motions can fire before the full dictionary is checked at a pause.
const BASE_SUPPORTED: Record<LanguageId, readonly string[]> = {
  lsm: ["adios", "lunes", "pizza", "noche", "elefante"],
  asl: ["hello", "goodbye", "thankyou", "yes", "where", "hungry", "pizza", "sorry", "please"],
};

// Head-, shoulder-, and chest-anchored 1-hand signs disambiguated directly by canonical body cues.
const BODY_SUPPORTED: Record<LanguageId, readonly string[]> = {
  lsm: [
    "hola",
    "mama",
    "papa",
    "mujer",
    "hombre",
    "agua",
    "comer",
    "beber",
    "yo",
    "mi",
    "nosotros",
    "gustar",
    "querer",
    "ayer",
    "mañana",
    "hoy",
    "pasado",
    "futuro",
    "pensar",
    "saber",
    "oir",
    "ver",
    "decir",
    "bien",
    "escuela",
  ],
  asl: [
    "me",
    "my",
    "we",
    "eat",
    "drink",
    "water",
    "not",
    "know",
    "why",
    "who",
    "sleep",
    "yesterday",
    "tomorrow",
    "past",
    "will",
    "like",
    "feel",
    "happy",
  ],
};

export function motionSigns(language: LanguageId, includeBody = false) {
  const keys = includeBody
    ? [...new Set([...BASE_SUPPORTED[language], ...BODY_SUPPORTED[language]])]
    : [...BASE_SUPPORTED[language]];
  return keys.map((key) => languages[language].words[key]!).filter(Boolean);
}

type Point = { x: number; y: number; z: number };

function features(points: Point[], left = false, body?: BodyLandmarks) {
  const wrist = points[0]!,
    palm = points[1]!;
  const scale = Math.hypot(palm.x - wrist.x, palm.y - wrist.y, palm.z - wrist.z);
  const x = (left ? -1 : 1) / scale;
  const values = points
    .slice(1)
    .flatMap((p) => [(p.x - wrist.x) * x, (p.y - wrist.y) / scale, ((p.z - wrist.z) * 0.3) / scale]);
  const bs = body ? handInBodySpace({ x: palm.x, y: palm.y }, body, left) : undefined;
  return {
    wrist: { ...wrist, x: left ? -wrist.x : wrist.x },
    scale,
    values,
    bx: bs?.bx,
    by: bs?.by,
  };
}

type Frame = ReturnType<typeof features>;

function path(frames: Frame[], index: number) {
  const points = frames.map((f) =>
    index === -1
      ? [f.wrist.x / frames[0]!.scale, f.wrist.y / frames[0]!.scale]
      : [f.values[index]!, f.values[index + 1]!],
  );
  return points.slice(1).flatMap(([x, y], i) => [x! - points[i]![0]!, y! - points[i]![1]!]);
}

const energy = (values: number[]) => values.reduce((sum, v) => sum + v * v, 0);

// Track the strongest motion in the sign, either the wrist or a finger relative to it.
function template(frames: Frame[]) {
  const tracks = landmarks.map((_, i) => {
    const index = i === 0 ? -1 : (i - 1) * 3;
    const deltas = path(frames, index);
    return { index, deltas, power: energy(deltas) };
  });
  const wristPower = tracks[0]!.power;
  const track = tracks.sort((a, b) => b.power - a.power)[0]!;
  return { frames, ...track, wristPower };
}

function bodyDistance(input: Frame[], model: Frame[], flipX: boolean) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < input.length; i++) {
    const a = input[i]!,
      b = model[i]!;
    if (a.bx === undefined || a.by === undefined || b.bx === undefined || b.by === undefined) continue;
    const ax = flipX ? -a.bx : a.bx;
    sum += Math.hypot((ax - b.bx) * 0.85, (a.by - b.by) * 1.15);
    count++;
  }
  return count > 0 ? sum / count : undefined;
}

function score(input: Frame[], model: ReturnType<typeof template>, requireBody: boolean) {
  const bDirect = bodyDistance(input, model.frames, false);
  const bFlip = bodyDistance(input, model.frames, true);
  const bDist = bDirect !== undefined && bFlip !== undefined ? Math.min(bDirect, bFlip) : bDirect;
  if (requireBody && bDist === undefined) return Infinity;
  // Reject candidates whose hand sits in the wrong head/shoulder/chest zone.
  if (bDist !== undefined && bDist > 0.34) return Infinity;

  if (model.index !== -1 && energy(path(input, -1)) > model.wristPower * 2 + 0.03 * input.length) return Infinity;
  const movement = path(input, model.index);
  const power = energy(movement);
  if (model.power > 1e-4) {
    if (power < model.power * (model.index === -1 ? 0.18 : 0.02) || power > model.power * 6) return Infinity;
  } else if (power > 0.15) {
    return Infinity;
  }

  let best = Infinity;
  for (const angle of [-0.56, -0.36, -0.18, 0, 0.18, 0.36, 0.56]) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let correlation = 1;
    if (model.power > 1e-4 && power > 1e-6) {
      let dot = 0;
      for (let i = 0; i < movement.length; i += 2) {
        dot += (movement[i]! * c - movement[i + 1]! * s) * model.deltas[i]!;
        dot += (movement[i]! * s + movement[i + 1]! * c) * model.deltas[i + 1]!;
      }
      // The same path at a smaller amplitude should still match.
      correlation = dot / Math.sqrt(power * model.power);
      if (correlation < 0.86) continue;
    }
    let pose = 0,
      worst = 0;
    for (let j = 0; j < input[0]!.values.length; j += 3) {
      let x = 0,
        y = 0,
        z = 0;
      for (let i = 0; i < input.length; i++) {
        const a = input[i]!.values,
          b = model.frames[i]!.values;
        x += a[j]! * c - a[j + 1]! * s - b[j]!;
        y += a[j]! * s + a[j + 1]! * c - b[j + 1]!;
        z += a[j + 2]! - b[j + 2]!;
      }
      const error = x * x + y * y + z * z;
      pose += error;
      worst = Math.max(worst, error);
    }
    const bodyTerm = bDist !== undefined ? bDist * 0.35 : 0;
    best = Math.min(
      best,
      (pose / (landmarks.length - 1) + worst * 0.5) / input.length ** 2 + 0.5 * (1 - correlation) + bodyTerm,
    );
  }
  return best;
}

function motionReader(bind: Skeleton, language: LanguageId) {
  const figBody = figureBodyFrame();
  const base = new Set(motionSigns(language));
  const models = motionSigns(language, true).map((sign) => {
    const poses = signStates(bind, sign).map((state) => project(state.hand));
    // One complete cycle is enough when the signer repeats a long path.
    const period = (poses.length - 1) / 2;
    if (
      Number.isInteger(period) &&
      period >= 4 &&
      poses.slice(period).every((pose, i) =>
        pose.every(({ x, y, z }, j) => {
          const p = poses[i]![j]!;
          return Math.hypot(x - p.x, y - p.y, z - p.z) < 1e-5;
        }),
      )
    ) {
      poses.length = period + 1;
    }
    const requireBody = !base.has(sign);
    // 2-frame body-cued signs need at least 4 interpolated samples so velocity/correlation stay reliable.
    const sampled =
      requireBody && poses.length < 4
        ? Array.from({ length: 4 }, (_, i) => {
            const u = (i / 3) * (poses.length - 1);
            const lo = Math.floor(u),
              hi = Math.min(poses.length - 1, lo + 1),
              t = u - lo;
            return poses[lo]!.map((p, j) => ({
              x: p.x + (poses[hi]![j]!.x - p.x) * t,
              y: p.y + (poses[hi]![j]!.y - p.y) * t,
              z: p.z + (poses[hi]![j]!.z - p.z) * t,
            }));
          })
        : poses;
    const direct = template(sampled.map((p) => features(p, false, figBody)));
    const mirrored = template(sampled.map((p) => features(p, true, figBody)));
    return { word: sign.gloss, direct, mirrored, requireBody };
  });

  const history: { frame: Frame; time: number }[] = [];
  let written = "";
  let lastSeen = -Infinity;
  return (points: Point[], time: number, body?: BodyLandmarks) => {
    if (time - lastSeen > 300 || time < lastSeen) {
      written = "";
      history.length = 0;
    }
    if (points.length !== 21 || time === lastSeen) return "";
    lastSeen = time;
    if (written) return "";
    const frame = features(
      landmarks.map((i) => points[i]!),
      false,
      body,
    );
    if (!frame.values.every(Number.isFinite)) return "";
    history.push({ frame, time });
    while (time - history[0]!.time > 3200) history.shift();
    let best = Infinity,
      next = Infinity,
      word = "";
    for (const model of models) {
      const { word: label, direct, mirrored, requireBody } = model;
      if (requireBody && !body) continue;
      const { frames } = direct;
      let error = Infinity;
      for (let start = 0; start <= history.length - Math.max(4, frames.length); start++) {
        const duration = time - history[start]!.time;
        if (duration < Math.max(210, (frames.length - 1) * 70) || duration > (frames.length - 1) * 480) continue;
        let cursor = start;
        const sample = frames.map((_, i) => {
          const at = history[start]!.time + (duration * i) / (frames.length - 1);
          while (cursor + 1 < history.length && history[cursor]!.time + history[cursor + 1]!.time < 2 * at) cursor++;
          return history[cursor]!.frame;
        });
        error = Math.min(error, score(sample, direct, requireBody), score(sample, mirrored, requireBody));
      }
      if (error < best) {
        next = best;
        best = error;
        word = label;
      } else next = Math.min(next, error);
    }
    // Short prefixes can look like a complete sign. Full circles provide stronger evidence.
    const limit = word === "PLEASE" || word === "SORRY" ? 0.31 : body ? 0.095 : 0.085;
    if (best < limit && best < next * 0.8) written = word;
    return written;
  };
}

export function supportedWords(language: LanguageId) {
  return wordSigns(language)
    .map((sign) => sign.gloss)
    .sort((a, b) => a.localeCompare(b, languages[language].locale));
}

const glosses: Partial<Record<LanguageId, Map<string, Sign>>> = {};

// An exact gloss wins over written aliases like ASL ONE → 1 and THANKS → GRATEFUL.
export function signForGloss(language: LanguageId, label: string) {
  const index = (glosses[language] ??= new Map(wordSigns(language).map((sign) => [sign.gloss, sign])));
  return index.get(label) ?? languages[language].words[normalize(label)];
}

function buildRecordingBodyProfiles(bind: Skeleton, language: LanguageId): Map<string, SignBodyProfile> {
  const out = new Map<string, SignBodyProfile>();
  for (const label of Object.keys(recordings[language])) {
    const sign = signForGloss(language, label);
    if (sign) out.set(label, signBodyProfile(bind, sign));
  }
  return out;
}

function palmSpan(hand: Point[]): number {
  const a = hand[0]!,
    b = hand[9]!;
  return Math.max(1e-4, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
}

function handStepMotion(prev: Point[], cur: Point[], scale: number): number {
  const wristMove = Math.hypot(cur[0]!.x - prev[0]!.x, cur[0]!.y - prev[0]!.y) / scale;
  let tipSum = 0;
  for (const id of [4, 8, 12, 16, 20]) {
    tipSum += Math.hypot(cur[id]!.x - prev[id]!.x, cur[id]!.y - prev[id]!.y) / scale;
  }
  return Math.max(wristMove, tipSum / 5);
}

function frameStepMotion(prev: Point[][], cur: Point[][]): number {
  if (prev.length !== cur.length || cur.length === 0) return 0.5;
  // Normalize both hands by the larger visible palm so a foreshortened second hand cannot amplify jitter.
  let scale = palmSpan(cur[0]!);
  for (let i = 1; i < cur.length; i++) scale = Math.max(scale, palmSpan(cur[i]!));
  let maxMove = 0;
  for (let i = 0; i < cur.length; i++) {
    maxMove = Math.max(maxMove, handStepMotion(prev[i]!, cur[i]!, scale));
  }
  return maxMove;
}

// Match a current hand to a tracked slot using velocity-predicted wrist position + handshape similarity
// so two hands crossing directly over the same pixel never swap identities.
function handTrackCost(prev: Point[], prevVel: { x: number; y: number }, cur: Point[]): number {
  const scale = palmSpan(cur);
  const predX = prev[0]!.x + prevVel.x * 0.65;
  const predY = prev[0]!.y + prevVel.y * 0.65;
  const wristCost = Math.hypot(cur[0]!.x - predX, cur[0]!.y - predY) / scale;
  let shapeCost = 0;
  for (const id of [4, 8, 12, 16, 20]) {
    const px = (prev[id]!.x - prev[0]!.x) / scale;
    const py = (prev[id]!.y - prev[0]!.y) / scale;
    const cx = (cur[id]!.x - cur[0]!.x) / scale;
    const cy = (cur[id]!.y - cur[0]!.y) / scale;
    shapeCost += Math.hypot(cx - px, cy - py);
  }
  return wristCost + 0.35 * (shapeCost / 5);
}

export type WordMatch = {
  word: string;
  source: "motion" | "sequence" | "dictionary" | "";
  choices?: string[];
};

export function createWordReader(bind: Skeleton, language: LanguageId) {
  const motion = motionReader(bind, language);
  const decode = (data: string) => Float32Array.from(atob(data), (c) => (c.charCodeAt(0) - 128) / 32);
  const models = new Map(
    Object.entries(recordings[language]).map(([label, { packed }]) => [label, packed.map(decode)] as const),
  );
  for (const { label, packed } of variants[language]) models.get(label)!.push(decode(packed));
  const bodyProfiles = buildRecordingBodyProfiles(bind, language);

  // Signs that open a longer compound wait for the pause, so the rest of the compound is not cut off.
  const openers = new Set(
    motionSigns(language, true)
      .filter((sign) =>
        wordSigns(language).some(
          (other) => other.frames.length > sign.frames.length && sign.frames.every((f, i) => other.frames[i] === f),
        ),
      )
      .map((sign) => sign.gloss),
  );
  let pendingMotion = "";
  function recognize(segment: Observation[]): WordMatch {
    if (segment.at(-1)!.time - segment[0]!.time < 220) return { word: "", source: "" };
    let start = 0,
      end = segment.length - 1;
    while (start < end - 1 && frameStepMotion(segment[start]!.hands, segment[start + 1]!.hands) < 0.025) start++;
    while (end > start + 1 && frameStepMotion(segment[end]!.hands, segment[end - 1]!.hands) < 0.025) end--;
    const segments = [segment];
    if (start || end < segment.length - 1) segments.push(segment.slice(start, end + 1));
    let choices = dictionaryMatches(bind, language, segments);
    if (!choices.length && frames.length !== segment.length) choices = dictionaryMatches(bind, language, [frames]);
    if (choices.length === 1) return { word: choices[0]!, source: "dictionary" };
    if (choices.length) return { word: "", source: "dictionary", choices };
    if (pendingMotion) return { word: pendingMotion, source: "motion" };
    const word = matchSequence(segment, models, bodyProfiles);
    return { word, source: word ? "sequence" : "" };
  }

  let frames: Observation[] = [];
  let written = false;
  let last = -Infinity;
  // Continuous 2-hand identity tracking with velocity prediction prevents slot swaps during crossings.
  let prevSlot0: Point[] | undefined;
  let prevSlot1: Point[] | undefined;
  let vel0 = { x: 0, y: 0 };
  let vel1 = { x: 0, y: 0 };
  let prevHands: Point[][] | undefined;
  let activeMove = 0;
  let activeFrames = 0;
  let activeStart = Infinity;
  let activeEnd = -Infinity;
  let activeEndIdx = 0;
  let stillSince = Infinity;
  let waitingForMotion = false;

  const resetSegment = () => {
    frames = [];
    pendingMotion = "";
    written = false;
    prevSlot0 = undefined;
    prevSlot1 = undefined;
    vel0 = { x: 0, y: 0 };
    vel1 = { x: 0, y: 0 };
    activeMove = 0;
    activeFrames = 0;
    activeStart = Infinity;
    activeEnd = -Infinity;
    activeEndIdx = 0;
    stillSince = Infinity;
  };

  const read = (points: Point[], time: number, other: Point[] = [], body?: BodyLandmarks): WordMatch => {
    let result: WordMatch = { word: "", source: "" };
    if (time < last || time - last > 480) {
      if (!written && time > last && frames.length >= 5) {
        const segment =
          last - stillSince >= 250 && frames.length - activeEndIdx > 3
            ? frames.slice(0, Math.min(frames.length, activeEndIdx + 2))
            : frames;
        result = recognize(segment);
      }
      motion([], time);
      resetSegment();
      prevHands = undefined;
      waitingForMotion = false;
    }
    if (!Number.isFinite(time) || time === last || !validHand(points)) return result;
    const two = validHand(other);
    const direct = written || two || prevSlot1 ? "" : motion(points, time, body);
    last = time;

    let hands: Point[][];
    if (two) {
      if (prevSlot0 && prevSlot1) {
        const keep = handTrackCost(prevSlot0, vel0, points) + handTrackCost(prevSlot1, vel1, other);
        const swap = handTrackCost(prevSlot0, vel0, other) + handTrackCost(prevSlot1, vel1, points);
        hands = keep <= swap ? [points, other] : [other, points];
      } else if (prevSlot0) {
        // Keep an already-tracked single hand in slot 0 when a second hand enters mid-sign.
        const keep = handTrackCost(prevSlot0, vel0, points);
        const swap = handTrackCost(prevSlot0, vel0, other);
        hands = keep <= swap ? [points, other] : [other, points];
      } else {
        hands = points[0]!.x <= other[0]!.x ? [points, other] : [other, points];
      }
      if (prevSlot0) {
        vel0 = { x: hands[0]![0]!.x - prevSlot0[0]!.x, y: hands[0]![0]!.y - prevSlot0[0]!.y };
      }
      if (prevSlot1) {
        vel1 = { x: hands[1]![0]!.x - prevSlot1[0]!.x, y: hands[1]![0]!.y - prevSlot1[0]!.y };
      }
      prevSlot0 = hands[0]!;
      prevSlot1 = hands[1]!;
    } else {
      hands = [points];
      if (prevSlot0 && prevSlot1) {
        const d0 = handTrackCost(prevSlot0, vel0, points);
        const d1 = handTrackCost(prevSlot1, vel1, points);
        if (d0 <= d1) {
          vel0 = { x: points[0]!.x - prevSlot0[0]!.x, y: points[0]!.y - prevSlot0[0]!.y };
          prevSlot0 = points;
          vel1 = { x: vel1.x * 0.5, y: vel1.y * 0.5 };
        } else {
          vel1 = { x: points[0]!.x - prevSlot1[0]!.x, y: points[0]!.y - prevSlot1[0]!.y };
          prevSlot1 = points;
          vel0 = { x: vel0.x * 0.5, y: vel0.y * 0.5 };
        }
      } else {
        if (prevSlot0) vel0 = { x: points[0]!.x - prevSlot0[0]!.x, y: points[0]!.y - prevSlot0[0]!.y };
        prevSlot0 = points;
      }
    }

    const stepMove = prevHands ? frameStepMotion(prevHands, hands) : 0;
    const prevSnapshot = prevHands;
    prevHands = hands;

    if (two) pendingMotion = "";
    if (direct && body) pendingMotion = direct;
    if (direct && !body) {
      written = true;
      stillSince = Infinity;
      return { word: direct, source: "motion" };
    }

    // After a motionReader hit, holding still for 360ms resets the segment so a second word can follow in-frame.
    if (written) {
      if (stepMove > 0.065) {
        stillSince = Infinity;
      } else {
        if (!Number.isFinite(stillSince)) stillSince = time;
        if (time - stillSince >= 360) {
          resetSegment();
          waitingForMotion = true;
          motion([], time + 500);
        }
      }
      return result;
    }

    // After a pause-segmented word, ignore stationary frames until the user begins moving into the next sign.
    if (waitingForMotion) {
      if (stepMove < 0.055 && (!prevSnapshot || prevSnapshot.length === hands.length)) return result;
      waitingForMotion = false;
      activeMove = stepMove;
      activeFrames = 1;
      activeStart = time;
      activeEnd = time;
      activeEndIdx = 0;
      stillSince = Infinity;
    }

    frames.push({ time, hands, body });
    // A short one-hand motion can also be the prefix of a longer sign.
    if (pendingMotion && body && frames.length >= 5 && !openers.has(pendingMotion)) {
      const matches = dictionaryMatches(bind, language, [frames], true);
      if (matches.length === 1 && matches[0] === pendingMotion) {
        written = true;
        return { word: pendingMotion, source: "motion" };
      }
    }
    while (frames.length > 0 && time - frames[0]!.time > 4000) {
      frames.shift();
      pendingMotion = "";
      activeEndIdx = Math.max(0, activeEndIdx - 1);
    }

    // 2-frame window displacement suppresses isolated single-frame jitter during holds while preserving fast pause detection.
    const anchor = frames.length >= 3 ? frames[frames.length - 3]! : undefined;
    const windowMove = anchor ? frameStepMotion(anchor.hands, hands) : stepMove;
    const isStill = Boolean(anchor) && windowMove <= 0.072;

    if (!isStill) {
      activeMove += stepMove;
      activeFrames++;
      if (!Number.isFinite(activeStart)) activeStart = time;
      activeEnd = time;
      activeEndIdx = frames.length - 1;
      stillSince = Infinity;
    } else if (activeFrames >= 3 && activeMove >= 0.3 && activeEnd - activeStart >= 180 && frames.length >= 6) {
      if (!Number.isFinite(stillSince)) stillSince = time;
      if (time - stillSince >= 340) {
        const segment = frames.slice(0, Math.min(frames.length, activeEndIdx + 2));
        if (segment.length >= 5) result = recognize(segment);
        resetSegment();
        waitingForMotion = true;
        motion([], time + 500);
      }
    }

    return result;
  };

  read.holdChoices = (label: string) =>
    matchesHold(bind, language, frames, label) ? dictionaryMatches(bind, language, [frames], true) : undefined;
  return read;
}

export function wordReader(bind: Skeleton, language: LanguageId) {
  const read = createWordReader(bind, language);
  return (points: Point[], time: number, other: Point[] = [], body?: BodyLandmarks) =>
    read(points, time, other, body).word;
}
