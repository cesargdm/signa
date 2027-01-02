import { figureBodyFrame } from "../core/cues";
import { figureTimeline, sampleFigure } from "../core/motion";
import type { Skeleton } from "../core/rig";
import { duration, signStates, type HandState, type SignerState } from "../core/timeline";
import type { JointName } from "../core/types";
import { languages, type LanguageId } from "../languages";
import type { Point3 } from "./features";
import type { Observation } from "./sequence";

export const landmarks = [0, 9, 4, 8, 12, 16, 20];
const joints: JointName[] = [
  "wrist",
  "middle-finger-phalanx-proximal",
  "thumb-tip",
  "index-finger-tip",
  "middle-finger-tip",
  "ring-finger-tip",
  "pinky-finger-tip",
];

export function project({ joints: pose, position, rotation }: HandState, other = false) {
  return joints.map((name) => {
    const p = pose[name].position.clone().sub(pose.wrist.position).applyQuaternion(rotation).add(position);
    return { x: other ? -p.x : p.x, y: -p.y, z: -p.z };
  });
}

export function wordSigns(language: LanguageId) {
  return [...new Set(Object.values(languages[language].words))];
}

const bins = 8;
const stillMotion = 0.004;
const earlyDistance = 0.015;
const width = 2 + (landmarks.length - 1) * 3;
type Pose = { time: number; hands: Point3[][]; rest?: Point3[] };
type Model = { motion: number; label: string; samples: Float32Array; two: boolean; x: number; y: number };

function describe(poses: Pose[], label = ""): Model {
  const start = poses[0]!.time;
  const span = poses.at(-1)!.time - start;
  const samples = new Float32Array(bins * 2 * width);
  let cursor = 0,
    two = false,
    x = 0,
    y = 0,
    count = 0;
  for (let i = 0; i < bins; i++) {
    const at = start + (span * i) / (bins - 1);
    while (cursor + 1 < poses.length && poses[cursor + 1]!.time <= at) cursor++;
    const a = poses[cursor]!,
      b = poses[cursor + 1] ?? a;
    const t = b === a ? 0 : (at - a.time) / (b.time - a.time);
    const nearest = t < 0.5 ? a : b;
    two ||= nearest.hands.length === 2;
    for (let j = 0; j < nearest.hands.length; j++) {
      const hand = nearest.hands[j]!;
      const from = a.hands[j] ?? a.rest ?? hand;
      const to = b.hands[j] ?? b.rest ?? hand;
      const points = from.map((p, k) => {
        const q = to[k]!;
        return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y), z: p.z + t * (q.z - p.z) };
      });
      const wrist = points[0]!,
        palm = points[1]!;
      const scale = Math.max(1e-6, Math.hypot(palm.x - wrist.x, palm.y - wrist.y, palm.z - wrist.z));
      let off = (i * 2 + j) * width;
      samples[off++] = wrist.x;
      samples[off++] = wrist.y;
      x += wrist.x;
      y += wrist.y;
      count++;
      for (let k = 1; k < points.length; k++) {
        const p = points[k]!;
        samples[off++] = (p.x - wrist.x) / scale;
        samples[off++] = (p.y - wrist.y) / scale;
        samples[off++] = (0.55 * (p.z - wrist.z)) / scale;
      }
    }
  }
  let motion = 0;
  for (let i = width * 2; i < samples.length; i++) {
    const weight = i % width < 2 ? 32 : 1;
    motion += weight * (samples[i]! - samples[i % (width * 2)]!) ** 2;
  }
  return { label, samples, two, x: x / count, y: y / count, motion: motion / (bins * (two ? 2 : 1)) };
}

const cache = new WeakMap<Skeleton, Partial<Record<LanguageId, Model[]>>>();

function dictionary(bind: Skeleton, language: LanguageId) {
  let index = cache.get(bind);
  if (!index) cache.set(bind, (index = {}));
  return (index[language] ??= wordSigns(language).flatMap((sign) => {
    const model = (states: SignerState[]) =>
      describe(
        states.map((state, i) => ({
          time: i,
          rest: sign.frames[i]!.other ? undefined : project(state.other, true),
          hands: sign.frames[i]!.other ? [project(state.hand), project(state.other, true)] : [project(state.hand)],
        })),
        sign.gloss,
      );
    // Include both authored and contact-corrected poses, plus playback with and without holds.
    const raw = model(signStates(bind, sign));
    const steps = figureTimeline(bind, [{ kind: "sign", sign, text: sign.gloss }]);
    const fitted = model(steps.map((s) => s.state));
    const models = raw.samples.every((v, i) => v === fitted.samples[i]) ? [raw] : [raw, fitted];
    if (steps.length > 1) {
      const start = steps[0]!.travel + steps[0]!.hold;
      const span = duration(steps) - steps.at(-1)!.hold - start;
      const playback = (time: number) => {
        const { hand, other } = sampleFigure(steps, time)!.state;
        return { time, hands: other.position.y > -0.25 ? [project(hand), project(other, true)] : [project(hand)] };
      };
      models.push(
        describe(
          Array.from({ length: bins }, (_, i) => playback(start + (span * i) / (bins - 1))),
          sign.gloss,
        ),
      );
      const interval = 70;
      const samples = [];
      for (let time = steps[0]!.travel; time < start + span + interval * 3; time += interval)
        samples.push(playback(time));
      models.push(describe(samples, sign.gloss));
      // A stroke this brief fills only a few camera frames, bracketed by still ones.
      if (span < 200) {
        const brief = [];
        for (let time = start - 40; time < start + span + 80; time += 80) brief.push(playback(time));
        models.push(describe(brief, sign.gloss));
      }
    }
    return models;
  }));
}

function distance(input: Model, model: Model, mirror: number, body: boolean, limit: number, firstOnly = false) {
  if (!firstOnly && input.motion < stillMotion && model.motion > 0.03) return Infinity;
  const a = input.samples,
    b = model.samples;
  const dx = body ? 0 : input.x * mirror - model.x;
  const dy = body ? 0 : input.y - model.y;
  function hand(i: number, j: number) {
    if (input.two) {
      const emptyA = a[i + 2] === 0 && a[i + 3] === 0 && a[i + 4] === 0;
      const emptyB = b[j + 2] === 0 && b[j + 3] === 0 && b[j + 4] === 0;
      if (emptyA || emptyB) return emptyA === emptyB ? 0 : 1.5;
    }
    let d = 32 * ((a[i]! * mirror - b[j]! - dx) ** 2 + (a[i + 1]! - b[j + 1]! - dy) ** 2);
    for (let k = 2; k < width; k += 3) {
      d +=
        (a[i + k]! * mirror - b[j + k]!) ** 2 +
        (a[i + k + 1]! - b[j + k + 1]!) ** 2 +
        (a[i + k + 2]! - b[j + k + 2]!) ** 2;
    }
    return d;
  }
  let sum = 0;
  for (let i = 0; i < (firstOnly ? 1 : a.length); i += width * 2) {
    sum += input.two
      ? Math.min(hand(i, i) + hand(i + width, i + width), hand(i, i + width) + hand(i + width, i))
      : hand(i, i);
    if (sum > limit) return Infinity;
  }
  return sum;
}

function observationModel(frames: Observation[], body: boolean) {
  const figure = figureBodyFrame();

  const palms = body
    ? []
    : frames
        .flatMap((f) =>
          f.hands.map((hand) => {
            const p = hand[9]!,
              w = hand[0]!;
            return Math.hypot(p.x - w.x, p.y - w.y, p.z - w.z);
          }),
        )
        .sort((a, b) => a - b);
  const poses = frames.map(({ time, hands, body: frame }) => {
    const unit = body ? figure.shoulderWidth / frame!.shoulderWidth : 0.09 / palms[Math.floor(palms.length / 2)]!;
    const origin = body ? frame!.midShoulder : { x: 0, y: 0 };
    const up = body ? frame!.upAxis : { x: 0, y: -1 };
    return {
      time,
      hands: hands.map((hand) =>
        landmarks.map((k) => {
          const p = hand[k]!,
            x = p.x - origin.x,
            y = p.y - origin.y;
          return {
            x: (-x * up.y + y * up.x) * unit,
            y: figure.midShoulder.y - (x * up.x + y * up.y) * unit,
            z: p.z * unit,
          };
        }),
      ),
    };
  });
  return describe(poses);
}

export function matchesHold(bind: Skeleton, language: LanguageId, frames: Observation[], label: string) {
  const sign = languages[language].letters[label.toLowerCase()] ?? languages[language].words[label];
  if (sign?.frames.length !== 1 || !frames.length || !frames.every((f) => f.body && f.hands.length === 1)) return false;
  const input = observationModel(frames, true);
  if (input.motion >= stillMotion) return false;
  const hold = describe([{ time: 0, hands: [project(signStates(bind, sign)[0]!.hand)] }]);
  const limit = earlyDistance * bins;
  return distance(input, hold, 1, true, limit) <= limit || distance(input, hold, -1, true, limit) <= limit;
}

export function startsWord(bind: Skeleton, language: LanguageId, frame: Observation) {
  const input = observationModel([frame], true);
  return dictionary(bind, language).some(
    (model) =>
      distance(input, model, 1, true, 0.12, true) <= 0.12 || distance(input, model, -1, true, 0.12, true) <= 0.12,
  );
}

export function dictionaryMatches(bind: Skeleton, language: LanguageId, segments: Observation[][], early = false) {
  const body = segments[0]!.every((f) => f.body);
  const inputs = segments.map((frames) => observationModel(frames, body));
  // Without body location a held letter is indistinguishable from many unrelated words.
  if (!body && !inputs[0]!.two && inputs[0]!.motion < 0.015) return [];
  const n = bins * (inputs[0]!.two ? 2 : 1);
  let limit = (early ? earlyDistance : body ? 0.55 : 0.28) * n;
  const matches = new Map<string, number>();
  for (const model of dictionary(bind, language)) {
    let d = Infinity;
    for (const input of inputs) {
      if (model.two === input.two)
        d = Math.min(d, distance(input, model, 1, body, limit), distance(input, model, -1, body, limit));
    }
    if (d > limit) continue;
    matches.set(model.label, Math.min(matches.get(model.label) ?? Infinity, d));
    // Keep near ties, including distinct glosses with identical visible motion.
    limit = Math.min(limit, d * 1.55 + 0.006 * n);
  }
  return [...matches]
    .filter(([, d]) => d <= limit)
    .sort((a, b) => a[1] - b[1])
    .map(([label]) => label);
}
