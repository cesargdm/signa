import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import type { Aim, Direction, FingerName, HandShape, JointName } from "./types";

export type Joint = { position: Vector3; quaternion: Quaternion };
export type Skeleton = Record<JointName, Joint>;

// Bind-pose frame of the WebXR generic right hand.
const T = new Vector3(0, 0, -1); // thumb side
const F = new Vector3(0, -1, 0); // along the fingers
const P = new Vector3(-1, 0, 0); // out of the palm

export const FOREARM = F.clone().negate();

export const JOINT_NAMES: readonly JointName[] = [
  "wrist",
  "thumb-metacarpal",
  "thumb-phalanx-proximal",
  "thumb-phalanx-distal",
  "thumb-tip",
  "index-finger-metacarpal",
  "index-finger-phalanx-proximal",
  "index-finger-phalanx-intermediate",
  "index-finger-phalanx-distal",
  "index-finger-tip",
  "middle-finger-metacarpal",
  "middle-finger-phalanx-proximal",
  "middle-finger-phalanx-intermediate",
  "middle-finger-phalanx-distal",
  "middle-finger-tip",
  "ring-finger-metacarpal",
  "ring-finger-phalanx-proximal",
  "ring-finger-phalanx-intermediate",
  "ring-finger-phalanx-distal",
  "ring-finger-tip",
  "pinky-finger-metacarpal",
  "pinky-finger-phalanx-proximal",
  "pinky-finger-phalanx-intermediate",
  "pinky-finger-phalanx-distal",
  "pinky-finger-tip",
];

const FINGERS: readonly FingerName[] = ["index", "middle", "ring", "pinky"];
// Both meshes taper from knuckle to tip, so parallel fingers leave visible gaps.
const FLAT_SPREAD: Record<FingerName, number> = { index: -5, middle: 0, ring: 4, pinky: 6.5 };
const FINGER_CHAINS: Record<FingerName, readonly JointName[]> = {
  index: [
    "index-finger-metacarpal",
    "index-finger-phalanx-proximal",
    "index-finger-phalanx-intermediate",
    "index-finger-phalanx-distal",
    "index-finger-tip",
  ],
  middle: [
    "middle-finger-metacarpal",
    "middle-finger-phalanx-proximal",
    "middle-finger-phalanx-intermediate",
    "middle-finger-phalanx-distal",
    "middle-finger-tip",
  ],
  ring: [
    "ring-finger-metacarpal",
    "ring-finger-phalanx-proximal",
    "ring-finger-phalanx-intermediate",
    "ring-finger-phalanx-distal",
    "ring-finger-tip",
  ],
  pinky: [
    "pinky-finger-metacarpal",
    "pinky-finger-phalanx-proximal",
    "pinky-finger-phalanx-intermediate",
    "pinky-finger-phalanx-distal",
    "pinky-finger-tip",
  ],
};
const THUMB: readonly JointName[] = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"];
const DEG = Math.PI / 180;
const IDENTITY = new Quaternion();

const poseCache = new WeakMap<Skeleton, WeakMap<HandShape, Skeleton>>();
const orientCache = new Map<string, Quaternion>();

const _dir = new Vector3();
const _flexAxis = new Vector3();
const _seg = new Vector3();
const _stepQ = new Quaternion();
const _totalQ = new Quaternion();
const _from = new Vector3();
const _to = new Vector3();
const _turn = new Quaternion();
const _worldM = new Matrix4();
const _modelM = new Matrix4().makeBasis(T, F, P).transpose();
const _cross = new Vector3();

export function poseHand(bind: Skeleton, shape: HandShape): Skeleton {
  let byShape = poseCache.get(bind);
  if (byShape) {
    const hit = byShape.get(shape);
    if (hit) return hit;
  } else {
    byShape = new WeakMap();
    poseCache.set(bind, byShape);
  }

  const pose = {} as Skeleton;
  for (let i = 0; i < JOINT_NAMES.length; i++) {
    const name = JOINT_NAMES[i]!;
    const j = bind[name];
    pose[name] = { position: j.position.clone(), quaternion: j.quaternion.clone() };
  }

  const flat = FINGERS.every((name) => {
    const { mcp, pip, dip, spread } = shape[name];
    return !mcp && !pip && !dip && !spread;
  });
  for (let f = 0; f < FINGERS.length; f++) {
    const name = FINGERS[f]!;
    const finger = shape[name];
    const mcp = MathUtils.clamp(finger.mcp, -30, 95);
    const pip = MathUtils.clamp(finger.pip, 0, 110);
    const dip = MathUtils.clamp(finger.dip, -10, 80);
    // The collateral ligaments tighten as the knuckle closes.
    const abduction = 25 - 20 * MathUtils.smoothstep(mcp, 20, 90);
    const spread = flat ? FLAT_SPREAD[name] : MathUtils.clamp(finger.spread ?? 0, -abduction, abduction);
    const chain = FINGER_CHAINS[name];
    _dir.subVectors(bind[chain[4]!].position, bind[chain[1]!].position).normalize();
    _flexAxis.crossVectors(_dir, P).normalize();
    const splay = Math.atan2(_dir.dot(T), _dir.dot(F));
    _totalQ.identity();

    for (let i = 1; i < 5; i++) {
      const id = chain[i]!;
      const parent = chain[i - 1]!;
      _seg.subVectors(bind[id].position, bind[parent].position).applyQuaternion(_totalQ);
      pose[id].position.addVectors(pose[parent].position, _seg);
      if (i === 1) _totalQ.multiply(_stepQ.setFromAxisAngle(P, splay - spread * DEG));
      const angle = i === 1 ? mcp : i === 2 ? pip : i === 3 ? dip : 0;
      if (angle) _totalQ.multiply(_stepQ.setFromAxisAngle(_flexAxis, angle * DEG));
      pose[id].quaternion.multiplyQuaternions(_totalQ, bind[id].quaternion);
    }
  }

  reachThumb(bind, pose, thumbTarget(pose, shape));
  byShape.set(shape, pose);
  return pose;
}

export function thumbTarget(pose: Skeleton, { thumb }: HandShape): Vector3 {
  const [t, f, p] = thumb.offset;
  return pose[thumb.at].position
    .clone()
    .addScaledVector(T, t / 100)
    .addScaledVector(F, f / 100)
    .addScaledVector(P, p / 100);
}

// CCD inverse kinematics; minimal-arc rotations keep the thumb from twisting.
function reachThumb(bind: Skeleton, pose: Skeleton, target: Vector3) {
  const points = [
    bind[THUMB[0]!].position.clone(),
    bind[THUMB[1]!].position.clone(),
    bind[THUMB[2]!].position.clone(),
    bind[THUMB[3]!].position.clone(),
  ];
  const turns = [new Quaternion(), new Quaternion(), new Quaternion(), new Quaternion()];
  const tip = 3;

  for (let pass = 0; pass < 24; pass++) {
    if (points[tip]!.distanceToSquared(target) < 1e-8) break;
    for (let i = tip - 1; i >= 0; i--) {
      const pi = points[i]!;
      _from.subVectors(points[tip]!, pi).normalize();
      _to.subVectors(target, pi).normalize();
      _turn.setFromUnitVectors(_from, _to);
      // Damped so the bend is shared along the thumb instead of folding at the last joint.
      _turn.slerp(IDENTITY, 0.5);
      for (let j = i; j <= tip; j++) {
        if (j > i) points[j]!.sub(pi).applyQuaternion(_turn).add(pi);
        turns[j]!.premultiply(_turn);
      }
    }
  }

  for (let i = 0; i <= tip; i++) {
    const id = THUMB[i]!;
    pose[id].position.copy(points[i]!);
    pose[id].quaternion.multiplyQuaternions(turns[Math.min(i, tip - 1)]!, bind[id].quaternion);
  }
}

const DIRECTIONS: Record<Direction, readonly [number, number, number]> = {
  up: [0, 1, 0],
  down: [0, -1, 0],
  front: [0, 0, 1],
  self: [0, 0, -1],
  in: [1, 0, 0],
  out: [-1, 0, 0],
};

export function aim(value: Aim): Vector3 {
  let x = 0,
    y = 0,
    z = 0;
  if (typeof value === "string") {
    const d = DIRECTIONS[value];
    return new Vector3(d[0], d[1], d[2]);
  }
  for (let i = 0; i < value.length; i++) {
    const d = DIRECTIONS[value[i]!];
    x += d[0];
    y += d[1];
    z += d[2];
  }
  return new Vector3(x, y, z).normalize();
}

const aimKey = (value: Aim) => (typeof value === "string" ? value : value.join(","));

export function orient(palm: Aim, fingers: Aim): Quaternion {
  return orientRef(palm, fingers).clone();
}

/** Internal read-only cached orientation quaternion (do not mutate). */
export function orientRef(palm: Aim, fingers: Aim): Quaternion {
  const key = `${aimKey(palm)}|${aimKey(fingers)}`;
  const hit = orientCache.get(key);
  if (hit) return hit;
  const f = aim(fingers);
  const p = aim(palm);
  // Opposite cues can cancel. Keep the leading direction and build an orthonormal frame.
  if (Array.isArray(fingers) && !f.lengthSq()) f.fromArray(DIRECTIONS[fingers[0] ?? "up"]);
  if (Array.isArray(palm) && !p.lengthSq()) p.fromArray(DIRECTIONS[palm[0] ?? "front"]);
  p.addScaledVector(f, -p.dot(f));
  if (p.lengthSq() < 1e-10) {
    p.fromArray(Math.abs(f.z) < 0.9 ? DIRECTIONS.front : DIRECTIONS.up);
    p.addScaledVector(f, -p.dot(f));
  }
  p.normalize();
  _cross.crossVectors(f, p);
  _worldM.makeBasis(_cross, f, p).multiply(_modelM);
  const q = new Quaternion().setFromRotationMatrix(_worldM);
  orientCache.set(key, q);
  return q;
}
