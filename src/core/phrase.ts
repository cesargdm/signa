import type { Sign, SignLanguage } from "./types";
import { normalize, splitWords, translate, type Token } from "./translate";
import { englishClause } from "./english";
import { spanishClause } from "./spanish";

const wordsIn = (s: string) => s.match(/[\p{L}\p{N}]+/gu) ?? [];

// A name can also be a dictionary word (Rosa, Will). Keep its original spelling.
function introduction(raw: string[], asl: boolean) {
  const first = raw.slice(0, 3).join(" ").toLowerCase();
  if (asl) return first === "my name is" ? ["my", "name", ...raw.slice(3)] : undefined;
  if (first === "mi nombre es" || first === "yo me llamo") return ["mi", "nombre", ...raw.slice(3)];
  if (first.startsWith("me llamo ")) return ["mi", "nombre", ...raw.slice(2)];
}

// The player indexes words by pauses. Build the strip and playback together.
export function planPhrase(text: string | Sign | Sign[], language: SignLanguage, previous = "") {
  const words: string[] = [];
  const tokens: Token[] = [];
  function append(labels: string[], signs: Token[]) {
    if (words.length) tokens.push({ kind: "pause" });
    const offset = words.length;
    words.push(...labels);
    for (const token of signs) {
      if (token.kind === "sign") {
        token.word = (token.word ?? 0) + offset;
        token.wordEnd = (token.wordEnd ?? 0) + offset;
      }
      tokens.push(token);
    }
  }
  if (typeof text !== "string") {
    for (const sign of Array.isArray(text) ? text : [text]) {
      append([sign.gloss], [{ kind: "sign", text: sign.gloss, sign }]);
    }
    return { words, tokens };
  }
  const spelling = { ...language, words: {} };
  const asl = language.id === "asl";
  const boundary = asl
    ? /([.!?;:\n]+|\b(?:and|but|then)\b)/iu
    : /([.!?¿¡;:\n]+|\b(?:y|pero|hasta[ \t]+luego|luego)\b)/iu;
  /**
   * The clause as one reading, when it holds a multi-word sign. Names may be fingerspelled inside it;
   * grammar words may not, since the gloss rules deal with those.
   */
  const lexicalized = (clause: string) => {
    const signs = translate(clause, language);
    const source = splitWords(clause, language.id);
    const grammar = signs.some(
      (t) =>
        t.kind === "sign" &&
        t.text.length === 1 &&
        /^(i|i['’]\w+|an?|the|of|would|every(one|body))$/i.test(source[t.word ?? 0] ?? ""),
    );
    return !grammar && signs.some((t) => t.kind === "sign" && t.wordEnd !== t.word) ? signs : undefined;
  };
  const context = wordsIn(previous.normalize("NFC").split(boundary).at(-1) ?? "");
  for (const [i, part] of text.normalize("NFC").split(boundary).entries()) {
    const raw = wordsIn(part);
    if (!raw.length) continue;
    const prior = i ? [] : context;
    const intro = introduction(raw, asl);
    // Keep lexicalized expressions and their source spans together across clause boundaries.
    if (asl && !intro && raw.length > 1 && !/^thank you$/i.test(part.trim())) {
      const direct = lexicalized(part);
      if (direct) {
        append(splitWords(part, language.id), direct);
        continue;
      }
    }
    const gloss = intro ?? (asl ? englishClause(part, prior, language) : spanishClause(raw, language, prior));
    const reading = asl && !intro && gloss.length > 1 ? lexicalized(gloss.join(" ")) : undefined;
    if (reading) {
      append(splitWords(gloss.join(" "), language.id), reading);
      continue;
    }
    const planned = !gloss.length ? raw : asl ? wordsIn(gloss.join(" ")) : gloss;
    for (const [j, word] of planned.entries()) {
      // Lookup folds accents, but conditional si is never affirmative SÍ.
      const ambiguous = !asl && planned.length > 1 && (/^si$/i.test(word) || (j > 0 && /^(que|como)$/i.test(word)));
      const key = normalize(word);
      const inherited = !Object.hasOwn(language.words, key) && key in language.words;
      const spell = (intro && j >= 2) || ambiguous || inherited;
      // The raw ASL-LEX alias for thanks points to GRATEFUL. The phrase player has a specific THANKS movement.
      const lookup = asl && key === "thanks" && !spell ? "thankyou" : word;
      append(word.split(" "), translate(lookup, spell ? spelling : language));
    }
  }
  return { words, tokens };
}
