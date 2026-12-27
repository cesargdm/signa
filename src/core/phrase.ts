import type { Sign, SignLanguage } from "./types";
import { normalize, translate, type Token } from "./translate";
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
export function planPhrase(text: string | Sign, language: SignLanguage, previous = "") {
  // A dictionary selection already identifies the sign, including homonyms like ONE and 1.
  if (typeof text !== "string") {
    return { words: [text.gloss], tokens: [{ kind: "sign", text: text.gloss, sign: text } satisfies Token] };
  }
  const words: string[] = [];
  const tokens: Token[] = [];
  const spelling = { ...language, words: {} };
  const asl = language.id === "asl";
  const boundary = asl
    ? /([.!?;:\n]+|\b(?:and|but|then)\b)/iu
    : /([.!?¿¡;:\n]+|\b(?:y|pero|luego)\b)/iu;
  const context = wordsIn(previous.normalize("NFC").split(boundary).at(-1) ?? "");
  for (const [i, part] of text.normalize("NFC").split(boundary).entries()) {
    const raw = wordsIn(part);
    if (!raw.length) continue;
    const prior = i ? [] : context;
    const intro = introduction(raw, asl);
    const gloss = intro ?? (asl ? englishClause(part, prior, language) : spanishClause(raw, language, prior));
    const planned = wordsIn(gloss.length ? gloss.join(" ") : part);
    for (const [j, word] of planned.entries()) {
      if (words.length) tokens.push({ kind: "pause" });
      // Lookup folds accents, but conditional si is never affirmative SÍ.
      const ambiguous = !asl && planned.length > 1 && (/^si$/i.test(word) || (j > 0 && /^(que|como)$/i.test(word)));
      const key = normalize(word);
      const inherited = !Object.hasOwn(language.words, key) && key in language.words;
      const spell = (intro && j >= 2) || ambiguous || inherited;
      words.push(word);
      // The raw ASL-LEX alias for thanks points to GRATEFUL. The phrase player has a specific THANKS movement.
      const lookup = asl && key === "thanks" && !spell ? "thankyou" : word;
      tokens.push(...translate(lookup, spell ? spelling : language));
    }
  }
  return { words, tokens };
}
