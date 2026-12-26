import { Vector3 } from "three";
import { bend, shape, thumb } from "../languages/shapes";
import type { HandPose, Place } from "./types";

// Metres. The signer faces +z, so their right side is -x.
export const PLACES: Record<Place, Vector3> = {
  space: new Vector3(-0.19, 0.07, 0.26),
  temple: new Vector3(-0.066, 0.318, 0.054),
  cheek: new Vector3(-0.05, 0.265, 0.081),
  mouth: new Vector3(0, 0.248, 0.108),
  chin: new Vector3(0, 0.219, 0.099),
  chest: new Vector3(0, 0.02, 0.13),
  rest: new Vector3(-0.231, -0.419, 0.082),
};

export const SHOULDER = new Vector3(-0.181, 0.115, -0.005);
export const UPPER_ARM = 0.29;
export const FOREARM_LENGTH = 0.26;

export const REST: HandPose = {
  shape: shape(thumb.side, {}, bend(15, 20, 10)),
  palm: "in",
  fingers: ["down", "down", "front"],
  at: { place: "rest", touch: "wrist" },
};

/** Two-bone IK for the right arm; `along` points from the wrist away from the hand. */
export function solveElbow(wrist: Vector3, along: Vector3): Vector3 {
  const reach = wrist.clone().sub(SHOULDER);
  const distance = Math.min(reach.length(), UPPER_ARM + FOREARM_LENGTH - 1e-4);
  const axis = reach.normalize();
  const near = (UPPER_ARM ** 2 - FOREARM_LENGTH ** 2 + distance ** 2) / (2 * distance);
  // Let the elbow rise outward when the fingers turn down, keeping the wrist clear.
  const across = Math.max(0, wrist.x - SHOULDER.x);
  const pole = new Vector3(-0.27 - across, -0.4 * (1 - Math.max(0, along.y)), 0.08);
  pole.addScaledVector(along, FOREARM_LENGTH);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  return SHOULDER.clone()
    .addScaledVector(axis, near)
    .addScaledVector(pole, Math.sqrt(Math.max(0, UPPER_ARM ** 2 - near ** 2)));
}
