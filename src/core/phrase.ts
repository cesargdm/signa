import type { SignLanguage } from "./types";
import { translate } from "./translate";
import { englishClause } from "./english";
import { spanishClause } from "./spanish";

const wordsIn = (s: string) => s.match(/[\p{L}\p{N}]+/gu) ?? [];

// The player indexes words by pauses. Derive the strip and its tokens from
// one plan, including when one spoken word produces several signs.
export function planPhrase(text: string, language: SignLanguage, previous = "") {
  const input = text.normalize("NFC");
  const words: string[] = [];
  const boundary = language.id === "asl"
    ? /([.!?;:\n]+|\b(?:and|but|then)\b)/iu
    : /([.!?¿¡;:\n]+|\b(?:y|pero|luego)\b)/iu;
  const context = wordsIn(previous.normalize("NFC").split(boundary).at(-1) ?? "");
  for (const [i, part] of input.split(boundary).entries()) {
    const raw = wordsIn(part);
    if (!raw.length) continue;
    const gloss = language.id === "lsm" ? spanishClause(raw, language, i ? [] : context) : englishClause(part, i ? [] : context);
    words.push(...wordsIn(gloss.length ? gloss.join(" ") : part));
  }
  return { words, tokens: translate(words.join(" "), language) };
}
