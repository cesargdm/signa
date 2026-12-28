import { MathUtils, Quaternion, Vector3 } from "three";
import { limitReach, solveElbow, UPPER_ARM } from "./body";
import { flexFingers } from "./contacts";
import { FOREARM, JOINT_NAMES } from "./rig";
import { blend, ease, type HandState, type SignerState } from "./timeline";

type ArmPose = HandState & { elbow: Vector3 };
export type SolvedPose = SignerState & { hand: ArmPose; other: ArmPose };

const JOINT_RADII = JOINT_NAMES.map((name) =>
  name === "wrist" ? 0.028 : name.endsWith("metacarpal") ? 0.017 : name.endsWith("finger-tip") ? 0.01 : 0.012,
);

const _p = new Vector3();
const _guide = new Vector3();
const _along = new Vector3();

// Ellipsoids in signer space shared by both faces. Expand each by the joint radius.
function surface(
  x: number,
  y: number,
  z: number,
  radius: number,
  width: number,
  center: number,
  height: number,
  front: number,
  depth: number,
) {
  const rx = width + radius;
  const ry = height + radius;
  const d = 1 - (x * x) / (rx * rx) - ((y - center) * (y - center)) / (ry * ry);
  return d > 0 ? front - depth + (depth + radius) * Math.sqrt(d) - z : 0;
}

function clearance(x: number, y: number, z: number, radius: number) {
  // The nose extends furthest forward.
  if (z >= 0.125 + radius) return 0;
  let m = 0;
  let v = surface(x, y, z, radius, 0.082, 0.36, 0.046, 0.112, 0.097);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.073, 0.34, 0.095, 0.112, 0.086);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.066, 0.275, 0.062, 0.107, 0.06);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.029, 0.275, 0.033, 0.125, 0.03);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.043, 0.219, 0.02, 0.102, 0.045);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.051, 0.18, 0.065, 0.056, 0.055);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.192, 0.089, 0.078, 0.102, 0.067);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.19, -0.015, 0.168, 0.118, 0.086);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.169, -0.147, 0.21, 0.116, 0.09);
  if (v > m) m = v;
  return m;
}

const shaft = new Vector3();
const limited = new Vector3();
const inverse = new Quaternion();

function limitWrist(rotation: Quaternion, wrist: Vector3, elbow: Vector3) {
  // Express the forearm in palm coordinates. Side bend has less range than flexion.
  shaft.subVectors(elbow, wrist).normalize().applyQuaternion(inverse.copy(rotation).invert());
  // Soften the angle wrap when the authored hand points back along the arm.
  const flex = Math.atan2(shaft.x, Math.max(0.02, shaft.y));
  const deviation = Math.asin(MathUtils.clamp(shaft.z, -1, 1));
  const f = MathUtils.clamp(flex, -80 * MathUtils.DEG2RAD, 70 * MathUtils.DEG2RAD);
  const d = MathUtils.clamp(deviation, -22 * MathUtils.DEG2RAD, 35 * MathUtils.DEG2RAD);
  if (shaft.y >= 0.02 && flex === f && deviation === d) return rotation;
  limited.set(Math.sin(f) * Math.cos(d), Math.cos(f) * Math.cos(d), Math.sin(d));
  return new Quaternion().setFromUnitVectors(limited, shaft).premultiply(rotation);
}

function solveArm(hand: HandState & { elbow?: Vector3 }, opposite: HandState, guide?: Vector3) {
  // Mirrored palms share a midline. Leave room for each finger pad as the wrist turns.
  const mirrored = hand.position.distanceToSquared(opposite.position) < 1e-8 && hand.rotation.equals(opposite.rotation);
  const { joints, position, rotation } = hand;
  const wristLocal = joints.wrist.position;
  const wrist = position.clone();
  const elbow = new Vector3();
  _along.copy(FOREARM).applyQuaternion(rotation);
  let constrained = rotation;
  const passes = 5;
  for (let pass = 0; pass < passes; pass++) {
    limitReach(wrist);
    solveElbow(wrist, _along, elbow, guide ?? hand.elbow);
    constrained = limitWrist(rotation, wrist, elbow);
    let push = 0;
    let overlap = mirrored ? Math.min(0, wrist.x - position.x) : 0;
    for (let i = 0; i < JOINT_NAMES.length; i++) {
      const joint = joints[JOINT_NAMES[i]!];
      _p.subVectors(joint.position, wristLocal).applyQuaternion(constrained).add(wrist);
      push = Math.max(push, clearance(_p.x, _p.y, _p.z, JOINT_RADII[i]!));
      if (mirrored) overlap = Math.max(overlap, _p.x + 0.008);
    }
    for (let i = 0; i < 8; i++) {
      const t = i * 0.125;
      _p.lerpVectors(wrist, elbow, t);
      push = Math.max(push, clearance(_p.x, _p.y, _p.z, 0.031 + 0.012 * t) / (1 - t));
    }
    if (Math.max(push, Math.abs(overlap)) < 1e-6 || pass === passes - 1) break;
    wrist.x -= 0.8 * overlap;
    wrist.z += push;
  }
  return { ...hand, position: wrist, elbow, rotation: constrained };
}

export function clearBody(state: SignerState): SolvedPose {
  return { ...state, hand: solveArm(state.hand, state.other), other: solveArm(state.other, state.hand) };
}

export function moveBetween(from: SolvedPose, to: SolvedPose, frac: number, betweenSigns: boolean): SolvedPose {
  const t = ease(frac);
  const blended = blend(from, to, t);
  const lift = Math.sin(Math.PI * t);
  const highFocus = Math.max(from.focus.y, to.focus.y) > 0.19;
  for (const side of ["hand", "other"] as const) {
    const prevSide = from[side];
    const nextSide = to[side];
    if (prevSide.joints !== nextSide.joints) {
      flexFingers(blended[side].joints, prevSide.joints, nextSide.joints, frac);
    }
    if (!highFocus) continue;
    const travel = prevSide.position.distanceTo(nextSide.position);
    const arc = betweenSigns && side === "hand" ? 0.062 : Math.min(0.02, travel * 0.13);
    const curl =
      prevSide.joints === nextSide.joints
        ? 0
        : Math.max(
            prevSide.joints["thumb-tip"].position.distanceTo(nextSide.joints["thumb-tip"].position),
            prevSide.joints["index-finger-tip"].position.distanceTo(nextSide.joints["index-finger-tip"].position),
          );
    blended[side].position.z += Math.max(arc, Math.min(0.045, curl * 0.6)) * lift;
  }

  function solve(side: "hand" | "other") {
    const guide = _guide.lerpVectors(from[side].elbow, to[side].elbow, t);
    // Keep large changes of signing height from pulling the elbow through the ribs.
    if (betweenSigns) {
      const swing = from[side].elbow.distanceToSquared(to[side].elbow);
      const reach = from[side].position.distanceToSquared(to[side].position);
      guide.x -= (t * (1 - t) * Math.max(swing, reach * 0.5)) / UPPER_ARM;
    }
    return solveArm(blended[side], blended[side === "hand" ? "other" : "hand"], guide);
  }
  return { ...blended, hand: solve("hand"), other: solve("other") };
}
