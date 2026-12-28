import type { HandPose, HandShape, Keyframe } from "../../core/types";
import { moving, on, word } from "../build";
import { shapes } from "../shapes";

type Offset = NonNullable<HandPose["offset"]>;

export const move = (gloss: string, start: Keyframe, ...offsets: Offset[]) =>
  moving(word(gloss, start), ...offsets.map((offset) => ({ offset })));

export const twice = (gloss: string, start: Keyframe, step: Partial<Keyframe>) =>
  moving(word(gloss, start), step, { ...start, offset: start.offset ?? [0, 0, 0] }, step);

export function lift(gloss: string, shape: HandShape, forward: number) {
  const pose = (y: number, z: number) => ({
    ...on("chest", "pinky-finger-phalanx-proximal", shape, "in", "front", [-2, y, z]),
    other: on("chest", "middle-finger-phalanx-proximal", shapes.flat, "up", "in", [1, y - 3, z]),
  });
  return moving(word(gloss, pose(-7, 13)), pose(0, 13 + forward * 0.75), pose(7, 13 + forward));
}
