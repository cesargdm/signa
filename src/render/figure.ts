import { Vector3, type Object3D } from "three";
import { FOREARM, type Skeleton } from "../core/rig";
import { solveElbow } from "../core/body";
import { sample, timeline, type HandState, type SignerState, type Step } from "../core/timeline";
import type { Token } from "../core/translate";
import { fitPose, flexFingers } from "./contacts";

export function figureTimeline(bind: Skeleton, tokens: Token[]) {
  const frames = tokens.flatMap(token => token.kind === "sign" ? token.sign.frames : []);
  return timeline(bind, tokens).map((step, i) => ({ ...step, state: fitPose(step.state, frames[i]!) }));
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
  const current = sample(steps, time);
  if (!current) return;
  let previous: Step | undefined;
  for (const step of steps) {
    if (time < step.travel + step.hold) {
      if (previous && time > 0 && time < step.travel) {
        const lift = Math.sin(Math.PI * time / step.travel);
        for (const side of ["hand", "other"] as const) {
          flexFingers(current.state[side].joints, previous.state[side].joints, step.state[side].joints, time / step.travel);
          if (Math.max(previous.state.focus.y, step.state.focus.y) <= 0.19) continue;
          const travel = previous.state[side].position.distanceTo(step.state[side].position);
          const arc = previous.label !== step.label && side === "hand" ? 0.062 : Math.min(0.02, travel * 0.13);
          const before = previous.state[side].joints;
          const after = step.state[side].joints;
          const curl = Math.max(
            before["thumb-tip"].position.distanceTo(after["thumb-tip"].position),
            before["index-finger-tip"].position.distanceTo(after["index-finger-tip"].position),
          );
          current.state[side].position.z += Math.max(arc, Math.min(0.045, curl * 0.6)) * lift;
        }
      }
      break;
    }
    time -= step.travel + step.hold;
    previous = step;
  }
  return { ...current, state: clearBody(current.state) };
}

// Ellipsoids in signer space shared by both faces. Expand each by the joint radius.
function clearance({ x, y, z }: Vector3, radius: number) {
  function surface(width: number, center: number, height: number, front: number, depth: number) {
    const d = 1 - (x / (width + radius)) ** 2 - ((y - center) / (height + radius)) ** 2;
    return d > 0 ? front - depth + (depth + radius) * Math.sqrt(d) - z : 0;
  }
  return Math.max(
    0,
    surface(0.073, 0.34, 0.098, 0.108, 0.093),
    surface(0.066, 0.265, 0.052, 0.106, 0.08),
    surface(0.022, 0.274, 0.026, 0.117, 0.032),
    surface(0.043, 0.218, 0.018, 0.101, 0.045),
    surface(0.049, 0.18, 0.065, 0.054, 0.055),
    surface(0.189, -0.015, 0.168, 0.117, 0.105),
  );
}

function clearHand(hand: HandState) {
  const { joints, position, rotation } = hand;
  const p = new Vector3();
  let push = 0;
  for (const [name, joint] of Object.entries(joints)) {
    p.copy(joint.position).sub(joints.wrist.position).applyQuaternion(rotation).add(position);
    let radius = 0.012;
    if (name === "wrist") radius = 0.023;
    else if (name.endsWith("metacarpal")) radius = 0.017;
    else if (name.endsWith("finger-tip")) radius = 0.008;
    push = Math.max(push, clearance(p, radius));
  }
  const wrist = position.clone();
  wrist.z += push;
  // Moving the wrist shifts the forearm less near the elbow.
  const elbow = solveElbow(wrist, FOREARM.clone().applyQuaternion(rotation));
  let extra = 0;
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    p.lerpVectors(wrist, elbow, t);
    extra = Math.max(extra, clearance(p, 0.025 + 0.016 * t) / (1 - t));
  }
  wrist.z += extra;
  return { ...hand, position: wrist };
}

export function clearBody(state: SignerState) {
  return { ...state, hand: clearHand(state.hand), other: clearHand(state.other) };
}
