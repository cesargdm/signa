import {
  bodyMismatchPenalty,
  handInBodySpace,
  summarizeObservedBody,
  type BodyLandmarks,
  type BodySpacePoint,
  type SignBodyProfile,
} from "../core/cues";
import type { Point3 } from "./features";

export type Observation = { time: number; hands: Point3[][]; body?: BodyLandmarks };
const bins = 8;
// Each hand contributes a wrist offset and six wrist-relative 3D landmarks per bin.
const width = 20;
const stride = width * 2;

function palm(hand: Point3[]) {
  const a = hand[0]!, b = hand[9]!;
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function validHand(points: Point3[]) {
  return points.length === 21 && points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))
    && palm(points) > 1e-6;
}

export function describeSequence(frames: Observation[], mirror = false) {
  const scales = frames.flatMap(f => f.hands.map(palm)).sort((a, b) => a - b);
  const unit = scales[Math.floor(scales.length / 2)]!;
  // Exclude leading and trailing rest without losing dips inside the sign.
  const high = Math.min(...frames.flatMap(f => f.hands.map(h => h[0]!.y)));
  const raised = (f: Observation) => f.hands.some(h => h[0]!.y <= high + unit * 3.2);
  let end = frames.length;
  while (end && !raised(frames[end - 1]!)) end--;
  const active = frames.slice(frames.findIndex(raised), end);
  if (active.length >= 5) frames = active;
  const start = frames[0]!.time, span = frames.at(-1)!.time - start;
  const values = new Float32Array(stride * bins);
  const center = frames.flatMap(f => f.hands.map(h => h[0]!));
  const cx = center.reduce((sum, p) => sum + p.x, 0) / center.length;
  const cy = center.reduce((sum, p) => sum + p.y, 0) / center.length;
  for (let i = 0; i < bins; i++) {
    const at = start + span * (i + 0.5) / bins;
    let total = 0;
    for (const { time, hands } of frames) {
      const weight = Math.max(0, 1 - Math.abs(at - time) * bins / (span * 1.35));
      if (!weight) continue;
      total += weight;
      for (let j = 0; j < hands.length; j++) {
        const hand = hands[mirror ? hands.length - 1 - j : j]!, wrist = hand[0]!;
        const scale = Math.max(unit * 0.6, palm(hand));
        let k = i * stride + j * width;
        const add = (v: number) => {
          values[k] = values[k]! + weight * v;
          k++;
        };
        add((wrist.x - cx) / unit * (mirror ? -1 : 1));
        add((wrist.y - cy) / unit);
        for (const id of [9, 4, 8, 12, 16, 20]) {
          const p = hand[id]!;
          add((p.x - wrist.x) / scale * (mirror ? -1 : 1));
          add((p.y - wrist.y) / scale);
          add((p.z - wrist.z) * 0.6 / scale);
        }
      }
    }
    if (total) for (let j = i * stride; j < (i + 1) * stride; j++) values[j] = values[j]! / total;
  }
  return values;
}

function distance(a: Float32Array, b: Float32Array) {
  let error = 0;
  for (let i = 0; i < bins; i++) {
    let best = Infinity;
    for (let j = Math.max(0, i - 2); j <= Math.min(bins - 1, i + 2); j++) {
      // Penalize large camera roll and allow up to two bins of timing drift.
      let dot = 1, cross = 0, cost = i === j ? 0 : 0.08;
      for (let k = 0; k < stride; k++) {
        const x = a[i * stride + k]!, y = b[j * stride + k]!;
        const component = k % width;
        const weight = component < 2 ? 0.1 : 1;
        cost += (x - y) ** 2 * weight;
        if (component === 0 || component % 3 === 2) {
          const v = a[i * stride + k + 1]!, w = b[j * stride + k + 1]!;
          dot += weight * (x * y + v * w);
          cross += weight * (x * w - v * y);
        }
      }
      const roll = Math.min(0.36, Math.atan2(Math.abs(cross), dot));
      best = Math.min(best, cost + 2 * (dot * (1 - Math.cos(roll)) - Math.abs(cross) * Math.sin(roll)));
    }
    // Average distances so a brief tracking dropout cannot dominate the whole sign.
    error += Math.sqrt(Math.max(0, Math.min(best, 5)));
  }
  return (error / bins) ** 2 / stride;
}

export function matchSequence(
  frames: Observation[],
  models: Map<string, Float32Array[]>,
  bodyProfiles?: Map<string, SignBodyProfile>,
) {
  if (frames.length < 5 || frames.at(-1)!.time - frames[0]!.time < 220) return "";
  const input = describeSequence(frames), mirrored = describeSequence(frames, true);

  // When head/shoulder landmarks are available on enough frames, extract body-space cues to disambiguate candidates.
  let observedBody: ReturnType<typeof summarizeObservedBody>;
  if (bodyProfiles && bodyProfiles.size > 0) {
    const bodySamples: BodySpacePoint[] = [];
    for (const f of frames) {
      if (!f.body || !f.hands.length) continue;
      // Pick the highest hand in frame (dominant active hand for head/shoulder contact signs).
      let bestHand = f.hands[0]!;
      for (let i = 1; i < f.hands.length; i++) {
        if (f.hands[i]![9]!.y < bestHand[9]!.y) bestHand = f.hands[i]!;
      }
      const palm = bestHand[9]!;
      const tip = bestHand[8]!;
      bodySamples.push(handInBodySpace({ x: (palm.x + tip.x) * 0.5, y: (palm.y + tip.y) * 0.5 }, f.body));
    }
    if (bodySamples.length >= Math.max(3, frames.length * 0.3)) {
      observedBody = summarizeObservedBody(bodySamples);
    }
  }

  const two = frames.filter(f => f.hands.length === 2).length >= frames.length * 0.3;
  const bodyWeight = two ? 0.042 : 0.032;

  let best = Infinity, next = Infinity, word = "";
  for (const [label, references] of models) {
    let error = Infinity;
    for (const ref of references) error = Math.min(error, distance(input, ref), distance(mirrored, ref));
    if (observedBody) {
      const expected = bodyProfiles?.get(label);
      if (expected) error += bodyMismatchPenalty(observedBody, expected) * bodyWeight;
    }
    if (error < best) {
      next = best;
      best = error;
      word = label;
    } else next = Math.min(next, error);
  }
  // A poor absolute fit needs a clearer lead over the runner-up.
  const loss = best / (two ? 0.085 : 0.04);
  return loss < 1 && best < next * (0.85 - 0.35 * loss) ? word : "";
}
