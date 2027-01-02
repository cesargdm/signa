import { Vector3 } from "three";
import { clearBody, moveBetween, type SolvedPose } from "./biomechanics";
import { fitPose } from "./contacts";
import { signBodyProfile, type BodyCue } from "./cues";
import type { Skeleton } from "./rig";
import { ease, timeline, type Step } from "./timeline";
import type { Token } from "./translate";

export type MotionStep = Omit<Step, "state"> & {
  state: SolvedPose;
  torsoTurn: number;
  headTurn: number;
  startsSign: boolean;
  cue?: BodyCue;
};

const headCenter = new Vector3(0, 0.3, 0);
const _vIn = new Vector3();
const _vOut = new Vector3();

function continuesSmoothly(a: MotionStep, b: MotionStep, c: MotionStep, side: "hand" | "other" = "hand"): boolean {
  if (b.startsSign || c.startsSign || b.hold > 0) return false;
  _vIn.subVectors(b.state[side].position, a.state[side].position);
  _vOut.subVectors(c.state[side].position, b.state[side].position);
  const lenIn = _vIn.length();
  const lenOut = _vOut.length();
  if (lenIn < 0.005 || lenOut < 0.005) return false;
  return _vIn.dot(_vOut) / (lenIn * lenOut) > -0.25;
}

export function figureTimeline(bind: Skeleton, tokens: Token[]): MotionStep[] {
  const steps = timeline(bind, tokens);
  const motion: MotionStep[] = [];
  let start = 0;
  let reach = 0;
  let nearFace = false;
  for (const token of tokens) {
    if (token.kind !== "sign") continue;
    const frames = token.sign.frames;
    const profile = signBodyProfile(bind, token.sign);
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i]!;
      const step = steps[motion.length]!;
      const fitted = fitPose(step.state, frame.at?.touch, frame.other?.at?.touch);
      const pose = clearBody(fitted);
      // Reserve the head radius plus finger reach for either hand throughout the word.
      nearFace ||=
        frame.at?.place === "neck" ||
        frame.other?.at?.place === "neck" ||
        pose.hand.position.distanceToSquared(headCenter) < 0.35 ** 2 ||
        pose.other.position.distanceToSquared(headCenter) < 0.35 ** 2;
      reach += pose.hand.elbow.z - pose.other.elbow.z;
      motion.push({
        ...step,
        state: pose,
        torsoTurn: 0,
        headTurn: 0,
        startsSign: i === 0,
        cue: profile.points[i]?.cue ?? profile.primaryCue,
      });
    }
    // Keep the shoulders steady through repeated strokes and fingerspelled words.
    if (steps[motion.length]?.word === motion.at(-1)?.word) continue;
    const turn = Math.max(-3, Math.min(3, (reach / (motion.length - start)) * 12));
    for (let i = start; i < motion.length; i++) {
      motion[i]!.torsoTurn = turn;
      motion[i]!.headTurn = nearFace ? 0 : -0.6 * turn;
    }
    nearFace = false;
    start = motion.length;
    reach = 0;
  }
  return motion;
}

export function sampleFigure(steps: MotionStep[], time: number) {
  if (!steps.length) return;
  let index = 0;
  let sinceBlink = 0;
  let blink = 0;
  while (index < steps.length - 1) {
    const step = steps[index]!;
    const duration = step.travel + step.hold;
    if (time < duration) break;
    time -= duration;
    sinceBlink += duration;
    index++;
    const next = steps[index]!;
    if (sinceBlink >= 3500 && next.startsSign && next.word !== (step.wordEnd ?? step.word)) {
      sinceBlink = 0;
      // Keep the lids closed for 50 ms so even 30 fps at 1.5× samples the closure.
      if (next.travel >= 240 && time < 240) blink = ease(Math.min(1, time / 75, (240 - time) / 115));
    }
  }
  const step = steps[index]!;
  const previous = steps[index - 1];
  let state = step.state;
  let { torsoTurn, headTurn } = step;
  if (previous && time < step.travel) {
    const t = time / step.travel;
    if (time <= 0) {
      state = previous.state;
    } else {
      const prev2 = index >= 2 ? steps[index - 2] : undefined;
      const next = steps[index + 1];
      const handEnter = Boolean(prev2 && continuesSmoothly(prev2, previous, step, "hand"));
      const handExit = Boolean(next && continuesSmoothly(previous, step, next, "hand"));
      const otherEnter = Boolean(prev2 && continuesSmoothly(prev2, previous, step, "other"));
      const otherExit = Boolean(next && continuesSmoothly(previous, step, next, "other"));
      const enterSmooth = handEnter || otherEnter;
      const exitSmooth = handExit || otherExit;
      state = moveBetween(
        previous.state,
        state,
        t,
        step.startsSign,
        enterSmooth || exitSmooth
          ? {
              hand:
                handEnter || handExit
                  ? {
                      prev: handEnter ? prev2?.state.hand.position : undefined,
                      next: handExit ? next?.state.hand.position : undefined,
                    }
                  : undefined,
              other:
                otherEnter || otherExit
                  ? {
                      prev: otherEnter ? prev2?.state.other.position : undefined,
                      next: otherExit ? next?.state.other.position : undefined,
                    }
                  : undefined,
              enterSmooth,
              exitSmooth,
            }
          : undefined,
      );
    }
    const progress = ease(t);
    torsoTurn = previous.torsoTurn + (torsoTurn - previous.torsoTurn) * progress;
    headTurn = previous.headTurn + (headTurn - previous.headTurn) * progress;
  }
  return {
    state,
    torsoTurn,
    headTurn,
    blink,
    label: step.label,
    word: step.word,
    wordEnd: step.wordEnd ?? step.word,
    cue: step.cue,
  };
}
