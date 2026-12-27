import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import type { HandState, SignerState } from "../core/timeline";
import type { Skeleton } from "../core/rig";
import type { FingerName, JointName, Keyframe } from "../core/types";

type XYZ = [number, number, number];
type Digit = "thumb" | FingerName;
type Fit = [Digit, XYZ, FingerName, XYZ, Partial<Record<Digit, XYZ>>];

// Pose-space correctives fitted to the two hand meshes. Drivers are fingertip pairs
// in bind coordinates (mm), outputs are rotations about each knuckle (degrees).
const fits: Fit[] = [
  ["index", [27, -112, 1], "middle", [4, -114, -11], { index: [0, 0, 9], middle: [0, 0, -11] }],
  ["thumb", [-37, -29, 6], "middle", [-33, -31, 7], { thumb: [-2, -2, -13] }],
  ["thumb", [-47, -13, 5], "middle", [-41, -15, 7], { thumb: [0, -2, -12] }],
  ["thumb", [3, -8, 29], "ring", [-3, -23, 27], { thumb: [-3, -4, -13] }],
  ["thumb", [-10, -55, -23], "index", [-29, -39, -14], { thumb: [6, -2, 0] }],
  ["thumb", [-26, -30, 2], "index", [1, -5, -14], { thumb: [8, 3, -19], index: [8, 7, -9], middle: [2, 1, 6] }],
  ["thumb", [-18, -40, -4], "index", [-9, -12, -13], { thumb: [-16, -25, 5], index: [11, -16, 9], middle: [-10, 1, -17] }],
  ["thumb", [25, -51, -3], "index", [27, -113, -26], { thumb: [3, -2, -13], index: [-1, -1, -2], middle: [-3, 0, 2] }],
  ["thumb", [25, -51, -3], "index", [-38, -59, -14], { thumb: [1, -4, -19], index: [3, -2, 5], middle: [3, 2, 4] }],
  ["thumb", [15, -13, 39], "ring", [-16, -93, 27], { thumb: [-6, 0, 1] }],
  ["thumb", [15, -18, 39], "ring", [-7, -4, 27], { thumb: [-11, 2, -1] }],
  ["thumb", [23, -24, 27], "middle", [-13, -106, 7], { thumb: [16, -12, -5], index: [-5, 3, 3], middle: [-2, 0, 3], ring: [4, -3, -4], pinky: [8, 3, -1] }],
  ["thumb", [23, -29, 27], "middle", [-9, -10, 7], { thumb: [11, -6, -17], index: [13, -2, 8], middle: [9, 2, 13], ring: [-7, 6, -1], pinky: [-3, 4, 3] }],
  ["thumb", [-37, -36, -15], "index", [-34, -41, -14], { thumb: [0, -3, -11] }],
  ["thumb", [-20, -14, 37], "pinky", [7, 6, 44], { thumb: [0, -3, 0] }],
  ["thumb", [13, -16, 17], "index", [-37, -12, -14], { thumb: [-8, 0, -5] }],
  ["thumb", [-12, -51, -1], "index", [-6, -31, -14], { thumb: [0, -1, -13], index: [-2, -4, 9], middle: [3, 2, 0] }],
];

function finger(name: FingerName): JointName[] {
  return [
    `${name}-finger-phalanx-proximal`, `${name}-finger-phalanx-intermediate`,
    `${name}-finger-phalanx-distal`, `${name}-finger-tip`,
  ];
}

const chains: Record<Digit, JointName[]> = {
  thumb: ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"],
  index: finger("index"),
  middle: finger("middle"),
  ring: finger("ring"),
  pinky: finger("pinky"),
};

function rotate(pose: Skeleton, digit: Digit, angles: XYZ, weight = 1) {
  const q = new Quaternion().setFromEuler(new Euler(...angles.map(a => MathUtils.degToRad(a) * weight)));
  const chain = chains[digit];
  const pivot = pose[chain[0]!].position;
  for (const key of chain) {
    const joint = pose[key];
    pose[key] = {
      position: joint.position.clone().sub(pivot).applyQuaternion(q).add(pivot),
      quaternion: joint.quaternion.clone().premultiply(q),
    };
  }
}

function fitContacts(joints: Skeleton) {
  const point = new Vector3();
  function near(name: Digit, [x, y, z]: XYZ) {
    point.set(x, y, z).multiplyScalar(0.001);
    return point.distanceTo(joints[chains[name][3]!].position) < 0.008;
  }
  const fit = fits.find(([a, pa, b, pb]) => near(a, pa) && near(b, pb));
  if (!fit) return joints;
  const pose = { ...joints };
  for (const [name, angles] of Object.entries(fit[4])) rotate(pose, name as Digit, angles);
  return pose;
}

// Fit keyframes before interpolation so passing through a similar pose never snaps a finger.
export function fitPose(state: SignerState, frame: Keyframe): SignerState {
  function fit(hand: HandState, touch?: JointName) {
    const joints = fitContacts(hand.joints);
    if (joints === hand.joints) return hand;
    const position = hand.position.clone();
    if (touch) {
      const delta = hand.joints[touch].position.clone().sub(joints[touch].position);
      position.add(delta.applyQuaternion(hand.rotation));
    }
    return { ...hand, position, joints };
  }
  return { ...state, hand: fit(state.hand, frame.at?.touch), other: fit(state.other, frame.other?.at?.touch) };
}

// Reconstruct phalanges from the blended rotations. Interpolating their endpoints
// directly shortens fingers as they curl and pulls them through the thumb.
export function flexFingers(pose: Skeleton, from: Skeleton, to: Skeleton, t: number) {
  const lift = Math.sin(Math.PI * t);
  const progress = t * t * (3 - 2 * t);
  const turn = new Quaternion();
  const relative = new Quaternion();
  for (const chain of Object.values(chains)) {
    for (let i = 1; i < chain.length; i++) {
      const base = chain[i - 1]!;
      const child = chain[i]!;
      if (chain !== chains.thumb) {
        relative.copy(to[base].quaternion).invert().multiply(to[child].quaternion);
        pose[child].quaternion.copy(from[base].quaternion).invert().multiply(from[child].quaternion)
          .slerp(relative, progress).premultiply(pose[base].quaternion);
      }
      turn.copy(from[base].quaternion).invert().premultiply(pose[base].quaternion);
      pose[child].position.subVectors(from[child].position, from[base].position)
        .applyQuaternion(turn).add(pose[base].position);
    }
  }

  const start = from["thumb-tip"].position;
  const end = to["thumb-tip"].position;
  const sweep = lift * Math.min(1, start.distanceTo(end) / 0.012);
  if (!sweep) return;
  // A thumb tucked between fingers needs the index to open before it can swing out.
  const tucked = new Vector3(-0.016, -0.041, -0.002);
  if (Math.min(tucked.distanceTo(start), tucked.distanceTo(end)) < 0.005) {
    rotate(pose, "index", [6, -30, 13], sweep);
    rotate(pose, "thumb", [-10, -6, -5], sweep);
  } else {
    rotate(pose, "thumb", [16, -12, -18], sweep);
  }
}
