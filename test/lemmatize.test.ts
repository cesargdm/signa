import { describe, expect, test } from "bun:test";
import { SkinnedMesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { expandEnglishContractions, lemmatizeEn, lemmatizeEs } from "../src/core/lemmatize";
import type { Skeleton } from "../src/core/rig";
import { sample, timeline } from "../src/core/timeline";
import { splitWords, translate } from "../src/core/translate";
import { languages } from "../src/languages";
import { unpackAliases, unpackSpecs } from "../src/languages/phonology";

async function loadBind(): Promise<Skeleton> {
  const data = await Bun.file("src/render/right.glb").arrayBuffer();
  const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
  return Object.fromEntries(
    mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
  ) as Skeleton;
}

const bind = await loadBind();

const glosses = (text: string, lang: "lsm" | "asl") =>
  translate(text, languages[lang])
    .filter((t) => t.kind !== "pause")
    .map((t) => (t.kind === "sign" ? t.sign.gloss : `?${t.text}`));

describe("Spanish (LSM) morphological lemmatization", () => {
  const has = (w: string) => w in languages.lsm.words;

  test("resolves regular -ar, -er, -ir conjugations and spelling changes", () => {
    expect(lemmatizeEs("comiendo", has)).toBe("comer");
    expect(lemmatizeEs("jugando", has)).toBe("jugar");
    expect(lemmatizeEs("estudiaremos", has)).toBe("estudiar");
    expect(lemmatizeEs("busque", has)).toBe("buscar");
    expect(lemmatizeEs("empece", has)).toBe("empezar");
  });

  test("resolves irregular and stem-changing Spanish verbs", () => {
    expect(lemmatizeEs("estamos", has)).toBe("estar");
    expect(lemmatizeEs("estas", has)).toBe("estar");
    expect(lemmatizeEs("quiero", has)).toBe("querer");
    expect(lemmatizeEs("pienso", has)).toBe("pensar");
    expect(lemmatizeEs("tengo", has)).toBe("tener");
    expect(lemmatizeEs("hizo", has)).toBe("hacer");
    expect(lemmatizeEs("voy", has)).toBe("ir");
    expect(lemmatizeEs("puedo", (w) => w === "poder")).toBe("poder");
    expect(lemmatizeEs("duermo", (w) => w === "dormir")).toBe("dormir");
    expect(lemmatizeEs("dicho", (w) => w === "decir")).toBe("decir");
  });

  test("resolves enclitic pronouns on verbs without falsely splitting nouns", () => {
    expect(lemmatizeEs("ayudame", has)).toBe("ayudar");
    expect(lemmatizeEs("ayudarte", has)).toBe("ayudar");
    expect(lemmatizeEs("verlo", has)).toBe("ver");
    expect(lemmatizeEs("comiendolo", has)).toBe("comer");
    expect(lemmatizeEs("diciendome", (w) => w === "decir")).toBe("decir");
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
    expect(glosses("Estamos comiendo manzanas rojas y tomando agua fría", "lsm")).toEqual([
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
    expect(lemmatizeEn("hated", has)).toBe("hate");
    expect(lemmatizeEn("cared", has)).toBe("care");
    expect(lemmatizeEn("hoping", has)).toBe("hope");
    expect(lemmatizeEn("hopping", has)).toBe("hop");
    expect(lemmatizeEn("opened", has)).toBe("open");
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

  test("ignores Object.prototype keys like constructor and toString without throwing", () => {
    for (const lang of [languages.asl, languages.lsm]) {
      const tokens = translate("constructor toString valueOf", lang);
      const signs = tokens.filter((t) => t.kind === "sign");
      expect(signs.map((t) => t.sign.gloss).join("")).toBe("CONSTRUCTORTOSTRINGVALUEOF");
    }
  });

  test("preserves source-word spans through phrase collapsing, contraction expansion and timeline()", () => {
    expect(splitWords("thank you friend", "asl")).toEqual(["thank", "you", "friend"]);
    const phraseTokens = translate("thank you friend", languages.asl);
    const phraseSigns = phraseTokens.filter((t) => t.kind === "sign");
    expect(phraseSigns.map((t) => [t.sign.gloss, t.word, t.wordEnd])).toEqual([
      ["THANK YOU", 0, 1],
      ["FRIEND", 2, 2],
    ]);
    const phraseSteps = timeline(bind, phraseTokens);
    const friendStep = phraseSteps.find((s) => s.label === "FRIEND");
    expect(friendStep?.word).toBe(2);
    expect(friendStep?.wordEnd).toBe(2);
    expect(sample(phraseSteps, 0)?.word).toBe(0);
    expect(sample(phraseSteps, 0)?.wordEnd).toBe(1);

    expect(splitWords("can't go", "asl")).toEqual(["can't", "go"]);
    const contrTokens = translate("can't go", languages.asl);
    const contrSigns = contrTokens.filter((t) => t.kind === "sign");
    expect(contrSigns.map((t) => [t.sign.gloss, t.word, t.wordEnd])).toEqual([
      ["CAN", 0, 0],
      ["NOT", 0, 0],
      ["GO", 1, 1],
    ]);
  });

  test("restricts WordNet synonym aliases to the cited sign's part of speech and sense", () => {
    expect(languages.asl.words["solvent"]).toBeUndefined();
    expect(languages.asl.words["sleeve"]).toBeUndefined();
    expect(languages.asl.words["fortify"]).toBeUndefined();
    expect(languages.asl.words["reply"]?.gloss).toBe("ANSWER");
    expect(languages.asl.words["photo"]?.gloss).toBe("PICTURE");
  });
});
