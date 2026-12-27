// ASL manual alphabet. Written from general knowledge, not checked against a cited source or by Deaf signers.
import { aslWords } from "./words/asl";
import type { SignLanguage } from "../core/types";
import { drawn, still, trace } from "./build";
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
  words: aslWords,
};
