import { Vector3 } from "three";
import { bend, shape, thumb } from "../languages/shapes";
import type { HandPose, Place } from "./types";

// Metres. The signer faces +z, so their right side is -x.
export const PLACES: Record<Place, Vector3> = {
  space: new Vector3(-0.19, 0.07, 0.26),
  temple: new Vector3(-0.092, 0.318, 0.055),
  cheek: new Vector3(-0.058, 0.265, 0.095),
  mouth: new Vector3(0, 0.248, 0.108),
  chin: new Vector3(0, 0.208, 0.102),
  chest: new Vector3(0, 0.02, 0.13),
  rest: new Vector3(-0.235, -0.25, 0.11),
};

export const SHOULDER = new Vector3(-0.163, 0.115, -0.005);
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
  // Swivel toward where the hand would put the elbow, biased down and out as arms rest.
  const pole = wrist.clone().addScaledVector(along, FOREARM_LENGTH).sub(SHOULDER);
  pole.add(new Vector3(-0.06, -0.5, -0.03));
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  return SHOULDER.clone()
    .addScaledVector(axis, near)
    .addScaledVector(pole, Math.sqrt(Math.max(0, UPPER_ARM ** 2 - near ** 2)));
}
