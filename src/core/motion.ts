import { clearBody, moveBetween, type SolvedPose } from "./biomechanics";
import { fitPose } from "./contacts";
import { signBodyProfile, type BodyCue } from "./cues";
import type { Skeleton } from "./rig";
import { ease, timeline, type Step } from "./timeline";
import type { Token } from "./translate";

export type MotionStep = Omit<Step, "state"> & { state: SolvedPose; startsSign: boolean; cue?: BodyCue };

export function figureTimeline(bind: Skeleton, tokens: Token[]): MotionStep[] {
  const steps = timeline(bind, tokens);
  const motion: MotionStep[] = [];
  for (const token of tokens) {
    if (token.kind !== "sign") continue;
    const frames = token.sign.frames;
    const profile = signBodyProfile(bind, token.sign);
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i]!;
      const step = steps[motion.length]!;
      const fitted = fitPose(step.state, frame.at?.touch, frame.other?.at?.touch);
      motion.push({
        ...step,
        state: clearBody(fitted),
        startsSign: i === 0,
        cue: profile.points[i]?.cue ?? profile.primaryCue,
      });
    }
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
      if (next.travel >= 240 && time < 240) blink = ease(time < 90 ? time / 90 : (240 - time) / 150);
    }
  }
  const step = steps[index]!;
  const previous = steps[index - 1];
  let state = step.state;
  if (previous && time < step.travel) {
    state = time <= 0 ? previous.state : moveBetween(previous.state, state, time / step.travel, step.startsSign);
  }
  return { state, blink, label: step.label, word: step.word, wordEnd: step.wordEnd ?? step.word, cue: step.cue };
}
