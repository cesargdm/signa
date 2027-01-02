// ASL manual alphabet, numbers 0-20, 30-90, 100, 1000 (ASL University / Lifeprint, lifeprint.com/asl101/pages-signs/n/numbers.htm),
// and word signs from ASL-LEX 2.0 (Sehyr, Caselli, Cohen-Goldberg & Emmorey, 2021, CC BY 4.0). Not yet reviewed by Deaf signers.
import type { Sign, SignLanguage } from "../core/types";
import { aslLexAliasTable, aslLexTable } from "./asl-words";
import { drawn, moving, on, still, trace, word } from "./build";
import { handshapes } from "./handshapes";
import { aslWords } from "./words/asl";
import { lsm } from "./lsm";
import { lazyWords } from "./phonology";
import { bend, shape, shapes, straight, thumb } from "./shapes";
import { aslSynonymTable } from "./synonyms-asl";

const letter = (l: string) => lsm.letters[l]!;
const over = bend(70, 90, 55);
const gShape = shape(thumb.beside, { index: straight() });
const h = shape(thumb.overRing, { index: straight(), middle: straight(1) });
const i = still("I", shapes.i);

export const asl: SignLanguage = {
  id: "asl",
  name: "American Sign Language",
  locale: "en-US",
  letters: {
    a: still("A", shape(thumb.beside)),
    b: letter("b"),
    c: letter("c"),
    d: letter("d"),
    e: letter("e"),
    f: still(
      "F",
      shape(
        { at: "index-finger-tip", offset: [0, 0, 0.8] },
        {
          index: bend(45, 75, 30),
          middle: straight(2),
          ring: straight(-8),
          pinky: straight(-18),
        },
      ),
    ),
    g: still("G", gShape, "self", "in"),
    h: still("H", h, "self", "in"),
    i,
    j: drawn(trace({ ...i, gloss: "J" }, [0, -5, 0], [1.5, -7, 0], [3.5, -6, 0], [4, -3, 0]), "pinky-finger-tip"),
    k: still("K", shapes.k),
    l: letter("l"),
    m: still(
      "M",
      shape({ at: "pinky-finger-phalanx-proximal", offset: [0.5, 0, 1] }, { index: over, middle: over, ring: over }),
    ),
    n: still("N", shape({ at: "ring-finger-phalanx-proximal", offset: [0, 0, 1] }, { index: over, middle: over })),
    o: letter("o"),
    p: still("P", shapes.k, "down", ["front", "down"]),
    q: still(
      "Q",
      shape({ at: "index-finger-phalanx-proximal", offset: [3.5, 3, 1] }, { index: straight() }),
      "self",
      "down",
    ),
    r: letter("r"),
    s: letter("s"),
    t: letter("t"),
    u: letter("u"),
    v: letter("v"),
    w: letter("w"),
    x: still("X", shape(thumb.overFist, { index: bend(10, 80, 60) }), "in"),
    y: still("Y", shapes.y),
    z: letter("z"),
  },
  words: {
    ...aslWords,
    // ASL numbers 0-20, 30-90, 100, 1000 from ASL University (Lifeprint).
    "0": still("0", shapes.o, ["in", "front"]),
    "1": still("1", shapes.one, "self"),
    "2": still("2", shapes.v, "self"),
    "3": still("3", handshapes["3"], "self"),
    "4": still("4", handshapes["4"], "self"),
    "5": still("5", shapes.spread, "self"),
    "6": still("6", handshapes.w),
    "7": still("7", handshapes["7"]),
    "8": still("8", handshapes["8"]),
    "9": still("9", handshapes.f),
    "10": moving(
      still("10", handshapes.fist_thumb, "in"),
      { palm: ["in", "front"], ms: 160 },
      { palm: ["in", "self"], ms: 160 },
      { palm: "in", ms: 160 },
    ),
    "11": moving(
      still("11", handshapes.s, "self"),
      { shape: shapes.one, ms: 160 },
      { shape: handshapes.s, ms: 160 },
      { shape: shapes.one, ms: 160 },
    ),
    "12": moving(
      still("12", handshapes.s, "self"),
      { shape: shapes.v, ms: 160 },
      { shape: handshapes.s, ms: 160 },
      { shape: shapes.v, ms: 160 },
    ),
    "13": moving(
      still("13", handshapes["3"], "self"),
      { shape: handshapes.bent_3, ms: 160 },
      { shape: handshapes["3"], ms: 160 },
      { shape: handshapes.bent_3, ms: 160 },
    ),
    "14": moving(
      still("14", handshapes["4"], "self"),
      { shape: handshapes.flat_4, ms: 160 },
      { shape: handshapes["4"], ms: 160 },
      { shape: handshapes.flat_4, ms: 160 },
    ),
    "15": moving(
      still("15", shapes.spread, "self"),
      { shape: handshapes.flatspread_5, ms: 160 },
      { shape: shapes.spread, ms: 160 },
      { shape: handshapes.flatspread_5, ms: 160 },
    ),
    "16": moving(
      still("16", handshapes.w, "self"),
      { palm: "front", ms: 200 },
      { palm: "self", ms: 180 },
      { palm: "front", ms: 200 },
    ),
    "17": moving(
      still("17", handshapes["7"], "self"),
      { palm: "front", ms: 200 },
      { palm: "self", ms: 180 },
      { palm: "front", ms: 200 },
    ),
    "18": moving(
      still("18", handshapes["8"], "self"),
      { palm: "front", ms: 200 },
      { palm: "self", ms: 180 },
      { palm: "front", ms: 200 },
    ),
    "19": moving(
      still("19", handshapes.f, "self"),
      { palm: "front", ms: 200 },
      { palm: "self", ms: 180 },
      { palm: "front", ms: 200 },
    ),
    "20": moving(
      still("20", handshapes.l, "front"),
      { shape: handshapes.baby_o, ms: 160 },
      { shape: handshapes.l, ms: 160 },
      { shape: handshapes.baby_o, ms: 160 },
    ),
    "30": moving(still("30", handshapes["3"], "front"), { shape: shapes.o, ms: 240 }),
    "40": moving(still("40", handshapes["4"], "front"), { shape: shapes.o, ms: 240 }),
    "50": moving(still("50", shapes.spread, "front"), { shape: shapes.o, ms: 240 }),
    "60": moving(still("60", handshapes.w, "front"), { shape: shapes.o, ms: 240 }),
    "70": moving(still("70", handshapes["7"], "front"), { shape: shapes.o, ms: 240 }),
    "80": moving(still("80", handshapes["8"], "front"), { shape: shapes.o, ms: 240 }),
    "90": moving(still("90", handshapes.f, "front"), { shape: shapes.o, ms: 240 }),
    "100": moving(still("100", shapes.one, "self"), { shape: shapes.c, palm: "in", ms: 260 }),
    "1000": moving(
      word("1000", {
        ...on("chest", "middle-finger-tip", handshapes.flat_b, "down", "in", [0, 3, 15]),
        other: on("chest", "middle-finger-phalanx-proximal", shapes.flat, "up", ["in", "front"], [0, -5, 15]),
      }),
      { offset: [0, -3, 15], ms: 240 },
    ),
  },
};

const ASL_NUMBER_WORDS: [string, string][] = [
  ["zero", "0"],
  ["one", "1"],
  ["two", "2"],
  ["three", "3"],
  ["four", "4"],
  ["five", "5"],
  ["six", "6"],
  ["seven", "7"],
  ["eight", "8"],
  ["nine", "9"],
  ["ten", "10"],
  ["eleven", "11"],
  ["twelve", "12"],
  ["thirteen", "13"],
  ["fourteen", "14"],
  ["fifteen", "15"],
  ["sixteen", "16"],
  ["seventeen", "17"],
  ["eighteen", "18"],
  ["nineteen", "19"],
  ["twenty", "20"],
  ["thirty", "30"],
  ["forty", "40"],
  ["fifty", "50"],
  ["sixty", "60"],
  ["seventy", "70"],
  ["eighty", "80"],
  ["ninety", "90"],
  ["hundred", "100"],
  ["thousand", "1000"],
];
const numberOverrides: Record<string, Sign> = {};
for (const [w, digit] of ASL_NUMBER_WORDS) numberOverrides[w] = asl.words[digit]!;

asl.words = lazyWords(asl.words, [aslLexTable], [aslLexAliasTable, aslSynonymTable], numberOverrides);
