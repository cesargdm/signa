import type { Sign, SignLanguage } from "./types";

export type Token =
  | { kind: "sign"; text: string; sign: Sign }
  | { kind: "pause" }
  | { kind: "unknown"; text: string };

/** Lowercase without accents; ñ is its own letter and survives. */
export function normalize(text: string): string {
  return text
    .toLocaleLowerCase("es-MX")
    .normalize("NFD")
    .replace(/n\u0303/g, "ñ")
    .replace(/\p{M}/gu, "");
}

/** Word signs when the language has one, fingerspelling otherwise. */
export function translate(text: string, language: SignLanguage): Token[] {
  const tokens: Token[] = [];
  for (const word of normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (tokens.length) tokens.push({ kind: "pause" });
    const whole = language.words[word];
    if (whole) {
      tokens.push({ kind: "sign", text: word, sign: whole });
      continue;
    }
    for (const char of word) {
      const sign = language.letters[char] ?? language.words[char];
      tokens.push(sign ? { kind: "sign", text: char, sign } : { kind: "unknown", text: char });
    }
  }
  return tokens;
}
