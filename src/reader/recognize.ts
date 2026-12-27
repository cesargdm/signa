import type { LanguageId } from "../languages";
import poses from "./poses.json";

type Point = { x: number; y: number; z: number };

const depthWeight = 0.35;

function describe(points: Point[], left: boolean) {
  const wrist = points[0]!;
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  let scale = 0;
  for (const tip of [8, 12, 16, 20]) {
    scale += distance(wrist, points[tip - 3]!);
    for (let i = tip - 2; i <= tip; i++) scale += distance(points[i]!, points[i - 1]!);
  }
  // Scale by wrist-to-tip bone lengths, so curling a finger doesn't resize the hand.
  scale /= 7.5;
  const vector: number[] = [];
  for (const tip of [4, 8, 12, 16, 20]) {
    const end = points[tip]!;
    const base = points[tip - 3]!;
    vector.push(
      (end.x - wrist.x) * (left ? -1 : 1),
      end.y - wrist.y,
      (end.z - wrist.z) * depthWeight,
      distance(end, base),
      distance(end, points[5]!),
      distance(end, points[17]!),
      distance(end, points[4]!),
    );
  }
  vector.push(distance(points[8]!, points[12]!), distance(points[12]!, points[16]!));
  return vector.map(value => Math.round(100 * value / scale));
}

// Only the first three entries per fingertip rotate. All other features are distances.
function tilt(input: number[], axis: 0 | 1, radians: number) {
  const tilted = input.slice();
  const c = Math.cos(radians), s = Math.sin(radians);
  for (let i = 0; i < 35; i += 7) {
    const position = input[i + axis]!;
    const depth = input[i + 2]! / depthWeight;
    tilted[i + axis] = position * c - depth * s;
    tilted[i + 2] = (depth * c + position * s) * depthWeight;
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

export function recognize(points: Point[], left: boolean, language: LanguageId) {
  if (points.length !== 21) return "";
  const input = describe(points, left);
  if (!input.every(Number.isFinite)) return "";
  const views = [tilt(input, 0, -0.22), tilt(input, 0, 0.22), tilt(input, 1, -0.22), tilt(input, 1, 0.22)];
  let best = Infinity;
  let next = Infinity;
  let letter = "";
  for (const [name, models] of Object.entries(poses[language])) {
    let error = Infinity;
    for (const model of models) {
      error = Math.min(error, alignedError(input, model));
      for (const view of views) error = Math.min(error, alignedError(view, model) + 360);
    }
    const distance = Math.sqrt(error / input.length);
    if (distance < best) {
      next = best;
      best = distance;
      letter = name;
    } else next = Math.min(next, distance);
  }
  return best < 23 && best < next * 0.88 ? letter : "";
}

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
