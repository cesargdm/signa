import { Quaternion, Vector3 } from "three";
import { PLACES, REST } from "./body";
import { FOREARM, orient, poseHand, type Skeleton } from "./rig";
import type { Token } from "./translate";
import type { HandPose, JointName, Sign } from "./types";

/** `position` is the wrist. The non-dominant hand is in right-hand space until rendered. */
export type HandState = { joints: Skeleton; rotation: Quaternion; position: Vector3 };
export type SignerState = {
  hand: HandState;
  other: HandState;
  /** What a close-up looks at: steady through a sign, so its movement shows. */
  focus: Vector3;
  view: number;
  trail?: JointName;
};
export type Step = { state: SignerState; travel: number; hold: number; label: string; word: number };

const HAND_CENTER = "middle-finger-phalanx-proximal";

function handState(bind: Skeleton, pose: HandPose, first: HandPose): HandState {
  const joints = poseHand(bind, pose.shape);
  const rotation = orient(pose.palm, pose.fingers);
  // In signing space the hand is centred once per sign, so later frames can swing around the wrist.
  const held = pose.at
    ? joints[pose.at.touch].position.clone().sub(joints.wrist.position).applyQuaternion(rotation)
    : bind[HAND_CENTER].position
        .clone()
        .sub(bind.wrist.position)
        .applyQuaternion(orient(first.palm, first.fingers))
        .multiplyScalar(0.7);
  const [x, y, z] = pose.offset ?? [0, 0, 0];
  const position = new Vector3(x, y, z).divideScalar(100).add(PLACES[pose.at?.place ?? "space"]).sub(held);
  return { joints, rotation, position };
}

export function signStates(bind: Skeleton, sign: Sign): SignerState[] {
  const first = sign.frames[0];
  const focus = PLACES[first.at?.place ?? "space"];
  return sign.frames.map((frame, i) => ({
    hand: handState(bind, frame, first),
    other: handState(bind, frame.other ?? REST, first.other ?? REST),
    focus: focus.clone(),
    view: sign.view ?? 0,
    trail: i > 0 ? sign.trail : undefined,
  }));
}

export function timeline(bind: Skeleton, tokens: Token[]): Step[] {
  const steps: Step[] = [];
  let previous = "";
  let shift = 0;
  let gap = 0;
  let word = 0;

  for (const token of tokens) {
    if (token.kind === "pause") word++;
    if (token.kind !== "sign") {
      gap += 400;
      previous = "";
      continue;
    }
    // A repeated letter slides outward, otherwise it would not be visible.
    shift = token.sign.gloss === previous ? shift + 0.035 : 0;
    previous = token.sign.gloss;
    if (gap && steps.length) steps.at(-1)!.hold += gap;
    gap = 0;

    signStates(bind, token.sign).forEach((state, i, all) => {
      state.hand.position.x -= shift;
      const frame = token.sign.frames[i]!;
      steps.push({
        state,
        travel: i === 0 ? 320 : (frame.ms ?? 220),
        hold: i === all.length - 1 ? 550 : i === 0 ? 200 : 0,
        label: token.sign.gloss,
        word,
      });
    });
  }
  return steps;
}

const ease = (t: number) => t * t * (3 - 2 * t);

/** Pose at a point in time, in ms from the start. */
export function sample(steps: Step[], time: number): { state: SignerState; label: string; word: number } | undefined {
  let previous = steps[0];
  for (const step of steps) {
    if (time < step.travel + step.hold) {
      const t = step.travel ? ease(Math.min(1, time / step.travel)) : 1;
      return { state: blend(previous!.state, step.state, t), label: step.label, word: step.word };
    }
    time -= step.travel + step.hold;
    previous = step;
  }
  return previous && { state: previous.state, label: previous.label, word: previous.word };
}

export const duration = (steps: Step[]) => steps.reduce((sum, s) => sum + s.travel + s.hold, 0);

// Tipping the hand over goes past the viewer, as a wrist does; a plain slerp may swing it behind the forearm.
const OVER = orient("down", "front");
const fingers = (q: Quaternion) => FOREARM.clone().negate().applyQuaternion(q);

function turn(a: Quaternion, b: Quaternion, t: number): Quaternion {
  if (fingers(a).dot(fingers(b)) > -0.5) return a.clone().slerp(b, t);
  return t < 0.5 ? a.clone().slerp(OVER, t * 2) : OVER.clone().slerp(b, t * 2 - 1);
}

function blendHand(a: HandState, b: HandState, t: number): HandState {
  const joints = Object.fromEntries(
    Object.entries(b.joints).map(([name, to]) => {
      const from = a.joints[name as keyof Skeleton];
      return [
        name,
        {
          position: from.position.clone().lerp(to.position, t),
          quaternion: from.quaternion.clone().slerp(to.quaternion, t),
        },
      ];
    }),
  ) as Skeleton;
  return { joints, rotation: turn(a.rotation, b.rotation, t), position: a.position.clone().lerp(b.position, t) };
}

function blend(a: SignerState, b: SignerState, t: number): SignerState {
  return {
    hand: blendHand(a.hand, b.hand, t),
    other: blendHand(a.other, b.other, t),
    focus: a.focus.clone().lerp(b.focus, t),
    view: a.view + (b.view - a.view) * t,
    trail: b.trail,
  };
}
