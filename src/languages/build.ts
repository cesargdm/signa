import type { Aim, HandPose, HandShape, JointName, Keyframe, Place, Sign } from "../core/types";

export const still = (gloss: string, shape: HandShape, palm: Aim = "front", fingers: Aim = "up"): Sign => ({
  gloss,
  frames: [{ shape, palm, fingers }],
});

/** A static pose with its `touch` joint on a place of the body. */
export const on = (
  place: Place,
  touch: JointName,
  shape: HandShape,
  palm: Aim,
  fingers: Aim,
  offset?: HandPose["offset"],
): HandPose => ({ shape, palm, fingers, at: { place, touch }, offset });

export const word = (gloss: string, pose: HandPose): Sign => ({ gloss, frames: [pose] });

/** Both hands doing the same thing, mirrored. */
export const both = (sign: Sign): Sign => {
  const [first, ...rest] = sign.frames.map((frame) => ({ ...frame, other: { ...frame, other: undefined } }));
  return { ...sign, frames: [first!, ...rest] };
};

/** A held start pose followed by changes, each inheriting from the previous frame. */
export const moving = (start: Sign, ...steps: Partial<Keyframe>[]): Sign => {
  const frames: Sign["frames"] = [start.frames[0]];
  for (const step of steps) frames.push({ ...frames.at(-1)!, ms: 220, ...step });
  return { ...start, frames };
};

export const drawn = (sign: Sign, trail: JointName = "index-finger-tip"): Sign => ({ ...sign, trail });

export const trace = (start: Sign, ...points: [number, number, number][]): Sign =>
  moving(start, ...points.map((offset) => ({ offset })));
