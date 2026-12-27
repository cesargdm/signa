import type { Skeleton } from "../core/rig";
import { signStates, type HandState } from "../core/timeline";
import type { JointName } from "../core/types";
import { languages, type LanguageId } from "../languages";
import recordings from "./recordings.json";
import variants from "./variants.json";
import { matchSequence, validHand, type Observation } from "./sequence";

// One-handed signs with movement visible without face or body tracking.
const supported = {
  lsm: ["adios", "lunes", "pizza", "noche", "elefante"],
  asl: ["hello", "goodbye", "thankyou", "yes", "where", "hungry", "pizza", "sorry", "please"],
};

export function wordSigns(language: LanguageId) {
  return supported[language].map(key => languages[language].words[key]!);
}

type Point = { x: number; y: number; z: number };
const landmarks = [0, 9, 4, 8, 12, 16, 20];
const joints: JointName[] = [
  "wrist", "middle-finger-phalanx-proximal", "thumb-tip", "index-finger-tip",
  "middle-finger-tip", "ring-finger-tip", "pinky-finger-tip",
];

function project({ joints: pose, position, rotation }: HandState) {
  return joints.map(name => {
    const p = pose[name].position.clone().sub(pose.wrist.position).applyQuaternion(rotation).add(position);
    return { x: p.x, y: -p.y, z: -p.z };
  });
}

function features(points: Point[], left = false) {
  const wrist = points[0]!, palm = points[1]!;
  const scale = Math.hypot(palm.x - wrist.x, palm.y - wrist.y, palm.z - wrist.z);
  const x = (left ? -1 : 1) / scale;
  const values = points.slice(1).flatMap(p => [
    (p.x - wrist.x) * x, (p.y - wrist.y) / scale, (p.z - wrist.z) * 0.3 / scale,
  ]);
  return { wrist: { ...wrist, x: left ? -wrist.x : wrist.x }, scale, values };
}

type Frame = ReturnType<typeof features>;

function path(frames: Frame[], index: number) {
  const points = frames.map(f => index === -1
    ? [f.wrist.x / frames[0]!.scale, f.wrist.y / frames[0]!.scale]
    : [f.values[index]!, f.values[index + 1]!]);
  return points.slice(1).flatMap(([x, y], i) => [x! - points[i]![0]!, y! - points[i]![1]!]);
}

const energy = (values: number[]) => values.reduce((sum, v) => sum + v * v, 0);

// Track the strongest motion in the sign, either the wrist or a finger relative to it.
function template(frames: Frame[]) {
  const tracks = joints.map((_, i) => {
    const index = i === 0 ? -1 : (i - 1) * 3;
    const deltas = path(frames, index);
    return { index, deltas, power: energy(deltas) };
  });
  const wristPower = tracks[0]!.power;
  const track = tracks.sort((a, b) => b.power - a.power)[0]!;
  return { frames, ...track, wristPower };
}

function score(input: Frame[], model: ReturnType<typeof template>) {
  if (model.index !== -1 && energy(path(input, -1)) > model.wristPower * 2 + 0.03 * input.length) return Infinity;
  const movement = path(input, model.index);
  const power = energy(movement);
  if (power < model.power * (model.index === -1 ? 0.18 : 0.02) || power > model.power * 6) return Infinity;
  let best = Infinity;
  for (const angle of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const c = Math.cos(angle), s = Math.sin(angle);
    let dot = 0;
    for (let i = 0; i < movement.length; i += 2) {
      dot += (movement[i]! * c - movement[i + 1]! * s) * model.deltas[i]!;
      dot += (movement[i]! * s + movement[i + 1]! * c) * model.deltas[i + 1]!;
    }
    // The same path at a smaller amplitude should still match.
    const correlation = dot / Math.sqrt(power * model.power);
    if (correlation < 0.88) continue;
    let pose = 0, worst = 0;
    for (let j = 0; j < input[0]!.values.length; j += 3) {
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < input.length; i++) {
        const a = input[i]!.values, b = model.frames[i]!.values;
        x += a[j]! * c - a[j + 1]! * s - b[j]!;
        y += a[j]! * s + a[j + 1]! * c - b[j + 1]!;
        z += a[j + 2]! - b[j + 2]!;
      }
      const error = x * x + y * y + z * z;
      pose += error;
      worst = Math.max(worst, error);
    }
    best = Math.min(best, (pose / (joints.length - 1) + worst * 0.5) / input.length ** 2 + 0.5 * (1 - correlation));
  }
  return best;
}

function motionReader(bind: Skeleton, language: LanguageId) {
  const models = wordSigns(language).map(sign => {
    const poses = signStates(bind, sign).map(state => project(state.hand));
    // One complete cycle is enough when the signer repeats a long path.
    const period = (poses.length - 1) / 2;
    if (Number.isInteger(period) && period >= 4 && poses.slice(period).every((pose, i) =>
      pose.every(({ x, y, z }, j) => {
        const p = poses[i]![j]!;
        return Math.hypot(x - p.x, y - p.y, z - p.z) < 1e-5;
      }))) poses.length = period + 1;
    const direct = template(poses.map(p => features(p)));
    const mirrored = template(poses.map(p => features(p, true)));
    return { word: sign.gloss, direct, mirrored };
  });
  const history: { frame: Frame; time: number }[] = [];
  let written = "";
  let lastSeen = -Infinity;
  return (points: Point[], time: number) => {
    if (time - lastSeen > 300 || time < lastSeen) {
      written = "";
      history.length = 0;
    }
    if (points.length !== 21 || time === lastSeen) return "";
    lastSeen = time;
    if (written) return "";
    const frame = features(landmarks.map(i => points[i]!));
    if (!frame.values.every(Number.isFinite)) return "";
    history.push({ frame, time });
    while (time - history[0]!.time > 3200) history.shift();
    let best = Infinity, next = Infinity, word = "";
    for (const model of models) {
      const { word: label, direct, mirrored } = model;
      const { frames } = direct;
      let error = Infinity;
      for (let start = 0; start <= history.length - Math.max(4, frames.length); start++) {
        const duration = time - history[start]!.time;
        if (duration < Math.max(210, (frames.length - 1) * 70) || duration > (frames.length - 1) * 480) continue;
        let cursor = start;
        const sample = frames.map((_, i) => {
          const at = history[start]!.time + duration * i / (frames.length - 1);
          while (cursor + 1 < history.length && history[cursor]!.time + history[cursor + 1]!.time < 2 * at) cursor++;
          return history[cursor]!.frame;
        });
        error = Math.min(error, score(sample, direct), score(sample, mirrored));
      }
      if (error < best) {
        next = best;
        best = error;
        word = label;
      } else next = Math.min(next, error);
    }
    // Short prefixes can look like a complete sign. Full circles provide stronger evidence.
    const limit = word === "PLEASE" || word === "SORRY" ? 0.31 : 0.08;
    if (best < limit && best < next * 0.8) written = word;
    return written;
  };
}

export function supportedWords(language: LanguageId) {
  return [...new Set([...wordSigns(language).map(sign => sign.gloss), ...Object.keys(recordings[language])])]
    .sort((a, b) => a.localeCompare(b, languages[language].locale));
}

export function wordReader(bind: Skeleton, language: LanguageId) {
  const motion = motionReader(bind, language);
  const decode = (data: string) => Float32Array.from(atob(data), c => (c.charCodeAt(0) - 128) / 32);
  const models = new Map(Object.entries(recordings[language]).map(([label, { packed }]) =>
    [label, packed.map(decode)] as const));
  for (const { label, packed } of variants[language]) models.get(label)!.push(decode(packed));
  let frames: Observation[] = [];
  let written = false;
  let last = -Infinity;
  return (points: Point[], time: number, other: Point[] = []) => {
    let word = "";
    if (time < last || time - last > 480) {
      if (!written && time > last) word = matchSequence(frames, models);
      motion([], time);
      frames = [];
      written = false;
    }
    if (!Number.isFinite(time) || time === last || !validHand(points)) return word;
    const direct = motion(points, time);
    last = time;
    if (written) return word;
    if (direct) {
      written = true;
      return direct;
    }
    const hands = [points];
    if (validHand(other)) hands.push(other);
    hands.sort((a, b) => a[0]!.x - b[0]!.x);
    frames.push({ time, hands });
    while (time - frames[0]!.time > 4000) frames.shift();
    return word;
  };
}
