import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import type { HandState, SignerState } from "./timeline";
import type { Skeleton } from "./rig";
import type { FingerName, JointName } from "./types";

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
  [
    "thumb",
    [-18, -40, -4],
    "index",
    [-9, -12, -13],
    { thumb: [-16, -25, 5], index: [11, -16, 9], middle: [-10, 1, -17] },
  ],
  ["thumb", [25, -51, -3], "index", [27, -113, -26], { thumb: [3, -2, -13], index: [-1, -1, -2], middle: [-3, 0, 2] }],
  ["thumb", [25, -51, -3], "index", [-38, -59, -14], { thumb: [1, -4, -19], index: [3, -2, 5], middle: [3, 2, 4] }],
  ["thumb", [15, -13, 39], "ring", [-16, -93, 27], { thumb: [-6, 0, 1] }],
  ["thumb", [15, -18, 39], "ring", [-7, -4, 27], { thumb: [-11, 2, -1] }],
  [
    "thumb",
    [23, -24, 27],
    "middle",
    [-13, -106, 7],
    { thumb: [16, -12, -5], index: [-5, 3, 3], middle: [-2, 0, 3], ring: [4, -3, -4], pinky: [8, 3, -1] },
  ],
  [
    "thumb",
    [23, -29, 27],
    "middle",
    [-9, -10, 7],
    { thumb: [11, -6, -17], index: [13, -2, 8], middle: [9, 2, 13], ring: [-7, 6, -1], pinky: [-3, 4, 3] },
  ],
  ["thumb", [-37, -36, -15], "index", [-34, -41, -14], { thumb: [0, -3, -11] }],
  ["thumb", [-20, -14, 37], "pinky", [7, 6, 44], { thumb: [0, -3, 0] }],
  ["thumb", [13, -16, 17], "index", [-37, -12, -14], { thumb: [-8, 0, -5] }],
  ["thumb", [-12, -51, -1], "index", [-6, -31, -14], { thumb: [0, -1, -13], index: [-2, -4, 9], middle: [3, 2, 0] }],
  [
    "thumb",
    [-49, -18, -5],
    "middle",
    [-41, -44, 7],
    { thumb: [0, 5, 4], index: [0, 5, -5], middle: [0, -1, -5], ring: [0, -6, -1], pinky: [0, -15, 6] },
  ],
];

function finger(name: FingerName): readonly JointName[] {
  return [
    `${name}-finger-phalanx-proximal`,
    `${name}-finger-phalanx-intermediate`,
    `${name}-finger-phalanx-distal`,
    `${name}-finger-tip`,
  ];
}

const chains: Record<Digit, readonly JointName[]> = {
  thumb: ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"],
  index: finger("index"),
  middle: finger("middle"),
  ring: finger("ring"),
  pinky: finger("pinky"),
};
const CHAIN_LIST = Object.values(chains);

const _euler = new Euler();
const _rotQ = new Quaternion();
const _turn = new Quaternion();
const _relative = new Quaternion();
const _invBase = new Quaternion();
const _tucked = new Vector3(-0.016, -0.041, -0.002);
const _delta = new Vector3();

const fitCache = new WeakMap<Skeleton, Skeleton>();

function rotate(pose: Skeleton, digit: Digit, angles: XYZ, weight = 1) {
  _euler.set(
    MathUtils.degToRad(angles[0]) * weight,
    MathUtils.degToRad(angles[1]) * weight,
    MathUtils.degToRad(angles[2]) * weight,
  );
  _rotQ.setFromEuler(_euler);
  const chain = chains[digit];
  const pivot = pose[chain[0]!].position;
  for (let i = 0; i < chain.length; i++) {
    const key = chain[i]!;
    const joint = pose[key];
    pose[key] = {
      position: joint.position.clone().sub(pivot).applyQuaternion(_rotQ).add(pivot),
      quaternion: joint.quaternion.clone().premultiply(_rotQ),
    };
  }
}

function fitContacts(joints: Skeleton) {
  const cached = fitCache.get(joints);
  if (cached) return cached;
  let match: Fit | undefined;
  for (let i = 0; i < fits.length; i++) {
    const [a, pa, b, pb] = fits[i]!;
    const ta = joints[chains[a][3]!].position;
    const dx1 = ta.x - pa[0] * 0.001;
    const dy1 = ta.y - pa[1] * 0.001;
    const dz1 = ta.z - pa[2] * 0.001;
    if (dx1 * dx1 + dy1 * dy1 + dz1 * dz1 >= 0.000064) continue;
    const tb = joints[chains[b][3]!].position;
    const dx2 = tb.x - pb[0] * 0.001;
    const dy2 = tb.y - pb[1] * 0.001;
    const dz2 = tb.z - pb[2] * 0.001;
    if (dx2 * dx2 + dy2 * dy2 + dz2 * dz2 < 0.000064) {
      match = fits[i]!;
      break;
    }
  }
  if (!match) {
    fitCache.set(joints, joints);
    return joints;
  }
  const pose = { ...joints };
  for (const [name, angles] of Object.entries(match[4])) rotate(pose, name as Digit, angles);
  fitCache.set(joints, pose);
  return pose;
}

// Fit keyframes before interpolation so passing through a similar pose never snaps a finger.
export function fitPose(state: SignerState, touch?: JointName, otherTouch?: JointName): SignerState {
  function fit(hand: HandState, touch?: JointName) {
    const joints = fitContacts(hand.joints);
    if (joints === hand.joints) return hand;
    const position = hand.position.clone();
    if (touch) {
      _delta.subVectors(hand.joints[touch].position, joints[touch].position);
      position.add(_delta.applyQuaternion(hand.rotation));
    }
    return { ...hand, position, joints };
  }
  return { ...state, hand: fit(state.hand, touch), other: fit(state.other, otherTouch) };
}

// Reconstruct phalanges from the blended rotations. Interpolating their endpoints
// directly shortens fingers as they curl and pulls them through the thumb.
export function flexFingers(pose: Skeleton, from: Skeleton, to: Skeleton, t: number) {
  const lift = Math.sin(Math.PI * t);
  const progress = t * t * (3 - 2 * t);
  for (let c = 0; c < CHAIN_LIST.length; c++) {
    const chain = CHAIN_LIST[c]!;
    for (let i = 1; i < chain.length; i++) {
      const base = chain[i - 1]!;
      const child = chain[i]!;

      _invBase.copy(to[base].quaternion).invert();
      _relative.multiplyQuaternions(_invBase, to[child].quaternion);
      pose[child].quaternion
        .copy(from[base].quaternion)
        .invert()
        .multiply(from[child].quaternion)
        .slerp(_relative, progress)
        .premultiply(pose[base].quaternion);
      _turn.copy(from[base].quaternion).invert().premultiply(pose[base].quaternion);
      pose[child].position
        .subVectors(from[child].position, from[base].position)
        .applyQuaternion(_turn)
        .add(pose[base].position);
    }
  }

  const start = from["thumb-tip"].position;
  const end = to["thumb-tip"].position;
  const sweep = lift * Math.min(1, start.distanceTo(end) / 0.012);
  if (!sweep) return;
  // A thumb tucked between fingers needs the index to open before it can swing out.
  if (Math.min(_tucked.distanceTo(start), _tucked.distanceTo(end)) < 0.005) {
    rotate(pose, "index", [6, -30, 13], sweep);
    rotate(pose, "thumb", [-10, -6, -5], sweep);
  } else {
    rotate(pose, "thumb", [16, -12, -18], sweep);
  }
}
