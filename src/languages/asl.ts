// ASL manual alphabet, numbers 0-10 (ASL University / Lifeprint, lifeprint.com/asl101/pages-signs/n/numbers.htm),
// and word signs from ASL-LEX 2.0 (Sehyr, Caselli, Cohen-Goldberg & Emmorey, 2021, CC BY 4.0). Not yet reviewed by Deaf signers.
import { normalize } from "../core/translate";
import type { SignLanguage } from "../core/types";
import { aslLexAliases, aslLexWords } from "./asl-words";
import { drawn, moving, still, trace } from "./build";
import { handshapes } from "./handshapes";
import { lsm } from "./lsm";
import { bend, shape, shapes, straight, thumb } from "./shapes";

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
      shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, {
        index: bend(45, 75, 30),
        middle: straight(2),
        ring: straight(-8),
        pinky: straight(-18),
      }),
    ),
    g: still("G", gShape, "self", "in"),
    h: still("H", h, "self", "in"),
    i,
    j: drawn(trace({ ...i, gloss: "J" }, [0, -5, 0], [1.5, -7, 0], [3.5, -6, 0], [4, -3, 0]), "pinky-finger-tip"),
    k: still("K", shapes.k),
    l: letter("l"),
    m: still("M", shape({ at: "pinky-finger-phalanx-proximal", offset: [0.5, 0, 1] }, { index: over, middle: over, ring: over })),
    n: still("N", shape({ at: "ring-finger-phalanx-proximal", offset: [0, 0, 1] }, { index: over, middle: over })),
    o: letter("o"),
    p: still("P", shapes.k, "down", ["front", "down"]),
    q: still("Q", shape({ at: "index-finger-phalanx-proximal", offset: [3.5, 3, 1] }, { index: straight() }), "self", "down"),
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
    // ASL numbers 0-10 from ASL University (Lifeprint).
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
    "10": moving(still("10", handshapes.a, "in"), { palm: ["in", "front"], ms: 160 }, { palm: ["in", "self"], ms: 160 }, { palm: "in", ms: 160 }),
  },
};

for (const sign of aslLexWords) asl.words[normalize(sign.gloss)] ??= sign;
for (const [alias, target] of Object.entries(aslLexAliases)) {
  if (asl.words[target]) asl.words[alias] ??= asl.words[target]!;
}

const ASL_NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
ASL_NUMBER_WORDS.forEach((word, index) => (asl.words[word] ??= asl.words[String(index)]!));
