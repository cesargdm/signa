import { Vector3, type Object3D } from "three";
import { FOREARM, JOINT_NAMES, type Skeleton } from "../core/rig";
import { solveElbow } from "../core/body";
import { blend, ease, timeline, type HandState, type SignerState, type Step } from "../core/timeline";
import type { Token } from "../core/translate";
import { fitPose, flexFingers } from "./contacts";

const JOINT_RADII = JOINT_NAMES.map((name) =>
  name === "wrist" ? 0.028 : name.endsWith("metacarpal") ? 0.017 : name.endsWith("finger-tip") ? 0.01 : 0.012,
);

const _p = new Vector3();
const _along = new Vector3();
const _elbow = new Vector3();
const clearCache = new WeakMap<SignerState, SignerState>();

export function figureTimeline(bind: Skeleton, tokens: Token[]) {
  const steps = timeline(bind, tokens);
  let idx = 0;
  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]!;
    if (token.kind !== "sign") continue;
    const frames = token.sign.frames;
    for (let f = 0; f < frames.length; f++) {
      const step = steps[idx]!;
      const fitted = fitPose(step.state, frames[f]!);
      if (fitted !== step.state) steps[idx] = { ...step, state: fitted };
      idx++;
    }
  }
  return steps;
}

export function createFigure(scene: Object3D) {
  const male = scene.getObjectByName("Face")!;
  const female = scene.getObjectByName("FemaleFace")!;
  const shortHair = scene.getObjectByName("Hair")!;
  const longHair = scene.getObjectByName("LongHair")!;
  return {
    scene,
    setFace(face: string) {
      longHair.visible = female.visible = face === "female";
      shortHair.visible = male.visible = !female.visible;
    },
  };
}

/** Straight interpolation can take a fingertip through the cheek between two signs. */
export function sampleFigure(steps: Step[], time: number) {
  if (!steps.length) return;
  let previous: Step | undefined;
  let rem = time;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (rem < step.travel + step.hold) {
      // Static hold pose (or first frame at t <= 0): reuse cached clearBody result without re-blending.
      if (!previous || rem <= 0 || rem >= step.travel) {
        const ref = rem <= 0 && previous ? previous : step;
        let cleared = clearCache.get(ref.state);
        if (!cleared) {
          cleared = clearBody(ref.state);
          clearCache.set(ref.state, cleared);
        }
        return { state: cleared, label: step.label, word: step.word, wordEnd: step.wordEnd ?? step.word };
      }
      const frac = rem / step.travel;
      const blended = blend(previous.state, step.state, ease(frac));
      const lift = Math.sin(Math.PI * frac);
      const highFocus = Math.max(previous.state.focus.y, step.state.focus.y) > 0.19;
      for (const side of ["hand", "other"] as const) {
        const prevSide = previous.state[side];
        const nextSide = step.state[side];
        if (prevSide.joints !== nextSide.joints) {
          flexFingers(blended[side].joints, prevSide.joints, nextSide.joints, frac);
        }
        if (!highFocus) continue;
        const travel = prevSide.position.distanceTo(nextSide.position);
        const arc = previous.label !== step.label && side === "hand" ? 0.062 : Math.min(0.02, travel * 0.13);
        const curl =
          prevSide.joints === nextSide.joints
            ? 0
            : Math.max(
                prevSide.joints["thumb-tip"].position.distanceTo(nextSide.joints["thumb-tip"].position),
                prevSide.joints["index-finger-tip"].position.distanceTo(nextSide.joints["index-finger-tip"].position),
              );
        blended[side].position.z += Math.max(arc, Math.min(0.045, curl * 0.6)) * lift;
      }
      return { state: clearBody(blended), label: step.label, word: step.word, wordEnd: step.wordEnd ?? step.word };
    }
    rem -= step.travel + step.hold;
    previous = step;
  }
  const last = steps.at(-1)!;
  let cleared = clearCache.get(last.state);
  if (!cleared) {
    cleared = clearBody(last.state);
    clearCache.set(last.state, cleared);
  }
  return { state: cleared, label: last.label, word: last.word, wordEnd: last.wordEnd ?? last.word };
}

// Ellipsoids in signer space shared by both faces. Expand each by the joint radius.
function surface(x: number, y: number, z: number, radius: number, width: number, center: number, height: number, front: number, depth: number) {
  const rx = width + radius;
  const ry = height + radius;
  const d = 1 - (x * x) / (rx * rx) - ((y - center) * (y - center)) / (ry * ry);
  return d > 0 ? front - depth + (depth + radius) * Math.sqrt(d) - z : 0;
}

function clearance(x: number, y: number, z: number, radius: number) {
  // The nose extends furthest forward.
  if (z >= 0.125 + radius) return 0;
  let m = 0;
  let v = surface(x, y, z, radius, 0.089, 0.374, 0.054, 0.116, 0.101);
  if (v > m) m = v;
  v = surface(x, y, z, radius, 0.073, 0.34, 0.098, 0.112, 0.086);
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
  v = surface(x, y, z, radius, 0.173, -0.17, 0.22, 0.12, 0.086);
  if (v > m) m = v;
  return m;
}

function clearHand(hand: HandState) {
  const { joints, position, rotation } = hand;
  const wristLocal = joints.wrist.position;
  let push = 0;
  for (let i = 0; i < JOINT_NAMES.length; i++) {
    const joint = joints[JOINT_NAMES[i]!];
    _p.subVectors(joint.position, wristLocal).applyQuaternion(rotation).add(position);
    const c = clearance(_p.x, _p.y, _p.z, JOINT_RADII[i]!);
    if (c > push) push = c;
  }
  const wrist = position.clone();
  wrist.z += push;
  // Moving the wrist shifts the forearm less near the elbow.
  _along.copy(FOREARM).applyQuaternion(rotation);
  solveElbow(wrist, _along, _elbow);
  let extra = 0;
  for (let i = 0; i < 8; i++) {
    const t = i * 0.125;
    const x = wrist.x + (_elbow.x - wrist.x) * t;
    const y = wrist.y + (_elbow.y - wrist.y) * t;
    const z = wrist.z + (_elbow.z - wrist.z) * t;
    const c = clearance(x, y, z, 0.031 + 0.012 * t) / (1 - t);
    if (c > extra) extra = c;
  }
  wrist.z += extra;
  return { ...hand, position: wrist };
}

export function clearBody(state: SignerState) {
  return { ...state, hand: clearHand(state.hand), other: clearHand(state.other) };
}
