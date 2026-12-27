import { expect, test } from "bun:test";
import { planPhrase } from "../src/core/phrase";
import { languages, type LanguageId } from "../src/languages";
import { PHRASES } from "../src/phrases";

test("no common phrase falls back to fingerspelling", () => {
  const spelled = Object.values(languages).flatMap((language) =>
    PHRASES[language.id as LanguageId].filter((phrase) =>
      planPhrase(phrase, language).tokens.some(
        (t) => t.kind === "unknown" || (t.kind === "sign" && t.text.length === 1 && !/\d/.test(t.text)),
      ),
    ),
  );
  expect(spelled).toEqual([]);
});
