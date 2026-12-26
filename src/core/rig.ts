import { Matrix4, Quaternion, Vector3 } from "three";
import type { Aim, Direction, FingerName, HandShape, JointName } from "./types";

export type Joint = { position: Vector3; quaternion: Quaternion };
export type Skeleton = Record<JointName, Joint>;

// Bind-pose frame of the WebXR generic right hand.
const T = new Vector3(0, 0, -1); // thumb side
const F = new Vector3(0, -1, 0); // along the fingers
const P = new Vector3(-1, 0, 0); // out of the palm

export const FOREARM = F.clone().negate();

const FINGERS: FingerName[] = ["index", "middle", "ring", "pinky"];
const THUMB: JointName[] = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"];
const DEG = Math.PI / 180;

export function poseHand(bind: Skeleton, shape: HandShape): Skeleton {
  const pose = Object.fromEntries(
    Object.entries(bind).map(([name, j]) => [name, { position: j.position.clone(), quaternion: j.quaternion.clone() }]),
  ) as Skeleton;

  for (const name of FINGERS) {
    const { mcp, pip, dip, spread = 0 } = shape[name];
    const chain = (["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"] as const).map(
      (part) => `${name}-finger-${part}` as JointName,
    );
    const direction = bind[chain[4]!].position.clone().sub(bind[chain[1]!].position).normalize();
    const flexAxis = direction.clone().cross(P).normalize();
    // The bind pose is slightly splayed; remove that so spread 0 means fingers together.
    const splay = Math.atan2(direction.dot(T), direction.dot(F));
    const angles = [0, mcp, pip, dip, 0];
    const total = new Quaternion();

    for (let i = 1; i < chain.length; i++) {
      const id = chain[i]!;
      const parent = chain[i - 1]!;
      const segment = bind[id].position.clone().sub(bind[parent].position).applyQuaternion(total);
      pose[id].position.copy(pose[parent].position).add(segment);
      if (i === 1) total.multiply(new Quaternion().setFromAxisAngle(P, splay - spread * DEG));
      total.multiply(new Quaternion().setFromAxisAngle(flexAxis, angles[i]! * DEG));
      pose[id].quaternion.copy(total).multiply(bind[id].quaternion);
    }
  }

  reachThumb(bind, pose, thumbTarget(pose, shape));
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
  const points = THUMB.map((id) => bind[id].position.clone());
  const turns = THUMB.map(() => new Quaternion());
  const tip = points.length - 1;

  for (let pass = 0; pass < 24; pass++) {
    for (let i = tip - 1; i >= 0; i--) {
      const from = points[tip]!.clone().sub(points[i]!).normalize();
      const to = target.clone().sub(points[i]!).normalize();
      const turn = new Quaternion().setFromUnitVectors(from, to);
      // Damped so the bend is shared along the thumb instead of folding at the last joint.
      turn.slerp(new Quaternion(), 0.5);
      for (let j = i; j <= tip; j++) {
        if (j > i) points[j]!.sub(points[i]!).applyQuaternion(turn).add(points[i]!);
        turns[j]!.premultiply(turn);
      }
    }
  }

  THUMB.forEach((id, i) => {
    pose[id].position.copy(points[i]!);
    pose[id].quaternion.copy(turns[Math.min(i, tip - 1)]!).multiply(bind[id].quaternion);
  });
}

const DIRECTIONS: Record<Direction, [number, number, number]> = {
  up: [0, 1, 0],
  down: [0, -1, 0],
  front: [0, 0, 1],
  self: [0, 0, -1],
  in: [1, 0, 0],
  out: [-1, 0, 0],
};

export function aim(value: Aim): Vector3 {
  const sum = new Vector3();
  for (const d of [value].flat()) sum.add(new Vector3(...DIRECTIONS[d]));
  return sum.normalize();
}

/** Rotation that turns the bind-pose hand so its palm and fingers face the given aims. */
export function orient(palm: Aim, fingers: Aim): Quaternion {
  const f = aim(fingers);
  const p = aim(palm);
  p.addScaledVector(f, -p.dot(f)).normalize();
  const world = new Matrix4().makeBasis(f.clone().cross(p), f, p);
  const model = new Matrix4().makeBasis(T, F, P);
  return new Quaternion().setFromRotationMatrix(world.multiply(model.transpose()));
}
