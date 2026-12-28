import { describe, expect, test } from "bun:test";
import { ENGLISH, translator } from "../src/i18n";
import { languages, type LanguageId } from "../src/languages";
import { PHRASES } from "../src/phrases";
import { PICTOGRAMS, type PictogramSpec } from "../src/pictogram-shapes";
import {
  buildLexicalTree,
  resolvePath,
  searchLexicalTree,
  type DictionaryItem,
  type LexicalNode,
} from "../src/taxonomy";

function collectAll(node: LexicalNode): { nodes: LexicalNode[]; items: DictionaryItem[] } {
  const nodes: LexicalNode[] = [node];
  const items: DictionaryItem[] = [...node.items];
  for (const child of node.children) {
    const sub = collectAll(child);
    nodes.push(...sub.nodes);
    items.push(...sub.items);
  }
  return { nodes, items };
}

function assertValidPictogram(spec: PictogramSpec) {
  if (spec.kind === "icon") {
    expect(spec.id in PICTOGRAMS).toBe(true);
    expect(PICTOGRAMS[spec.id].length).toBeGreaterThan(0);
  } else if (spec.kind === "swatch") {
    expect(spec.hex).toMatch(/^#[0-9a-fA-F]{6}$/);
  } else {
    expect(spec.text.trim().length).toBeGreaterThan(0);
  }
}

describe("nested lexical pictogram taxonomy", () => {
  for (const lang of ["lsm", "asl"] as LanguageId[]) {
    test(`${lang} covers every word, letter and phrase once with valid SVG pictograms and translations`, () => {
      const root = buildLexicalTree(lang);
      const { nodes, items } = collectAll(root);

      expect(root.children.length).toBeGreaterThanOrEqual(14);
      for (const node of nodes) {
        assertValidPictogram(node.pictogram);
        expect(ENGLISH[node.title]).toBeTruthy();
        const directAndSub = node.items.length + node.children.reduce((sum, c) => sum + c.count, 0);
        expect(node.count).toBe(directAndSub);
      }

      const ids = new Set<string>();
      for (const item of items) {
        expect(ids.has(item.id)).toBe(false);
        ids.add(item.id);
        assertValidPictogram(item.pictogram);
      }

      const uniqueWords = new Set(Object.values(languages[lang].words));
      const uniqueLetters = new Set(Object.values(languages[lang].letters));
      expect(items.length).toBe(uniqueWords.size + uniqueLetters.size + PHRASES[lang].length);

      for (const sign of uniqueWords) expect(ids.has(`word:${sign.gloss}`)).toBe(true);
      for (const sign of uniqueLetters) expect(ids.has(`letter:${sign.gloss}`)).toBe(true);
      for (const phrase of PHRASES[lang]) expect(ids.has(`phrase:${phrase}`)).toBe(true);
    });
  }

  test("navigates nested paths and preserves calendar and numeric ordering", () => {
    const lsmTree = buildLexicalTree("lsm");
    const deep = resolvePath(lsmTree, ["people", "people.family", "people.family.close"]);
    expect(deep.map((n) => n.id)).toEqual(["root", "people", "people.family", "people.family.close"]);
    expect(deep[deep.length - 1]!.items.some((i) => i.title === "MAMÁ")).toBe(true);

    expect(resolvePath(lsmTree, ["food", "missing"]).map((n) => n.id)).toEqual(["root", "food"]);

    const days = resolvePath(lsmTree, ["time", "time.days"]).at(-1)!;
    expect(days.items.map((i) => i.title)).toEqual([
      "LUNES",
      "MARTES",
      "MIÉRCOLES",
      "JUEVES",
      "VIERNES",
      "SÁBADO",
      "DOMINGO",
    ]);

    const units = resolvePath(lsmTree, ["numbers", "numbers.units"]).at(-1)!;
    expect(units.items.map((i) => i.title)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  });

  test("search finds both nested groups and signs via glosses, synonyms, numbers and pictograms", () => {
    const lsmTree = buildLexicalTree("lsm");
    const lsmAnim = searchLexicalTree(lsmTree, "animales", translator("lsm"));
    expect(lsmAnim.groups.some((g) => g.node.id === "animals")).toBe(true);

    const lsmEleven = searchLexicalTree(lsmTree, "11", translator("lsm"));
    const once = lsmEleven.items.find((i) => i.title === "ONCE");
    expect(once?.pictogram).toEqual({ kind: "glyph", text: "11", numeric: true });

    const lsmRed = searchLexicalTree(lsmTree, "rojo", translator("lsm")).items.find((i) => i.title === "ROJO");
    expect(lsmRed?.pictogram).toEqual({ kind: "swatch", hex: "#dc2626" });

    const aslTree = buildLexicalTree("asl");
    const aslFruit = searchLexicalTree(aslTree, "fruit", translator("asl"));
    expect(aslFruit.groups.some((g) => g.node.id === "food.fruits")).toBe(true);
    const apple = searchLexicalTree(aslTree, "apple", translator("asl")).items.find((i) => i.title === "APPLE");
    expect(apple?.pictogram).toEqual({ kind: "icon", id: "apple" });

    const aslAuto = searchLexicalTree(aslTree, "auto", translator("asl"));
    expect(aslAuto.items.some((i) => i.title === "CAR")).toBe(true);
    const aslAni = searchLexicalTree(aslTree, "ani", translator("asl"));
    expect(aslAni.items[0]?.title).toBe("ANIMAL");
    expect(aslAni.groups[0]?.node.id).toBe("animals");

    const coconut = searchLexicalTree(aslTree, "coconut", translator("asl")).items.find((i) => i.title === "COCONUT");
    expect(coconut?.pictogram).toEqual({ kind: "icon", id: "coconut" });
  });

  test("multicolor SVG pictograms use semantic color tokens and valid stroke modes on lines", () => {
    const strokeModes = new Set([
      "s",
      "m",
      "red_s",
      "ora_s",
      "yel_s",
      "grn_s",
      "blu_s",
      "sky_s",
      "pur_s",
      "pnk_s",
      "brn_s",
      "w_s",
      "ink_s",
    ]);
    const multiColorCount = Object.values(PICTOGRAMS).filter((shapes) => {
      const modes = new Set(shapes.map((sh) => sh[sh.length - 1]));
      return modes.size >= 2;
    }).length;
    expect(multiColorCount).toBeGreaterThan(250);
    for (const [id, shapes] of Object.entries(PICTOGRAMS)) {
      for (const sh of shapes) {
        if (sh[0] === "l") expect(strokeModes.has(sh[5] ?? "s"), `${id} line mode`).toBe(true);
      }
    }
  });
});
