import { MathUtils, Vector3 } from "three";
import { bend, shape } from "../languages/shapes";
import type { HandPose, Place } from "./types";

// Metres. The signer faces +z, so their right side is -x.
export const PLACES: Record<Place, Vector3> = {
  space: new Vector3(-0.19, 0.07, 0.26),
  forehead: new Vector3(0, 0.345, 0.098),
  temple: new Vector3(-0.066, 0.318, 0.054),
  eye: new Vector3(-0.032, 0.306, 0.087),
  ear: new Vector3(-0.081, 0.292, 0.015),
  nose: new Vector3(0, 0.275, 0.112),
  cheek: new Vector3(-0.05, 0.265, 0.081),
  mouth: new Vector3(0, 0.248, 0.108),
  chin: new Vector3(0, 0.219, 0.099),
  neck: new Vector3(0, 0.168, 0.055),
  shoulder: new Vector3(-0.14, 0.135, 0.12),
  chest: new Vector3(0, 0.02, 0.13),
  rest: new Vector3(-0.222, -0.424, 0.064),
};

export const SHOULDER = new Vector3(-0.181, 0.115, -0.005);
export const LEFT_SHOULDER = new Vector3(-SHOULDER.x, SHOULDER.y, SHOULDER.z);
export const UPPER_ARM = 0.29;
export const FOREARM_LENGTH = 0.26;

export const REST: HandPose = {
  shape: shape(
    { at: "index-finger-phalanx-proximal", offset: [2.2, 0.8, 1.3] },
    {
      index: bend(18, 26, 14),
      middle: bend(24, 34, 18),
      ring: bend(30, 42, 22),
      pinky: bend(36, 48, 26),
    },
  ),
  palm: "in",
  fingers: ["down", "down", "front"],
  at: { place: "rest", touch: "wrist" },
};

// Law of cosines at 159 degrees of elbow flexion.
const MIN_REACH = Math.sqrt(
  UPPER_ARM ** 2 + FOREARM_LENGTH ** 2 + 2 * UPPER_ARM * FOREARM_LENGTH * Math.cos(159 * MathUtils.DEG2RAD),
);
const MAX_REACH = UPPER_ARM + FOREARM_LENGTH - 1e-4;
const ARM_DIFF = UPPER_ARM ** 2 - FOREARM_LENGTH ** 2;
const UPPER_ARM_SQ = UPPER_ARM ** 2;
const FORWARD_POLE = new Vector3(-0.26, -0.3, 0);
const _reach = new Vector3();
const _pole = new Vector3();

export function limitReach(wrist: Vector3) {
  _reach.subVectors(wrist, SHOULDER);
  const distanceSq = _reach.lengthSq();
  if (distanceSq >= MIN_REACH ** 2 && distanceSq <= MAX_REACH ** 2) return;
  if (!distanceSq) _reach.set(0, 0, 1).multiplyScalar(MIN_REACH);
  wrist.addVectors(SHOULDER, _reach.clampLength(MIN_REACH, MAX_REACH));
}

function setRestingPole(wrist: Vector3, along: Vector3) {
  // A wrist roll should not swing the elbow. Keep gravity pulling the elbow downward
  // naturally so high signs (HOLA, AGUA, HELLO) avoid stiff lateral chicken-wing flare.
  const across = wrist.x > SHOULDER.x ? wrist.x - SHOULDER.x : 0;
  const lift = MathUtils.smoothstep(along.y, 0, 0.7);
  const forward = MathUtils.smoothstep(-along.z, 0, 0.7);
  _pole.set(-0.23 + 0.14 * along.x * (1 - lift) - 0.05 * lift, -0.72 + 0.34 * lift, 0.07 + 0.1 * along.z - 0.04 * lift);
  _pole.lerp(FORWARD_POLE, forward);
  _pole.x -= across * 0.72;
  // Fold outward beside the head to leave room for the palm.
  _pole.x -= 1.65 * (1 - MathUtils.smoothstep(wrist.distanceTo(SHOULDER), 0.11, 0.16));
  _pole.z += 0.16 * MathUtils.smoothstep(wrist.x, -0.14, 0.03) * (1 - MathUtils.smoothstep(wrist.z, 0.13, 0.2));
  // When reaching across the torso, bring the elbow in front of the rib cage.
  _pole.z +=
    1.05 *
    (1 - forward) *
    MathUtils.smoothstep(wrist.x, -0.015, 0.11) *
    (1 - MathUtils.smoothstep(wrist.y, 0.015, 0.1));
  // A hanging resting arm settles smoothly beside the hip with a subtle natural bend.
  const hanging = MathUtils.smoothstep(-wrist.y, 0.24, 0.4);
  if (hanging > 0) _pole.x *= 1 - 0.35 * hanging;
}

/** Two-bone IK for the right arm; `along` points from the wrist away from the hand. */
export function solveElbow(wrist: Vector3, along: Vector3, out = new Vector3(), guide?: Vector3): Vector3 {
  _reach.subVectors(wrist, SHOULDER);
  const rawLen = _reach.length();
  const distance = MathUtils.clamp(rawLen, UPPER_ARM - FOREARM_LENGTH, MAX_REACH);
  if (rawLen > 0) _reach.multiplyScalar(1 / rawLen);
  else _reach.set(0, 0, 1);
  const near = (ARM_DIFF + distance * distance) / (2 * distance);
  // Project the interpolated elbow onto the circle that preserves both bone lengths.
  if (guide) _pole.subVectors(guide, SHOULDER);
  else setRestingPole(wrist, along);
  _pole.addScaledVector(_reach, -_pole.dot(_reach));
  if (_pole.lengthSq() < 1e-10) {
    _pole.set(0, 0, 1);
    if (Math.abs(_reach.z) > 0.9) _pole.set(-1, 0, 0);
    _pole.addScaledVector(_reach, -_pole.dot(_reach));
  }
  _pole.normalize();
  const perp = Math.sqrt(Math.max(0, UPPER_ARM_SQ - near * near));
  return out.copy(SHOULDER).addScaledVector(_reach, near).addScaledVector(_pole, perp);
}
