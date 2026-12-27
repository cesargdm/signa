import { describe, expect, test } from "bun:test";
import { expandEnglishContractions, lemmatizeEn, lemmatizeEs } from "../src/core/lemmatize";
import { translate } from "../src/core/translate";
import { languages } from "../src/languages";
import { unpackAliases, unpackSpecs } from "../src/languages/phonology";

const glosses = (text: string, lang: "lsm" | "asl") =>
  translate(text, languages[lang])
    .filter((t) => t.kind !== "pause")
    .map((t) => (t.kind === "sign" ? t.sign.gloss : `?${t.text}`));

describe("Spanish (LSM) morphological lemmatization", () => {
  const has = (w: string) => w in languages.lsm.words;

  test("resolves regular -ar, -er, -ir conjugations and spelling changes", () => {
    expect(lemmatizeEs("comiendo", has)).toBe("comer");
    expect(lemmatizeEs("trabajando", has)).toBe("trabajar");
    expect(lemmatizeEs("estudiaremos", has)).toBe("estudiar");
    expect(lemmatizeEs("busque", has)).toBe("buscar");
    expect(lemmatizeEs("empece", has)).toBe("empezar");
  });

  test("resolves irregular and stem-changing Spanish verbs", () => {
    expect(lemmatizeEs("estamos", has)).toBe("estar");
    expect(lemmatizeEs("estas", has)).toBe("estar");
    expect(lemmatizeEs("quiero", has)).toBe("querer");
    expect(lemmatizeEs("duermo", has)).toBe("dormir");
    expect(lemmatizeEs("tengo", has)).toBe("tener");
    expect(lemmatizeEs("hizo", has)).toBe("hacer");
    expect(lemmatizeEs("voy", has)).toBe("ir");
    expect(lemmatizeEs("puedo", (w) => w === "poder")).toBe("poder");
    expect(lemmatizeEs("dicho", has)).toBe("decir");
  });

  test("resolves enclitic pronouns on verbs without falsely splitting nouns", () => {
    expect(lemmatizeEs("ayudame", has)).toBe("ayudar");
    expect(lemmatizeEs("ayudarte", has)).toBe("ayudar");
    expect(lemmatizeEs("verlo", has)).toBe("ver");
    expect(lemmatizeEs("diciendome", has)).toBe("decir");
    expect(lemmatizeEs("asilo", (w) => w === "asi")).toBeUndefined();
  });

  test("resolves plurals, gender agreement, diminutives, superlatives and -mente adverbs", () => {
    expect(lemmatizeEs("casas", has)).toBe("casa");
    expect(lemmatizeEs("luces", has)).toBe("luz");
    expect(lemmatizeEs("rojas", has)).toBe("rojo");
    expect(lemmatizeEs("fria", has)).toBe("frio");
    expect(lemmatizeEs("perrito", has)).toBe("perro");
    expect(lemmatizeEs("grandisimo", has)).toBe("grande");
  });

  test("translates natural inflected Spanish sentences into whole signs", () => {
    expect(glosses("Estamos comiendo manzanas rojas y bebiendo agua fría", "lsm")).toEqual([
      "ESTAR",
      "COMER",
      "MANZANA",
      "ROJO",
      "Y",
      "TOMAR",
      "AGUA",
      "FRÍO",
    ]);
  });
});

describe("English (ASL) contractions, phrases and morphological lemmatization", () => {
  const has = (w: string) => w in languages.asl.words;

  test("expands contractions while preserving multi-word ASL-LEX phrases", () => {
    expect(expandEnglishContractions(["don't", "know"], has)).toEqual(["dont", "know"]);
    expect(expandEnglishContractions(["can't", "go"], has)).toEqual(["can", "not", "go"]);
    expect(expandEnglishContractions(["dog's", "food"], has)).toEqual(["dog", "food"]);
  });

  test("resolves irregulars and regular English inflections with doubling and silent-e", () => {
    expect(lemmatizeEn("went", has)).toBe("go");
    expect(lemmatizeEn("bought", has)).toBe("buy");
    expect(lemmatizeEn("children", has)).toBe("child");
    expect(lemmatizeEn("better", has)).toBe("good");
    expect(lemmatizeEn("mice", has)).toBe("mouse");
    expect(lemmatizeEn("running", has)).toBe("run");
    expect(lemmatizeEn("happier", has)).toBe("happy");
    expect(lemmatizeEn("walked", has)).toBe("walk");
    expect(lemmatizeEn("quickly", has)).toBe("quick");
    expect(languages.asl.words["quick"]?.gloss).toBe("FAST");
  });

  test("matches multi-word ASL-LEX 2.0 phrases greedily and avoids A.M./MORNING collision on I'm", () => {
    expect(glosses("I love you, thank you, I don't know", "asl")).toEqual([
      "I LOVE YOU",
      "THANK YOU",
      "I",
      "DONT KNOW",
    ]);
    const sentence = glosses("I'm happier today because my friends walked home quickly", "asl");
    expect(sentence).not.toContain("MORNING");
    expect(sentence).toContain("HAPPY");
    expect(sentence).toContain("FRIEND");
    expect(sentence).toContain("WALK");
    expect(sentence).toContain("FAST");
  });
});

describe("compositional numbers and packed lexicon codec", () => {
  test("decomposes numbers 0..999999 into cited number signs in LSM and ASL", () => {
    expect(glosses("15", "lsm")).toEqual(["QUINCE"]);
    expect(glosses("42", "lsm")).toEqual(["CUARENTA", "2"]);
    expect(glosses("125", "lsm")).toEqual(["CIEN", "VEINTE", "5"]);
    expect(glosses("2026", "lsm")).toEqual(["2", "MIL", "VEINTE", "6"]);
    expect(glosses("999999", "lsm")).toEqual(["NOVECIENTOS", "NOVENTA", "9", "MIL", "NOVECIENTOS", "NOVENTA", "9"]);

    expect(glosses("0", "asl")).toEqual(["0"]);
    expect(glosses("15", "asl")).toEqual(["15"]);
    expect(glosses("42", "asl")).toEqual(["40", "2"]);
    expect(glosses("125", "asl")).toEqual(["100", "20", "5"]);
    expect(glosses("325", "asl")).toEqual(["3", "100", "20", "5"]);
    expect(glosses("2026", "asl")).toEqual(["2", "1000", "20", "6"]);
  });

  test("unpackSpecs and unpackAliases decode packed rows accurately", () => {
    const specs = unpackSpecs(
      "TEST|p.1|5|chest|self|in|sym|tap|1|s|chin|front|up|b|1|space|front|up|one|down|1|o|mouth|a",
    );
    expect(specs).toHaveLength(1);
    expect(specs[0]).toEqual({
      g: "TEST",
      c: "p.1",
      s: "5",
      l: "chest",
      p: "self",
      f: "in",
      y: "sym",
      m: "tap",
      r: true,
      es: "s",
      el: "chin",
      ep: "front",
      ef: "up",
      os: "b",
      m2: {
        s: "1",
        l: "space",
        p: "front",
        f: "up",
        y: "one",
        m: "down",
        r: true,
        es: "o",
        el: "mouth",
        os: "a",
      },
    });
    expect(unpackAliases("fast:quick,rapid\nhappy:glad")).toEqual({
      quick: "fast",
      rapid: "fast",
      glad: "happy",
    });
  });
});
