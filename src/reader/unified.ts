import { handInBodySpace, type BodyCue, type BodyLandmarks } from "../core/cues";
import type { Skeleton } from "../core/rig";
import type { LanguageId } from "../languages";
import { analyzeHand, type Point3 } from "./features";
import {
  createMotionTracker,
  createSmoothSpeller,
  createTemporalRecognizer,
  supportedSymbols,
  type RecognitionResult,
  type RecognizeMode,
} from "./recognize";
import { validHand, type Observation } from "./sequence";
import { startsWord } from "./dictionary";
import { createWordReader, supportedWords, type WordMatch } from "./words";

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

/** A choice is never a transcript or speech commit until the signer resolves it. */
export function createUnifiedReader(
  bind: Skeleton,
  language: LanguageId,
  scope: ReaderScope = "all",
  onChoices?: (choices: string[]) => void,
) {
  let words = scope === "all" || scope === "words" ? createWordReader(bind, language) : undefined;
  const speller = createSmoothSpeller(350, language);
  const staticMode: RecognizeMode | undefined = scope === "words" ? undefined : scope === "all" ? "unified" : scope;
  const motion = createMotionTracker(language, staticMode === "numbers" ? "numbers" : "letters");
  const temporal = staticMode ? createTemporalRecognizer(language, staticMode) : undefined;

  let usedTwoHands = false;
  let committedStaticInSegment = false;
  let suppressStaticUntil = 0;
  let lastHandTime = -Infinity;
  let lastWord = "";
  let firstFrame: Observation | undefined;
  let deferred: CommitEvent | undefined;

  const clearSegment = () => {
    usedTwoHands = false;
    committedStaticInSegment = false;
    lastWord = "";
    firstFrame = undefined;
    deferred = undefined;
  };

  function finish(match: WordMatch): CommitEvent | undefined {
    const accept = scope === "words" || usedTwoHands || !committedStaticInSegment;
    let commit = deferred;
    if (accept && match.choices) {
      onChoices?.(match.choices);
      commit = undefined;
    } else if (accept && match.word) {
      commit = { text: match.word, kind: "word" };
    }
    if (accept && (match.choices || match.word)) speller.reset();
    clearSegment();
    return commit;
  }

  return {
    reset() {
      speller.reset();
      motion.reset();
      temporal?.reset();
      words = scope === "all" || scope === "words" ? createWordReader(bind, language) : undefined;
      suppressStaticUntil = 0;
      lastHandTime = -Infinity;
      clearSegment();
    },
    flush(time = Infinity): CommitEvent | undefined {
      return words ? finish(words([], time)) : undefined;
    },
    step(
      points: Point3[],
      other: Point3[],
      reportedLeft: boolean,
      time: number,
      body?: BodyLandmarks,
      worldPoints?: readonly Point3[],
    ): UnifiedStep {
      const hasPrimary = validHand(points);
      const hasOther = validHand(other);
      const twoHanded = hasPrimary && hasOther;
      const bodySpace =
        body && hasPrimary
          ? handInBodySpace({ x: (points[8]!.x + points[9]!.x) * 0.5, y: (points[8]!.y + points[9]!.y) * 0.5 }, body)
          : undefined;
      const bodyCue = bodySpace?.cue;

      const gap = Number.isFinite(lastHandTime) && (time < lastHandTime || time - lastHandTime > 480);
      const wordMatch = words
        ? words(hasPrimary ? points : [], time, hasOther ? other : [], body)
        : { word: "", source: "" as const };
      if (time < lastHandTime) clearSegment();
      const previous = gap ? finish(wordMatch) : undefined;
      if (hasPrimary && body && scope === "all") firstFrame ??= { time, hands: [points], body };
      if (twoHanded && scope === "all") {
        deferred = undefined;
        usedTwoHands = true;
        // Two-handed signs never produce single-hand fingerspelled letters.
        speller.reset();
        motion.reset();
        temporal?.reset();
      }

      const acceptWord = scope === "words" || usedTwoHands || !committedStaticInSegment;
      if (!gap && wordMatch.choices && acceptWord) {
        onChoices?.(wordMatch.choices);
        deferred = undefined;
        firstFrame = undefined;
        speller.reset();
        motion.reset();
        temporal?.reset();
        suppressStaticUntil = time + 650;
      }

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
        temporal?.step(undefined, reportedLeft, time);

        const space = staticMode && speller.step("", false, time).commit === " ";
        const commit = previous ?? (space ? { text: " ", kind: "space" as const } : undefined);
        const word = commit?.kind === "word" ? commit.text : "";
        return {
          commit,
          displayLabel: word,
          confidence: word ? 95 : 0,
          progress: word ? 1 : 0,
          recognition: word ? { ...emptyRec, label: word, confidence: 95 } : emptyRec,
          trail: [],
          twoHanded: false,
          hasHand: false,
          wordDetected: word,
        };
      }

      lastHandTime = time;

      // 2. Direct motion matches win immediately; pause-segmented recorded words obey the fingerspelling guard.
      const direct = !gap && (wordMatch.source === "motion" || acceptWord);
      const wordHit = previous?.kind === "word" ? previous.text : direct && wordMatch.word;
      if (wordHit) {
        const analysis = analyzeHand(points, worldPoints);
        speller.reset();
        motion.reset();
        temporal?.reset();
        usedTwoHands = twoHanded;
        committedStaticInSegment = false;
        suppressStaticUntil = time + 650;
        lastWord = wordHit;
        firstFrame = undefined;
        deferred = undefined;
        return {
          commit: { text: wordHit, kind: "word" },
          displayLabel: wordHit,
          confidence: 95,
          progress: 1,
          recognition: {
            label: wordHit,
            confidence: 95,
            candidates: [
              { label: wordHit, confidence: 95, distance: 0, poseDistance: 0, bioDistance: 0, motion: true },
            ],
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
      if (!staticMode || usedTwoHands || previous) {
        const analysis = analyzeHand(points, worldPoints);
        return {
          commit: previous,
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

      // 4. Unified / Letters / Numbers static (One-Euro + temporal pooling) + dynamic motion recognition.
      const rec = temporal!.step(points, reportedLeft, time, worldPoints);
      const mot = motion.push(temporal!.lastSmoothed() ?? points, rec.analysis, time);

      if (mot.letter) {
        rec.motion = mot.letter;
        rec.label = mot.letter;
        rec.confidence = 95;
      }

      // In unified mode, hands anchored directly on the head/face are head-cued word signs, not fingerspelling.
      if (scope === "all" && bodySpace?.onHead) {
        speller.reset();
        motion.reset();
        temporal?.reset();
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
        lastWord = "";
        commit = { text: sp.commit, kind: sp.commit === " " ? "space" : "letter" };
        // Buffer fingerspelling while a body-anchored word is still possible.
        if (firstFrame && !committedStaticInSegment && startsWord(bind, language, firstFrame)) {
          deferred = { kind: "letter", text: (deferred?.text ?? "") + commit.text };
          commit = undefined;
        } else committedStaticInSegment = true;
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
