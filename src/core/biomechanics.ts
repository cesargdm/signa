import { MathUtils, Quaternion, Vector3 } from "three";
import { FOREARM_LENGTH, limitReach, SHOULDER, solveElbow, UPPER_ARM } from "./body";
import { flexFingers } from "./contacts";
import { FOREARM, JOINT_NAMES } from "./rig";
import { BODY_FRONT, clearance } from "./surface";
import { blend, type HandState, type SignerState } from "./timeline";
import type { JointName } from "./types";

type ArmPose = HandState & { elbow: Vector3 };
export type SolvedPose = SignerState & { hand: ArmPose; other: ArmPose };

const JOINT_RADII = JOINT_NAMES.map((name) =>
  name === "wrist" ? 0.028 : name.endsWith("metacarpal") ? 0.017 : name.endsWith("finger-tip") ? 0.01 : 0.012,
);
// Forearm thickness from the wrist toward the elbow, sampled every eighth of its length.
const FOREARM_RADII = [0.03, 0.03, 0.032, 0.034, 0.036, 0.038, 0.04, 0.04];

const _p = new Vector3();
const _guide = new Vector3();
const _along = new Vector3();

const shaft = new Vector3();
const limited = new Vector3();
const inverse = new Quaternion();
const DEG = MathUtils.DEG2RAD;
const EXTENSION = 80 * DEG;
const FLEXION = 70 * DEG;
const RADIAL = 22 * DEG;
const ULNAR = 35 * DEG;

function limitWrist(rotation: Quaternion, wrist: Vector3, elbow: Vector3) {
  // Express the forearm in palm coordinates. Side bend has less range than flexion.
  shaft.subVectors(elbow, wrist).normalize().applyQuaternion(inverse.copy(rotation).invert());
  // Soften the angle wrap when the authored hand points back along the arm.
  const flex = Math.atan2(shaft.x, Math.max(0.02, shaft.y));
  const deviation = Math.asin(MathUtils.clamp(shaft.z, -1, 1));
  const f = MathUtils.clamp(flex, -EXTENSION, FLEXION);
  const d = MathUtils.clamp(deviation, -RADIAL, ULNAR);
  if (shaft.y >= 0.02 && flex === f && deviation === d) return rotation;
  limited.set(Math.sin(f) * Math.cos(d), Math.cos(f) * Math.cos(d), Math.sin(d));
  return new Quaternion().setFromUnitVectors(limited, shaft).premultiply(rotation);
}

// The elbow can swing around the shoulder-wrist axis. Choose the swing that costs the least effort.
const SWING_STEPS = 6;
const SWING_STEP = 10 * DEG;
const THUMB_SIDE = new Vector3(0, 0, -1);

type Swing = {
  wrist: Vector3;
  center: Vector3;
  a: Vector3;
  b: Vector3;
  radius: number;
  inverse: Quaternion;
  thumb: Vector3;
  flip: number;
};

function handPush({ joints, rotation }: HandState, wrist: Vector3) {
  let push = 0;
  if (wrist.z > 0.32) return push;
  for (let i = 0; i < JOINT_NAMES.length; i++) {
    _p.subVectors(joints[JOINT_NAMES[i]!].position, joints.wrist.position).applyQuaternion(rotation).add(wrist);
    push = Math.max(push, clearance(_p.x, _p.y, _p.z, JOINT_RADII[i]!));
  }
  return push;
}

function swingOf(hand: HandState, flip?: number): Swing {
  const { rotation } = hand;
  const w = hand.position.clone();
  w.z += handPush(hand, w);
  limitReach(w);
  const rest = solveElbow(w, FOREARM.clone().applyQuaternion(rotation));
  const axis = new Vector3().subVectors(w, SHOULDER).normalize();
  const center = SHOULDER.clone().addScaledVector(axis, new Vector3().subVectors(rest, SHOULDER).dot(axis));
  const a = new Vector3().subVectors(rest, center);
  const radius = a.length();
  if (radius > 1e-6) a.divideScalar(radius);
  const b = new Vector3().crossVectors(axis, a);
  flip ??= b.x - b.y * 0.5 > 0 ? -1 : 1;
  b.multiplyScalar(flip);
  return {
    wrist: w,
    center,
    a,
    b,
    radius,
    inverse: rotation.clone().invert(),
    thumb: THUMB_SIDE.clone().applyQuaternion(rotation),
    flip,
  };
}

const _e = new Vector3();
const _upper = new Vector3();
const _fore = new Vector3();
const _hinge = new Vector3();
const _front = new Vector3();
const _thumb = new Vector3();

function elbowAt({ center, a, b, radius }: Swing, angle: number, out: Vector3) {
  return out
    .copy(center)
    .addScaledVector(a, radius * Math.cos(angle))
    .addScaledVector(b, radius * Math.sin(angle));
}

function strain(value: number, low: number, high: number) {
  const u = value < 0 ? -value / low : value / high;
  const over = Math.max(0, u - 0.8);
  return 0.15 * Math.min(u, 1.5) ** 2 + 2.5 * over * over;
}

function swingCost(swing: Swing, angle: number) {
  const { wrist } = swing;
  elbowAt(swing, angle, _e);
  _upper.subVectors(_e, SHOULDER).divideScalar(UPPER_ARM);
  _fore.subVectors(wrist, _e).divideScalar(FOREARM_LENGTH);

  let cost = 0.35 * angle * angle;
  // Holding the elbow high or wide tires the shoulder.
  const high = Math.max(0, _e.y - swing.center.y - swing.a.y * swing.radius - 0.03);
  const wide = Math.max(0, Math.min(SHOULDER.x - 0.1, wrist.x - 0.07) - _e.x);
  const behind = Math.max(0, Math.min(-0.04, swing.center.z + swing.a.z * swing.radius) - _e.z);
  const across = Math.max(0, _e.x - Math.max(-0.17, swing.center.x + swing.a.x * swing.radius));
  cost += 150 * high * high + 100 * wide * wide + 200 * behind * behind + 300 * across * across;

  shaft.copy(_fore).negate().applyQuaternion(swing.inverse);
  const flex = Math.atan2(shaft.x, shaft.y);
  const deviation = Math.asin(MathUtils.clamp(shaft.z, -1, 1));
  // Beyond a point people let the hand give way before they hoist the elbow.
  const wristStrain = strain(flex, EXTENSION, FLEXION) + strain(deviation, RADIAL, ULNAR);
  cost += (1.2 * wristStrain) / (1 + wristStrain / 1.2);

  // Forearm roll: the thumb rests in front of the elbow hinge and turns about 90° either way.
  _hinge.crossVectors(_upper, _fore);
  const bent = _hinge.length();
  if (bent > 0.15) {
    _hinge.divideScalar(bent);
    _front.crossVectors(_hinge, _fore);
    _thumb.copy(swing.thumb).addScaledVector(_fore, -swing.thumb.dot(_fore));
    const roll = Math.atan2(-_thumb.dot(_hinge), _thumb.dot(_front));
    const over = Math.max(0, Math.abs(roll) - 85 * DEG);
    cost += 0.8 * Math.min(1, over * over) * MathUtils.smoothstep(bent, 0.15, 0.4);
  }

  // Keep the elbow and forearm outside the ribs.
  let inside = 0;
  for (let i = 2; i <= 4; i++) {
    _p.lerpVectors(wrist, _e, i / 4);
    if (_p.y > 0.16) {
      inside = Math.max(inside, clearance(_p.x, _p.y, _p.z, 0.04));
      continue;
    }
    const ribs = 1 - (_p.x / 0.205) ** 2 - ((_p.z + 0.015) / 0.17) ** 2;
    if (ribs > 0) inside = Math.max(inside, ribs * 0.12);
  }
  return cost + 1500 * inside * inside + 10 * inside;
}

/** One elbow swing shared by every frame of a sign, so wrist rolls never rock the elbow. */
function chooseSwing(swings: Swing[]) {
  const cost = (angle: number) => {
    let sum = 0;
    for (const swing of swings) sum += swingCost(swing, angle);
    return sum;
  };
  let best = 0;
  let bestCost = cost(0);
  for (let k = -SWING_STEPS; k <= SWING_STEPS; k += 2) {
    if (!k) continue;
    const c = cost(k * SWING_STEP);
    if (c < bestCost) {
      bestCost = c;
      best = k * SWING_STEP;
    }
  }
  for (let step = SWING_STEP; step > SWING_STEP / 5; step /= 2) {
    const center = best;
    for (const angle of [center - step, center + step]) {
      if (Math.abs(angle) > SWING_STEPS * SWING_STEP + 1e-9) continue;
      const c = cost(angle);
      if (c < bestCost) {
        bestCost = c;
        best = angle;
      }
    }
  }
  return best;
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

const isMirrored = (a: HandState, b: HandState) =>
  a.position.distanceToSquared(b.position) < 1e-8 && a.rotation.equals(b.rotation);

type Fit = { elbow: Vector3; touch?: JointName };

function solveArm(
  hand: HandState & { elbow?: Vector3 },
  opposite: HandState,
  travel?: { from: ArmPose; to: ArmPose; t: number; guide: Vector3; mirror: number },
  fit?: Fit,
) {
  // Mirrored palms share a midline. Leave room for each finger pad as the wrist turns.
  // In transit it fades with the endpoints, so hands passing each other never snap apart.
  const mirror = travel ? travel.mirror : isMirrored(hand, opposite) ? 1 : 0;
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
  let guide = travel?.guide ?? hand.elbow ?? fit?.elbow;
  if (!guide) {
    const swing = swingOf(hand);
    guide = elbowAt(swing, chooseSwing([swing]), new Vector3());
  }
  // When the wrist cannot reach the authored angle, pivot on the touching joint to keep the contact.
  const anchor =
    fit?.touch && fit.touch !== "wrist" ? new Vector3().subVectors(joints[fit.touch].position, wristLocal) : undefined;
  let held = anchor?.clone().applyQuaternion(rotation).add(position);
  const passes = 5;
  for (let pass = 0; pass < passes; pass++) {
    limitReach(wrist);
    solveElbow(wrist, _along, elbow, guide);
    if (travel) {
      endAxis.subVectors(elbow, wrist).normalize();
      turned.multiplyQuaternions(transport.setFromUnitVectors(startAxis, endAxis), neutral);
    }
    constrained = limitWrist(turned, wrist, elbow);
    if (anchor && held && constrained !== rotation && pass < 3) {
      _p.copy(anchor).applyQuaternion(constrained);
      _p.subVectors(held, _p).sub(position).clampLength(0, 0.06).add(position);
      if (_p.distanceToSquared(wrist) > 1e-8) {
        wrist.copy(_p);
        limitReach(wrist);
        solveElbow(wrist, _along, elbow, guide);
        constrained = limitWrist(turned, wrist, elbow);
      }
    }
    let push = 0;
    let overlap = mirror ? Math.min(0, wrist.x - position.x) : 0;
    const near = wrist.z < BODY_FRONT + 0.22;
    for (let i = 0; (near || mirror) && i < JOINT_NAMES.length; i++) {
      const joint = joints[JOINT_NAMES[i]!];
      _p.subVectors(joint.position, wristLocal).applyQuaternion(constrained).add(wrist);
      if (near) push = Math.max(push, clearance(_p.x, _p.y, _p.z, JOINT_RADII[i]!));
      if (mirror) overlap = Math.max(overlap, (_p.x + 0.008) * mirror);
    }
    // Near the elbow, swinging it outward clears the ribs; pushing the wrist there would fling the hand away.
    for (let i = 1; i < 6; i++) {
      const t = i * 0.125;
      _p.lerpVectors(wrist, elbow, t);
      const depth = clearance(_p.x, _p.y, _p.z, FOREARM_RADII[i]!);
      if (depth > 0) push = Math.max(push, Math.min(depth / Math.max(0.6, 1 - t), 0.06));
    }
    if (Math.max(push, Math.abs(overlap)) < 1e-6 || pass === passes - 1) break;
    wrist.x -= 0.8 * overlap;
    wrist.z += push;
    if (held && pass < 2) {
      held.x -= 0.8 * overlap;
      held.z += push;
    } else held = undefined;
  }
  return { ...hand, position: wrist, elbow, rotation: constrained };
}

export function clearBody(state: SignerState): SolvedPose {
  return { ...state, hand: solveArm(state.hand, state.other), other: solveArm(state.other, state.hand) };
}

const COMFORT_REACH = 0.28;
const OPEN_DIRECTION = new Vector3(0, -0.6, 0.8);

// Hands held in open space sit forward and below the shoulder. Shift both hands of the whole sign
// together, so paths and contacts between the hands keep their shape.
function openSigningSpace(states: SignerState[], touches: [JointName?, JointName?][]) {
  if (touches.some(([a, b]) => a || b)) return states;
  let need = 0;
  for (const state of states) {
    for (const { position } of [state.hand, state.other]) {
      if (position.y < -0.3) continue;
      need = Math.max(need, COMFORT_REACH - position.distanceTo(SHOULDER));
    }
  }
  if (need <= 0) return states;
  const shift = OPEN_DIRECTION.clone().multiplyScalar(Math.min(0.08, need * 1.1));
  const move = (hand: HandState) =>
    hand.position.y < -0.3 ? hand : { ...hand, position: hand.position.clone().add(shift) };
  const focus = states[0]!.focus.clone().add(shift);
  return states.map((state) => ({ ...state, focus, hand: move(state.hand), other: move(state.other) }));
}

const solvedSigns = new WeakMap<SignerState[], SolvedPose[]>();

/** Solves every frame of one sign together so the elbow keeps a steady posture through it. */
export function clearSign(
  key: SignerState[] | undefined,
  states: SignerState[],
  touches: [JointName?, JointName?][],
): SolvedPose[] {
  const hit = key && solvedSigns.get(key);
  if (hit) return hit;
  states = openSigningSpace(states, touches);
  const fits = (["hand", "other"] as const).map((side, s) => {
    const result: Fit[] = [];
    let start = 0;
    while (start < states.length) {
      // Split where a compound sign moves to another part of the body.
      let end = start + 1;
      const origin = states[start]![side].position;
      while (end < states.length && states[end]![side].position.distanceTo(origin) < 0.22) end++;
      const swings: Swing[] = [];
      for (let i = start; i < end; i++) {
        swings.push(swingOf(states[i]![side], swings[0]?.flip));
      }
      // A few frames spread over the group describe it well enough.
      const stride = Math.ceil(swings.length / 3);
      const angle = chooseSwing(stride > 1 ? swings.filter((_, i) => i % stride === 0) : swings);
      swings.forEach((swing, i) =>
        result.push({ elbow: elbowAt(swing, angle, new Vector3()), touch: touches[start + i]?.[s] }),
      );
      start = end;
    }
    return result;
  });
  const solved = states.map((state, i) => {
    const hand = solveArm(state.hand, state.other, undefined, fits[0]![i]);
    const mirrored =
      state.hand.position.distanceToSquared(state.other.position) < 1e-8 &&
      state.hand.rotation.equals(state.other.rotation) &&
      state.hand.joints === state.other.joints &&
      touches[i]?.[0] === touches[i]?.[1];
    const other = mirrored
      ? { ...state.other, position: hand.position.clone(), elbow: hand.elbow.clone(), rotation: hand.rotation }
      : solveArm(state.other, state.hand, undefined, fits[1]![i]);
    return { ...state, hand, other };
  });
  if (key) solvedSigns.set(key, solved);
  return solved;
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

const _axisA = new Vector3();
const _axisB = new Vector3();
const _axis = new Vector3();
const _swingA = new Vector3();
const _swingB = new Vector3();
const _carry = new Quaternion();

function offAxis(arm: ArmPose, axis: Vector3, out: Vector3) {
  axis.subVectors(arm.position, SHOULDER).normalize();
  out.subVectors(arm.elbow, SHOULDER);
  return out.addScaledVector(axis, -out.dot(axis));
}

// Carry the elbow's swing around the moving shoulder-wrist axis, so it never cuts through that axis.
function swingGuide(a: ArmPose, b: ArmPose, wrist: Vector3, t: number) {
  offAxis(a, _axisA, _swingA);
  offAxis(b, _axisB, _swingB);
  _axis.subVectors(wrist, SHOULDER).normalize();
  if (_swingA.lengthSq() < 1e-6 || _swingB.lengthSq() < 1e-6 || _axisA.dot(_axisB) < -0.5) {
    return _guide.lerpVectors(a.elbow, b.elbow, t);
  }
  const length = MathUtils.lerp(_swingA.length(), _swingB.length(), t);
  _swingA.normalize().applyQuaternion(_carry.setFromUnitVectors(_axisA, _axis));
  _swingB.normalize().applyQuaternion(_carry.setFromUnitVectors(_axisB, _axis));
  if (_swingA.dot(_swingB) < -0.7) return _guide.lerpVectors(a.elbow, b.elbow, t);
  _guide.lerpVectors(_swingA, _swingB, t).normalize().multiplyScalar(length);
  return _guide.addScaledVector(_axis, UPPER_ARM * 0.5).add(SHOULDER);
}

/** ms a person takes to move between two signs: longer for far reaches and large turns of the hand. */
export function transitionTime(from: SolvedPose, to: SolvedPose) {
  let effort = 0;
  for (const side of ["hand", "other"] as const) {
    const reach = from[side].position.distanceTo(to[side].position);
    const turn = from[side].rotation.angleTo(to[side].rotation);
    effort = Math.max(effort, reach + 0.05 * turn);
  }
  return Math.round(MathUtils.clamp(250 + 620 * effort, 260, 560));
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
    const travel = prevSide.position.distanceTo(nextSide.position);
    if (prevSide.joints !== nextSide.joints) {
      // On the way to another sign the fingers take their shape before the hand arrives.
      const shaping =
        betweenSigns && travel > 0.04 ? Math.min(1, frac / (1 - 0.25 * MathUtils.smoothstep(travel, 0.04, 0.2))) : frac;
      flexFingers(blended[side].joints, prevSide.joints, nextSide.joints, shaping);
    }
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
      // Sideways reaches sag a little under gravity; vertical reaches bow gently forward.
      const sideways = Math.abs(_toSh.x - _fromSh.x) / travel;
      const dip = Math.min(0.016, travel * 0.07) * sideways;
      const swingOut = Math.min(0.012, travel * 0.045);
      blended[side].position.y -= dip * lift;
      blended[side].position.x -= swingOut * lift;
      if (!highFocus) blended[side].position.z += Math.min(0.02, travel * 0.07) * (1 - sideways) * lift;
    }
    if (!highFocus) continue;
    const arc = betweenSigns && side === "hand" ? Math.min(0.062, 0.012 + travel * 0.6) : Math.min(0.02, travel * 0.13);
    const curl =
      prevSide.joints === nextSide.joints
        ? 0
        : Math.max(
            prevSide.joints["thumb-tip"].position.distanceTo(nextSide.joints["thumb-tip"].position),
            prevSide.joints["index-finger-tip"].position.distanceTo(nextSide.joints["index-finger-tip"].position),
          );
    blended[side].position.z += Math.max(arc, Math.min(0.045, curl * 0.6)) * lift;
  }

  const mirror = (isMirrored(from.hand, from.other) ? 1 - t : 0) + (isMirrored(to.hand, to.other) ? t : 0);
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
    const guide = swingGuide(a, b, blended[side].position, elbowT);
    // Keep large changes of signing height from pulling the elbow through the ribs.
    if (betweenSigns) {
      const swing = a.elbow.distanceToSquared(b.elbow);
      const reach = a.position.distanceToSquared(b.position);
      guide.x -= (elbowT * (1 - elbowT) * Math.max(swing, reach * 0.5)) / UPPER_ARM;
    }
    return solveArm(blended[side], blended[side === "hand" ? "other" : "hand"], {
      from: a,
      to: b,
      t: rotT,
      guide,
      mirror,
    });
  }
  return { ...blended, hand: solve("hand"), other: solve("other") };
}
