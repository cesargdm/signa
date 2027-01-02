import { MathUtils, Quaternion, Vector3 } from "three";
import { limitReach, SHOULDER, solveElbow, UPPER_ARM } from "./body";
import { flexFingers } from "./contacts";
import { FOREARM, JOINT_NAMES } from "./rig";
import { blend, type HandState, type SignerState } from "./timeline";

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

const startAxis = new Vector3();
const endAxis = new Vector3();
const transport = new Quaternion();
const neutral = new Quaternion();
const endNeutral = new Quaternion();
const bend = new Quaternion();

function straighten(arm: ArmPose, axis: Vector3, out: Quaternion) {
  axis.subVectors(arm.elbow, arm.position).normalize();
  shaft.copy(axis).applyQuaternion(inverse.copy(arm.rotation).invert());
  return out.setFromUnitVectors(FOREARM, shaft).premultiply(arm.rotation);
}

function solveArm(
  hand: HandState & { elbow?: Vector3 },
  opposite: HandState,
  travel?: { from: ArmPose; to: ArmPose; t: number; guide: Vector3 },
) {
  // Mirrored palms share a midline. Leave room for each finger pad as the wrist turns.
  const mirrored = hand.position.distanceToSquared(opposite.position) < 1e-8 && hand.rotation.equals(opposite.rotation);
  const { joints, position, rotation } = hand;
  const wristLocal = joints.wrist.position;
  const wrist = position.clone();
  const elbow = new Vector3();
  _along.copy(FOREARM).applyQuaternion(rotation);
  const turned = travel ? new Quaternion() : rotation;
  let constrained = rotation;
  if (travel) {
    // Interpolate wrist bend separately from forearm roll to avoid folding backwards mid-turn.
    const { from, to, t } = travel;
    straighten(from, startAxis, neutral);
    straighten(to, endAxis, endNeutral);
    bend.copy(neutral).invert().multiply(from.rotation);
    inverse.copy(endNeutral).invert().multiply(to.rotation);
    bend.slerp(inverse, t);
    transport.setFromUnitVectors(endAxis, startAxis).multiply(endNeutral);
    neutral.slerp(transport, t).multiply(bend);
  }
  const passes = 5;
  for (let pass = 0; pass < passes; pass++) {
    limitReach(wrist);
    solveElbow(wrist, _along, elbow, travel?.guide ?? hand.elbow);
    if (travel) {
      endAxis.subVectors(elbow, wrist).normalize();
      turned.multiplyQuaternions(transport.setFromUnitVectors(startAxis, endAxis), neutral);
    }
    constrained = limitWrist(turned, wrist, elbow);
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

export type SideCurve = {
  prev?: Vector3;
  next?: Vector3;
};

export type CurveContext = {
  hand?: SideCurve;
  other?: SideCurve;
  enterSmooth?: boolean;
  exitSmooth?: boolean;
};

const _m0 = new Vector3();
const _m1 = new Vector3();
const _fromSh = new Vector3();
const _toSh = new Vector3();
const _arcPos = new Vector3();

// Asymmetric biological minimum-jerk easing: brisk launch (~0.42 peak velocity) and soft deceleration into target.
function quinticEase(t: number) {
  return t * t * t * (10 + t * (-15 + 6 * t));
}

function naturalEase(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return quinticEase(Math.pow(t, 0.88));
}

function easeCurve(frac: number, enterSmooth: boolean, exitSmooth: boolean, betweenSigns: boolean, spatial = 0) {
  if (enterSmooth && exitSmooth) return frac;
  if (enterSmooth) return frac * (1 + frac - frac * frac);
  if (exitSmooth) return frac * frac * (2 - frac);
  if (betweenSigns) return naturalEase(frac);
  // Keep rapid in-place wrist flicks crisp; soften larger arm reaches toward minimum-jerk quintic easing.
  const cubic = frac * frac * (3 - 2 * frac);
  const w = MathUtils.smoothstep(spatial, 0.05, 0.18);
  return w > 0 ? cubic + (quinticEase(frac) - cubic) * w : cubic;
}

// Evaluate cubic Hermite with Catmull-Rom tangents when passing smoothly through interior waypoints.
function catmullRom(out: Vector3, p1: Vector3, p2: Vector3, t: number, p0?: Vector3, p3?: Vector3) {
  if (!p0 && !p3) return out.lerpVectors(p1, p2, t);
  if (p0) _m0.subVectors(p2, p0).multiplyScalar(0.5);
  else _m0.subVectors(p2, p1);
  if (p3) _m1.subVectors(p3, p1).multiplyScalar(0.5);
  else _m1.subVectors(p2, p1);
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return out.set(
    h00 * p1.x + h10 * _m0.x + h01 * p2.x + h11 * _m1.x,
    h00 * p1.y + h10 * _m0.y + h01 * p2.y + h11 * _m1.y,
    h00 * p1.z + h10 * _m0.z + h01 * p2.z + h11 * _m1.z,
  );
}

export function moveBetween(
  from: SolvedPose,
  to: SolvedPose,
  frac: number,
  betweenSigns: boolean,
  curve?: CurveContext,
): SolvedPose {
  const enterSmooth = Boolean(!betweenSigns && curve?.enterSmooth);
  const exitSmooth = Boolean(!betweenSigns && curve?.exitSmooth);
  const spatial = Math.max(
    from.hand.position.distanceTo(to.hand.position),
    from.other.position.distanceTo(to.other.position),
  );
  const t = easeCurve(frac, enterSmooth, exitSmooth, betweenSigns, spatial);
  const blended = blend(from, to, t);
  const lift = Math.sin(Math.PI * t);
  const highFocus = Math.max(from.focus.y, to.focus.y) > 0.19;
  for (const side of ["hand", "other"] as const) {
    const prevSide = from[side];
    const nextSide = to[side];
    const sideCurve = !betweenSigns ? curve?.[side] : undefined;
    if (sideCurve?.prev || sideCurve?.next) {
      catmullRom(blended[side].position, prevSide.position, nextSide.position, t, sideCurve.prev, sideCurve.next);
    }
    if (prevSide.joints !== nextSide.joints) {
      flexFingers(blended[side].joints, prevSide.joints, nextSide.joints, frac);
    }
    const travel = prevSide.position.distanceTo(nextSide.position);
    // Human arms are hinged pendulums at the shoulder, not linear CNC rails: blend a gentle spherical shoulder arc.
    if (betweenSigns && travel > 0.05) {
      _fromSh.subVectors(prevSide.position, SHOULDER);
      _toSh.subVectors(nextSide.position, SHOULDER);
      const r0 = _fromSh.length();
      const r1 = _toSh.length();
      _arcPos.subVectors(blended[side].position, SHOULDER);
      const rMid = _arcPos.length();
      const rTarget = r0 + (r1 - r0) * t;
      if (rMid > 0.05 && rTarget > rMid) {
        const pull = Math.min(0.032, (rTarget - rMid) * 0.42) * lift;
        blended[side].position.addScaledVector(_arcPos, pull / rMid);
      }
      const dip = Math.min(0.018, travel * 0.075);
      const swingOut = Math.min(0.014, travel * 0.05);
      blended[side].position.y -= dip * lift;
      blended[side].position.x -= swingOut * lift;
    }
    if (!highFocus) continue;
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
    const a = from[side];
    const b = to[side];
    if (
      a.joints === b.joints &&
      a.rotation.equals(b.rotation) &&
      a.position.equals(b.position) &&
      a.elbow.equals(b.elbow) &&
      blended[side].position.equals(a.position)
    )
      return a;
    const travelDist = a.position.distanceTo(b.position);
    // Proximal-to-distal overlapping action: elbow initiates slightly ahead of wrist transport, wrist rotation follows smoothly.
    const elbowLead = betweenSigns ? 1.12 : !enterSmooth && !exitSmooth && travelDist > 0.08 ? 1.05 : 1;
    const elbowT =
      elbowLead > 1 ? easeCurve(Math.min(1, frac * elbowLead), enterSmooth, exitSmooth, betweenSigns, spatial) : t;
    const rotT =
      betweenSigns && travelDist > 0.06 ? MathUtils.lerp(t, Math.pow(t, 1.14), Math.min(1, travelDist / 0.28)) : t;
    const guide = _guide.lerpVectors(a.elbow, b.elbow, elbowT);
    // Keep large changes of signing height from pulling the elbow through the ribs.
    if (betweenSigns) {
      const swing = a.elbow.distanceToSquared(b.elbow);
      const reach = a.position.distanceToSquared(b.position);
      guide.x -= (elbowT * (1 - elbowT) * Math.max(swing, reach * 0.5)) / UPPER_ARM;
    }
    return solveArm(blended[side], blended[side === "hand" ? "other" : "hand"], { from: a, to: b, t: rotT, guide });
  }
  return { ...blended, hand: solve("hand"), other: solve("other") };
}
