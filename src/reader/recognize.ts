import type { LanguageId } from "../languages";
import poses from "./poses.json";

type Point = { x: number; y: number; z: number };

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
      (end.z - wrist.z) * 0.35,
      distance(end, base),
      distance(end, points[5]!),
      distance(end, points[17]!),
      distance(end, points[4]!),
    );
  }
  vector.push(distance(points[8]!, points[12]!), distance(points[12]!, points[16]!));
  return vector.map(value => Math.round(100 * value / scale));
}

export function recognize(points: Point[], left: boolean, language: LanguageId) {
  if (points.length !== 21) return "";
  const input = describe(points, left);
  let best = Infinity;
  let next = Infinity;
  let letter = "";
  for (const [name, models] of Object.entries(poses[language])) {
    const distance = Math.min(...models.map(model =>
      Math.sqrt(model.reduce((sum, v, i) => sum + (v - input[i]!) ** 2, 0) / input.length),
    ));
    if (distance < best) {
      next = best;
      best = distance;
      letter = name;
    } else next = Math.min(next, distance);
  }
  return best < 25 && best < next * 0.91 ? letter : "";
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
