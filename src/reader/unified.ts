// Unified real-time sign-to-text/speech recognizer merging words (1-hand motion + 1/2-hand recorded sequences),
// alphabet letters (static + dynamic J/Z/Ñ/K), and disjoint numbers without losing recognition accuracy.
import { handInBodySpace, type BodyCue, type BodyLandmarks } from "../core/cues";
import type { Skeleton } from "../core/rig";
import type { LanguageId } from "../languages";
import { analyzeHand, type Point3 } from "./features";
import {
  analyzeAndRecognize,
  createMotionTracker,
  createSmoothSpeller,
  supportedSymbols,
  type RecognitionResult,
  type RecognizeMode,
} from "./recognize";
import { validHand } from "./sequence";
import { supportedWords, wordReader } from "./words";

export type ReaderScope = "all" | "words" | "letters" | "numbers";

export type CommitEvent = {
  text: string;
  kind: "word" | "letter" | "space";
};

export type UnifiedStep = {
  commit?: CommitEvent;
  displayLabel: string;
  confidence: number;
  progress: number;
  recognition: RecognitionResult;
  trail: Point3[];
  twoHanded: boolean;
  hasHand: boolean;
  /** Non-empty when a word sign just matched and the user can lower hands or continue. */
  wordDetected: string;
  /** Active canonical head/shoulder/chest/space cue when upper-body landmarks are tracked. */
  bodyCue?: BodyCue;
};

export function scopeSymbols(language: LanguageId, scope: ReaderScope): { symbols: string[]; words: string[] } {
  if (scope === "words") return { symbols: [], words: supportedWords(language) };
  if (scope === "letters") return { symbols: supportedSymbols(language, "letters"), words: [] };
  if (scope === "numbers") return { symbols: supportedSymbols(language, "numbers"), words: [] };
  return { symbols: supportedSymbols(language, "unified"), words: supportedWords(language) };
}

/**
 * Coordinates static/motion fingerspelling, disjoint numbers, and 1/2-hand word recognition
 * in a single real-time pipeline with zero cross-channel interference.
 */
export function createUnifiedReader(bind: Skeleton, language: LanguageId, scope: ReaderScope = "all") {
  let words = scope === "all" || scope === "words" ? wordReader(bind, language) : undefined;
  const speller = createSmoothSpeller(350, language);
  const motion = createMotionTracker(language);

  let usedTwoHands = false;
  let committedStaticInSegment = false;
  let suppressStaticUntil = 0;
  let lastHandTime = -Infinity;
  let lastWord = "";

  const staticMode: RecognizeMode | undefined =
    scope === "words" ? undefined : scope === "all" ? "unified" : scope;

  const clearSegment = () => {
    usedTwoHands = false;
    committedStaticInSegment = false;
    lastWord = "";
  };

  return {
    reset() {
      speller.reset();
      motion.reset();
      words = scope === "all" || scope === "words" ? wordReader(bind, language) : undefined;
      suppressStaticUntil = 0;
      lastHandTime = -Infinity;
      clearSegment();
    },
    flush(time = Infinity): CommitEvent | undefined {
      if (!words) return undefined;
      const word = words([], time);
      const accept = Boolean(word && (scope === "words" || usedTwoHands || !committedStaticInSegment));
      clearSegment();
      return accept ? { text: word, kind: "word" } : undefined;
    },
    step(
      points: Point3[],
      other: Point3[],
      reportedLeft: boolean,
      time: number,
      body?: BodyLandmarks,
    ): UnifiedStep {
      const hasPrimary = validHand(points);
      const hasOther = validHand(other);
      const twoHanded = hasPrimary && hasOther;
      const bodySpace =
        body && hasPrimary
          ? handInBodySpace(
              { x: (points[8]!.x + points[9]!.x) * 0.5, y: (points[8]!.y + points[9]!.y) * 0.5 },
              body,
            )
          : undefined;
      const bodyCue = bodySpace?.cue;

      if (hasPrimary && (time < lastHandTime || time - lastHandTime > 480)) {
        clearSegment();
      }
      if (twoHanded && scope === "all") {
        usedTwoHands = true;
        // Two-handed signs never produce single-hand fingerspelled letters.
        speller.reset();
        motion.reset();
      }

      const wordHit = words ? words(hasPrimary ? points : [], time, hasOther ? other : [], body) : "";

      // 1. Hand left the frame: keep segment flags intact until wordReader's 480ms flush window fires.
      if (!hasPrimary) {
        const emptyRec: RecognitionResult = {
          label: "",
          confidence: 0,
          candidates: [],
          analysis: undefined,
          usedLeft: reportedLeft,
        };
        if (scope !== "words") motion.push([], undefined, time);

        const flushElapsed = Number.isFinite(lastHandTime) && (time < lastHandTime || time - lastHandTime > 480);
        if (wordHit) {
          const accept = scope === "words" || usedTwoHands || !committedStaticInSegment;
          clearSegment();
          if (accept) {
            speller.reset();
            return {
              commit: { text: wordHit, kind: "word" },
              displayLabel: wordHit,
              confidence: 95,
              progress: 1,
              recognition: { ...emptyRec, label: wordHit, confidence: 95 },
              trail: [],
              twoHanded: false,
              hasHand: false,
              wordDetected: wordHit,
            };
          }
        } else if (flushElapsed) {
          clearSegment();
        }

        if (staticMode) {
          const sp = speller.step("", false, time);
          if (sp.commit === " ") {
            return {
              commit: { text: " ", kind: "space" },
              displayLabel: "",
              confidence: 0,
              progress: 0,
              recognition: emptyRec,
              trail: [],
              twoHanded: false,
              hasHand: false,
              wordDetected: "",
            };
          }
        }

        return {
          displayLabel: "",
          confidence: 0,
          progress: 0,
          recognition: emptyRec,
          trail: [],
          twoHanded: false,
          hasHand: false,
          wordDetected: "",
        };
      }

      lastHandTime = time;

      // 2. Real-time mid-gesture word match (motionReader): wins immediately over static letters.
      if (wordHit) {
        const analysis = analyzeHand(points);
        speller.reset();
        motion.reset();
        committedStaticInSegment = false;
        suppressStaticUntil = time + 650;
        lastWord = wordHit;
        return {
          commit: { text: wordHit, kind: "word" },
          displayLabel: wordHit,
          confidence: 95,
          progress: 1,
          recognition: {
            label: wordHit,
            confidence: 95,
            candidates: [{ label: wordHit, confidence: 95, distance: 0, poseDistance: 0, bioDistance: 0, motion: true }],
            analysis,
            usedLeft: reportedLeft,
            motion: wordHit,
          },
          trail: [],
          twoHanded,
          hasHand: true,
          wordDetected: wordHit,
          bodyCue,
        };
      }

      // 3. Pure words mode or active two-hand sign: analyze hand for debugger without firing 1-hand speller.
      if (!staticMode || usedTwoHands) {
        const analysis = analyzeHand(points);
        return {
          displayLabel: lastWord,
          confidence: lastWord ? 95 : 0,
          progress: 0,
          recognition: {
            label: lastWord,
            confidence: lastWord ? 95 : 0,
            candidates: [],
            analysis,
            usedLeft: reportedLeft,
          },
          trail: [],
          twoHanded,
          hasHand: true,
          wordDetected: lastWord,
          bodyCue,
        };
      }

      // 4. Unified / Letters / Numbers static + dynamic letter recognition.
      const rec = analyzeAndRecognize(points, reportedLeft, language, staticMode);
      const mot =
        staticMode === "letters" || staticMode === "unified"
          ? motion.push(points, rec.analysis, time)
          : { letter: "", trail: [], moving: false };

      if (mot.letter) {
        rec.motion = mot.letter;
        rec.label = mot.letter;
        rec.confidence = 95;
      }

      // In unified mode, hands anchored directly on the head/face are head-cued word signs, not fingerspelling.
      if (scope === "all" && bodySpace?.onHead) {
        speller.reset();
        motion.reset();
        return {
          displayLabel: lastWord,
          confidence: lastWord ? 95 : 0,
          progress: 0,
          recognition: rec,
          trail: [],
          twoHanded: false,
          hasHand: true,
          wordDetected: lastWord,
          bodyCue,
        };
      }

      if (time < suppressStaticUntil) {
        return {
          displayLabel: lastWord || rec.label,
          confidence: lastWord ? 95 : rec.confidence,
          progress: 0,
          recognition: rec,
          trail: mot.trail,
          twoHanded: false,
          hasHand: true,
          wordDetected: lastWord,
          bodyCue,
        };
      }

      const sp = speller.step(rec.label, true, time, mot.letter, mot.moving);
      let commit: CommitEvent | undefined;
      if (sp.commit) {
        committedStaticInSegment = true;
        lastWord = "";
        commit = { text: sp.commit, kind: sp.commit === " " ? "space" : "letter" };
      }

      return {
        commit,
        displayLabel: rec.label,
        confidence: rec.confidence,
        progress: sp.progress,
        recognition: rec,
        trail: mot.trail,
        twoHanded: false,
        hasHand: true,
        wordDetected: "",
        bodyCue,
      };
    },
  };
}

/**
 * Formats commits into a transcript and decides when to trigger auto-speech:
 * whole-word signs speak immediately; fingerspelled letters buffer and speak when a word ends.
 */
export function createTranscriptSpeech() {
  let pendingSpell = "";
  let afterWord = false;

  return {
    reset() {
      pendingSpell = "";
      afterWord = false;
    },
    apply(currentText: string, event: CommitEvent, autoSpeak: boolean): { nextText: string; speak?: string } {
      if (event.kind === "word") {
        const prefix = currentText && !/\s$/.test(currentText) ? " " : "";
        const nextText = `${currentText}${prefix}${event.text}`;
        const toSpeak = pendingSpell.trim() ? `${pendingSpell.trim()} ${event.text}` : event.text;
        pendingSpell = "";
        afterWord = true;
        return { nextText, speak: autoSpeak ? toSpeak.toLowerCase() : undefined };
      }
      if (event.kind === "space") {
        const nextText = currentText && !/\s$/.test(currentText) ? `${currentText} ` : currentText;
        const spoken = pendingSpell.trim();
        pendingSpell = "";
        afterWord = false;
        return { nextText, speak: autoSpeak && spoken ? spoken.toLowerCase() : undefined };
      }
      const prefix = afterWord && currentText && !/\s$/.test(currentText) ? " " : "";
      afterWord = false;
      pendingSpell += event.text;
      return { nextText: `${currentText}${prefix}${event.text}` };
    },
    flush(autoSpeak: boolean): string | undefined {
      const spoken = pendingSpell.trim();
      pendingSpell = "";
      afterWord = false;
      return autoSpeak && spoken ? spoken.toLowerCase() : undefined;
    },
  };
}
