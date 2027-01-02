import { MathUtils, Vector3 } from "three";
import { clearBody, moveBetween, type SolvedPose } from "./biomechanics";
import { fitPose } from "./contacts";
import { signBodyProfile, type BodyCue } from "./cues";
import type { Skeleton } from "./rig";
import { ease, timeline, type Step } from "./timeline";
import type { Token } from "./translate";

export type MotionStep = Omit<Step, "state"> & {
  state: SolvedPose;
  torsoTurn: number;
  torsoPitch?: number;
  torsoRoll?: number;
  headTurn: number;
  headPitch?: number;
  headRoll?: number;
  browLift?: number;
  gazeX?: number;
  gazeY?: number;
  startsSign: boolean;
  cue?: BodyCue;
};

const headCenter = new Vector3(0, 0.3, 0);
const _vIn = new Vector3();
const _vOut = new Vector3();

const AFFIRMATIVE = new Set(["si", "sí", "gracias", "hola", "por favor", "yes", "thank", "thanks", "hello", "please"]);
const NEGATIVE = new Set(["no", "nunca", "nada", "tampoco", "jamás", "jamas", "never", "nothing", "none", "not"]);
const WH_QUESTION = new Set([
  "que",
  "qué",
  "quien",
  "quién",
  "donde",
  "dónde",
  "cuando",
  "cuándo",
  "como",
  "cómo",
  "cual",
  "cuál",
  "cuanto",
  "cuánto",
  "por que",
  "por qué",
  "what",
  "who",
  "where",
  "when",
  "how",
  "which",
  "why",
]);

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
  let handHeight = 0;
  let handDepth = 0;
  let lateralBias = 0;
  let nearFace = false;
  let wordTokens = 0;
  let singleWordText: string | undefined;
  const hasQuestion = tokens.some((tok) => tok.kind === "sign" && WH_QUESTION.has(tok.text.toLowerCase()));
  for (const token of tokens) {
    if (token.kind !== "sign") continue;
    const frames = token.sign.frames;
    const profile = signBodyProfile(bind, token.sign);
    wordTokens += 1;
    singleWordText = wordTokens === 1 ? token.text.toLowerCase() : undefined;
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
      handHeight += Math.max(pose.hand.position.y, pose.other.position.y);
      handDepth += Math.max(pose.hand.position.z, pose.other.position.z);
      lateralBias += pose.hand.position.x + pose.other.position.x;
      motion.push({
        ...step,
        state: pose,
        torsoTurn: 0,
        torsoPitch: 0,
        torsoRoll: 0,
        headTurn: 0,
        headPitch: 0,
        headRoll: 0,
        browLift: 0,
        gazeX: 0,
        gazeY: 0,
        startsSign: i === 0,
        cue: profile.points[i]?.cue ?? profile.primaryCue,
      });
    }
    // Keep the shoulders steady through repeated strokes and fingerspelled words.
    if (steps[motion.length]?.word === motion.at(-1)?.word) continue;
    const count = Math.max(1, motion.length - start);
    const turn = MathUtils.clamp((reach / count) * 12, -3, 3);
    const avgHeight = handHeight / count;
    const avgDepth = handDepth / count;
    const avgLateral = lateralBias / count;
    // Natural upper-body engagement: lean subtly into conversational signs, lift upright on high signs.
    const torsoPitch = MathUtils.clamp((avgDepth - 0.18) * 15 - Math.max(0, avgHeight - 0.18) * 12, -3.2, 4.2);
    // Counterbalance lateral arm weight gently across the ribcage.
    const torsoRoll = MathUtils.clamp(avgLateral * 9.0, -3.0, 3.0);
    const isWh = Boolean(singleWordText && WH_QUESTION.has(singleWordText));
    const isAffirm = Boolean(singleWordText && AFFIRMATIVE.has(singleWordText));
    const isNeg = Boolean(singleWordText && NEGATIVE.has(singleWordText));
    const baseHeadPitch = nearFace ? 0 : MathUtils.clamp((0.14 - avgHeight) * 14, -3.5, 3.2);
    const baseHeadRoll = nearFace ? 0 : MathUtils.clamp(-torsoRoll * 0.85 + (isWh ? 3.2 : 0), -4.2, 4.2);
    const baseBrow = isWh ? -0.55 : isAffirm || hasQuestion ? 0.72 : avgHeight > 0.24 ? 0.35 : 0.1;
    const gazeX = MathUtils.clamp(-avgLateral * 1.6, -0.45, 0.45);
    const gazeY = MathUtils.clamp((avgHeight - 0.15) * 1.4, -0.3, 0.4);
    for (let i = start; i < motion.length; i++) {
      const m = motion[i]!;
      const phase = count > 1 ? (i - start) / (count - 1) : 0.5;
      const nodPulse = !nearFace && isAffirm ? Math.sin(phase * Math.PI) * 4.2 : 0;
      const shakePulse = !nearFace && isNeg ? Math.sin(phase * Math.PI * 2) * 4.5 : 0;
      m.torsoTurn = turn;
      m.torsoPitch = torsoPitch;
      m.torsoRoll = torsoRoll;
      m.headTurn = nearFace ? 0 : -0.6 * turn + shakePulse;
      m.headPitch = baseHeadPitch + nodPulse;
      m.headRoll = baseHeadRoll;
      m.browLift = baseBrow;
      m.gazeX = gazeX;
      m.gazeY = gazeY;
    }
    nearFace = false;
    start = motion.length;
    reach = 0;
    handHeight = 0;
    handDepth = 0;
    lateralBias = 0;
    wordTokens = 0;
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
  let torsoPitch = step.torsoPitch ?? 0;
  let torsoRoll = step.torsoRoll ?? 0;
  let headPitch = step.headPitch ?? 0;
  let headRoll = step.headRoll ?? 0;
  let browLift = step.browLift ?? 0;
  let gazeX = step.gazeX ?? 0;
  let gazeY = step.gazeY ?? 0;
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
    const prevTorsoPitch = previous.torsoPitch ?? 0;
    const prevTorsoRoll = previous.torsoRoll ?? 0;
    const prevHeadPitch = previous.headPitch ?? 0;
    const prevHeadRoll = previous.headRoll ?? 0;
    const prevBrowLift = previous.browLift ?? 0;
    const prevGazeX = previous.gazeX ?? 0;
    const prevGazeY = previous.gazeY ?? 0;
    torsoPitch = prevTorsoPitch + (torsoPitch - prevTorsoPitch) * progress;
    torsoRoll = prevTorsoRoll + (torsoRoll - prevTorsoRoll) * progress;
    headTurn = previous.headTurn + (headTurn - previous.headTurn) * progress;
    headPitch = prevHeadPitch + (headPitch - prevHeadPitch) * progress;
    headRoll = prevHeadRoll + (headRoll - prevHeadRoll) * progress;
    browLift = prevBrowLift + (browLift - prevBrowLift) * progress;
    gazeX = prevGazeX + (gazeX - prevGazeX) * progress;
    gazeY = prevGazeY + (gazeY - prevGazeY) * progress;
  }
  return {
    state,
    torsoTurn,
    torsoPitch,
    torsoRoll,
    headTurn,
    headPitch,
    headRoll,
    browLift,
    gazeX,
    gazeY,
    blink,
    label: step.label,
    word: step.word,
    wordEnd: step.wordEnd ?? step.word,
    cue: step.cue,
  };
}
