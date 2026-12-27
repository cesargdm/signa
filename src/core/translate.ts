import { expandEnglishWithSpans, lemmatize } from "./lemmatize";
import type { Sign, SignLanguage } from "./types";

export type Token =
  | { kind: "sign"; text: string; sign: Sign; word?: number; wordEnd?: number }
  | { kind: "pause" }
  | { kind: "unknown"; text: string };

/** Splits input text into display/source words matching translate()'s word indices. */
export function splitWords(text: string, languageId: string): string[] {
  const nfc = text.normalize("NFC");
  return languageId === "asl"
    ? (nfc.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? [])
    : (nfc.match(/[\p{L}\p{N}]+/gu) ?? []);
}

/** Lowercase without accents; ñ is its own letter and survives. */
export function normalize(text: string): string {
  return text
    .toLocaleLowerCase("es-MX")
    .normalize("NFD")
    .replace(/n\u0303/g, "ñ")
    .replace(/\p{M}/gu, "");
}

/** Decomposes an integer 0..999999 into cited number signs when all components exist in the language. */
function decomposeNumber(digits: string, words: Record<string, Sign>): Sign[] | undefined {
  const n = Number(digits);
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return undefined;
  const direct = words[String(n)];
  if (direct) return [direct];

  const under1000 = (v: number): Sign[] | undefined => {
    if (v === 0) return [];
    const hit = words[String(v)];
    if (hit) return [hit];
    const parts: Sign[] = [];
    if (v >= 100) {
      const h = Math.floor(v / 100) * 100;
      if (words[String(h)]) {
        parts.push(words[String(h)]!);
      } else {
        const lead = words[String(Math.floor(v / 100))];
        const hundred = words["100"];
        if (!lead || !hundred) return undefined;
        parts.push(lead, hundred);
      }
      v %= 100;
    }
    if (v > 0) {
      if (words[String(v)]) {
        parts.push(words[String(v)]!);
      } else {
        const tens = words[String(Math.floor(v / 10) * 10)];
        const ones = words[String(v % 10)];
        if (!tens || !ones) return undefined;
        parts.push(tens, ones);
      }
    }
    return parts;
  };

  const out: Sign[] = [];
  let rem = n;
  if (rem >= 1000) {
    const thousands = Math.floor(rem / 1000);
    const kSign = words["1000"];
    if (!kSign) return undefined;
    if (thousands > 1) {
      const lead = under1000(thousands);
      if (!lead) return undefined;
      out.push(...lead);
    }
    out.push(kSign);
    rem %= 1000;
  }
  if (rem > 0) {
    const tail = under1000(rem);
    if (!tail) return undefined;
    out.push(...tail);
  }
  return out.length ? out : undefined;
}

/** Multi-word phrases, whole-word signs, compositional numbers, morphological lemmas, and fingerspelling fallback. */
export function translate(text: string, language: SignLanguage): Token[] {
  const rawTokens = splitWords(text, language.id).map((t) => normalize(t).replace(/’/g, "'"));

  const has = (w: string) => w in language.words;
  const words =
    language.id === "asl"
      ? expandEnglishWithSpans(rawTokens, has)
      : rawTokens.map((t, i) => ({ text: t, word: i }));
  const tokens: Token[] = [];

  for (let i = 0; i < words.length; i++) {
    if (tokens.length) tokens.push({ kind: "pause" });

    // Greedy multi-word phrase match (3 words, then 2 words)
    let matchedPhrase = false;
    for (let len = 3; len >= 2; len--) {
      if (i + len > words.length) continue;
      const slice = words.slice(i, i + len);
      const phrase = slice.map((w) => w.text).join(" ");
      const sign = language.words[phrase];
      if (sign) {
        tokens.push({ kind: "sign", text: phrase, sign, word: slice[0]!.word, wordEnd: slice.at(-1)!.word });
        i += len - 1;
        matchedPhrase = true;
        break;
      }
    }
    if (matchedPhrase) continue;

    const entry = words[i]!;
    const word = entry.text;
    const span = { word: entry.word, wordEnd: entry.word };
    const whole = language.words[word];
    if (whole) {
      tokens.push({ kind: "sign", text: word, sign: whole, ...span });
      continue;
    }

    if (/^\d{1,6}$/.test(word)) {
      const numSigns = decomposeNumber(word, language.words);
      if (numSigns) {
        for (const sign of numSigns) tokens.push({ kind: "sign", text: word, sign, ...span });
        continue;
      }
    }

    const lemma = lemmatize(word, language.id, has);
    if (lemma && language.words[lemma]) {
      tokens.push({ kind: "sign", text: word, sign: language.words[lemma]!, ...span });
      continue;
    }

    for (const char of word) {
      const sign = language.letters[char] ?? language.words[char];
      tokens.push(sign ? { kind: "sign", text: char, sign, ...span } : { kind: "unknown", text: char });
    }
  }
  return tokens;
}
