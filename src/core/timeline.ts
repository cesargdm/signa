import { Quaternion, Vector3 } from "three";
import { PLACES, REST } from "./body";
import { FOREARM, JOINT_NAMES, orient, orientRef, poseHand, type Skeleton } from "./rig";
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
export type Step = { state: SignerState; travel: number; hold: number; label: string; word: number; wordEnd?: number };

const HAND_CENTER = "middle-finger-phalanx-proximal";
const _held = new Vector3();
const _fa = new Vector3();
const _fb = new Vector3();
const restCache = new WeakMap<Skeleton, HandState>();
const signCache = new WeakMap<Skeleton, WeakMap<Sign, SignerState[]>>();

function handState(bind: Skeleton, pose: HandPose, first: HandPose): HandState {
  const joints = poseHand(bind, pose.shape);
  const rotRef = orientRef(pose.palm, pose.fingers);
  const rotation = rotRef.clone();
  // In signing space the hand is centred once per sign, so later frames can swing around the wrist.
  if (pose.at) {
    _held.subVectors(joints[pose.at.touch].position, joints.wrist.position).applyQuaternion(rotRef);
  } else {
    _held
      .subVectors(bind[HAND_CENTER].position, bind.wrist.position)
      .applyQuaternion(orientRef(first.palm, first.fingers))
      .multiplyScalar(0.7);
  }
  const offset = pose.offset;
  const place = PLACES[pose.at?.place ?? "space"];
  const position = new Vector3(
    (offset ? offset[0] * 0.01 : 0) + place.x - _held.x,
    (offset ? offset[1] * 0.01 : 0) + place.y - _held.y,
    (offset ? offset[2] * 0.01 : 0) + place.z - _held.z,
  );
  return { joints, rotation, position };
}

function getRestState(bind: Skeleton): HandState {
  let hit = restCache.get(bind);
  if (!hit) {
    hit = handState(bind, REST, REST);
    restCache.set(bind, hit);
  }
  return hit;
}

export function signStates(bind: Skeleton, sign: Sign): SignerState[] {
  let bySign = signCache.get(bind);
  if (!bySign) {
    bySign = new WeakMap();
    signCache.set(bind, bySign);
  }
  let base = bySign.get(sign);
  if (!base) {
    const first = sign.frames[0];
    const focus = PLACES[first.at?.place ?? "space"];
    const firstOther = first.other ?? REST;
    const rest = getRestState(bind);
    base = sign.frames.map((frame, i) => ({
      hand: handState(bind, frame, first),
      other: frame.other ? handState(bind, frame.other, firstOther) : rest,
      focus,
      view: sign.view ?? 0,
      trail: i > 0 ? sign.trail : undefined,
    }));
    bySign.set(sign, base);
  }
  return base;
}

export function timeline(bind: Skeleton, tokens: Token[]): Step[] {
  const steps: Step[] = [];
  let previous = "";
  let shift = 0;
  let gap = 0;
  let word = 0;

  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]!;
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

    const states = signStates(bind, token.sign);
    const stepWord = token.word ?? word;
    const stepWordEnd = token.wordEnd ?? stepWord;
    for (let i = 0; i < states.length; i++) {
      const base = states[i]!;
      const state = shift
        ? {
            ...base,
            hand: {
              ...base.hand,
              position: new Vector3(base.hand.position.x - shift, base.hand.position.y, base.hand.position.z),
            },
          }
        : base;
      const frame = token.sign.frames[i]!;
      steps.push({
        state,
        travel: i === 0 ? 320 : (frame.ms ?? 220),
        hold: frame.hold ?? (i === states.length - 1 ? 550 : i === 0 ? 200 : 0),
        label: token.sign.gloss,
        word: stepWord,
        wordEnd: stepWordEnd,
      });
    }
  }
  return steps;
}

export const ease = (t: number) => t * t * (3 - 2 * t);

/** Pose at a point in time, in ms from the start. */
export function sample(
  steps: Step[],
  time: number,
): { state: SignerState; label: string; word: number; wordEnd: number } | undefined {
  let previous = steps[0];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (time < step.travel + step.hold) {
      const t = step.travel ? ease(Math.min(1, Math.max(0, time) / step.travel)) : 1;
      return {
        state: blend(previous!.state, step.state, t),
        label: step.label,
        word: step.word,
        wordEnd: step.wordEnd ?? step.word,
      };
    }
    time -= step.travel + step.hold;
    previous = step;
  }
  return (
    previous && {
      state: previous.state,
      label: previous.label,
      word: previous.word,
      wordEnd: previous.wordEnd ?? previous.word,
    }
  );
}

export const duration = (steps: Step[]) => {
  let sum = 0;
  for (let i = 0; i < steps.length; i++) sum += steps[i]!.travel + steps[i]!.hold;
  return sum;
};

// Tipping the hand over goes past the viewer, as a wrist does; a plain slerp may swing it behind the forearm.
const OVER = orient("down", "front");
const NEG_FOREARM = FOREARM.clone().negate();

function turn(a: Quaternion, b: Quaternion, t: number): Quaternion {
  if (a === b || a.equals(b)) return a.clone();
  _fa.copy(NEG_FOREARM).applyQuaternion(a);
  _fb.copy(NEG_FOREARM).applyQuaternion(b);
  if (_fa.dot(_fb) > -0.5) return a.clone().slerp(b, t);
  return t < 0.5 ? a.clone().slerp(OVER, t * 2) : OVER.clone().slerp(b, t * 2 - 1);
}

function blendHand(a: HandState, b: HandState, t: number): HandState {
  if (a === b) return { joints: a.joints, rotation: a.rotation.clone(), position: a.position.clone() };
  if (t <= 0) return { joints: a.joints, rotation: a.rotation.clone(), position: a.position.clone() };
  if (t >= 1) return { joints: b.joints, rotation: b.rotation.clone(), position: b.position.clone() };
  let joints: Skeleton;
  if (a.joints === b.joints) {
    joints = a.joints;
  } else {
    joints = {} as Skeleton;
    for (let i = 0; i < JOINT_NAMES.length; i++) {
      const name = JOINT_NAMES[i]!;
      const from = a.joints[name];
      const to = b.joints[name];
      joints[name] = {
        position: from.position.clone().lerp(to.position, t),
        quaternion: from.quaternion.clone().slerp(to.quaternion, t),
      };
    }
  }
  return { joints, rotation: turn(a.rotation, b.rotation, t), position: a.position.clone().lerp(b.position, t) };
}

export function blend(a: SignerState, b: SignerState, t: number): SignerState {
  if (a === b || t >= 1) {
    return {
      hand: { joints: b.hand.joints, rotation: b.hand.rotation.clone(), position: b.hand.position.clone() },
      other: { joints: b.other.joints, rotation: b.other.rotation.clone(), position: b.other.position.clone() },
      focus: b.focus.clone(),
      view: b.view,
      trail: b.trail,
    };
  }
  return {
    hand: blendHand(a.hand, b.hand, t),
    other: blendHand(a.other, b.other, t),
    focus: a.focus === b.focus ? a.focus : a.focus.clone().lerp(b.focus, t),
    view: a.view + (b.view - a.view) * t,
    trail: b.trail,
  };
}
