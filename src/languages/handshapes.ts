// Extended handshape inventory shared across cited LSM (Manos con voz, CDMX DLSM) and ASL (ASL-LEX 2.0) lexicons.
import type { HandShape } from "../core/types";
import { bend, claw, curved, fist, nails, shape, shapes, straight, thumb } from "./shapes";

const over = bend(25, 12, 5);
const closedOver = bend(70, 90, 55);
const flatBend = bend(80, 10, 5);
const halfCurved = bend(40, 45, 35);
const lightCup = bend(20, 25, 20);
const hookIdx = bend(15, 75, 55);
const midBent = bend(65, 20, 15);

/** All named handshapes referenced by ASL-LEX 2.0, Manos con voz, and CDMX DLSM transcriptions. */
export const handshapes = {
  // Core & manual-alphabet shapes
  "1": shapes.one,
  "3": shape(thumb.out, { index: straight(10), middle: straight(-8) }),
  "4": shape(thumb.across, { index: straight(10), middle: straight(1), ring: straight(-8), pinky: straight(-17) }),
  "5": shapes.spread,
  "7": shape(
    { at: "ring-finger-tip", offset: [0, 0, 0.8] },
    { index: straight(10), middle: straight(2), ring: bend(55, 55, 35), pinky: straight(-16) },
  ),
  "8": shape(
    { at: "middle-finger-tip", offset: [0, 0, 0.8] },
    { index: straight(10), middle: bend(55, 55, 35), ring: straight(-8), pinky: straight(-17) },
  ),
  a: shape(thumb.side, {}, nails),
  asl_a: shape(thumb.beside),
  b: shapes.flat,
  closed_b: shapes.flat,
  open_b: shape(thumb.out, {}, straight()),
  flat_b: shape(thumb.across, {}, flatBend),
  curved_b: shape(thumb.beside, {}, lightCup),
  c: shapes.c,
  d: shapes.d,
  e: shape({ at: "pinky-finger-phalanx-proximal", offset: [1.5, -1, 2.2] }, {}, nails),
  closed_e: shape({ at: "ring-finger-phalanx-proximal", offset: [0.5, -1, 2] }, {}, nails),
  open_e: shape({ at: "ring-finger-phalanx-proximal", offset: [0.5, -0.5, 2.5] }, {}, bend(35, 85, 60)),
  spread_e: shape(
    { at: "ring-finger-phalanx-proximal", offset: [0.5, -1, 2.2] },
    {
      index: bend(45, 95, 65, 10),
      middle: bend(45, 95, 65, 2),
      ring: bend(45, 95, 65, -8),
      pinky: bend(45, 95, 65, -16),
    },
  ),
  spread_open_e: shape(thumb.across, {
    index: bend(30, 80, 55, 10),
    middle: bend(30, 80, 55, 2),
    ring: bend(30, 80, 55, -8),
    pinky: bend(30, 80, 55, -16),
  }),
  f: shape(
    { at: "index-finger-tip", offset: [0, 0, 0.8] },
    { index: bend(45, 75, 30), middle: straight(2), ring: straight(-8), pinky: straight(-18) },
  ),
  lsm_f: shape(
    { at: "index-finger-phalanx-intermediate", offset: [0.8, 0, 1] },
    { index: bend(45, 75, 30) },
    straight(),
  ),
  open_f: shape(
    { at: "index-finger-tip", offset: [1, -2.5, 1.5] },
    { index: bend(30, 55, 35), middle: straight(2), ring: straight(-8), pinky: straight(-18) },
  ),
  g: shape(thumb.beside, { index: straight() }),
  lsm_g: shape(thumb.out, { index: straight() }),
  h: shape(thumb.overRing, { index: straight(), middle: straight(1) }),
  lsm_h: shape(thumb.out, { index: straight(), middle: straight(1) }),
  open_h: shape(thumb.out, { index: straight(), middle: straight(1) }),
  flat_h: shape(thumb.beside, { index: flatBend, middle: flatBend }),
  curved_h: shape(thumb.beside, { index: halfCurved, middle: halfCurved }),
  i: shapes.i,
  ily: shape(thumb.out, { index: straight(8), pinky: straight(-16) }),
  flat_ily: shape(thumb.out, { index: flatBend, pinky: flatBend }),
  horns: shape(thumb.overFist, { index: straight(8), pinky: straight(-16) }),
  flat_horns: shape(thumb.overFist, { index: flatBend, pinky: flatBend }),
  k: shapes.k,
  l: shapes.l,
  bent_l: shape(thumb.out, { index: hookIdx }),
  curved_l: shape(thumb.out, { index: curved }),
  m: shape({ at: "pinky-finger-phalanx-proximal", offset: [0.5, -0.5, 1] }, { index: over, middle: over, ring: over }),
  asl_m: shape(
    { at: "pinky-finger-phalanx-proximal", offset: [0.5, 0, 1] },
    { index: closedOver, middle: closedOver, ring: closedOver },
  ),
  flat_m: shape(thumb.across, { index: flatBend, middle: flatBend, ring: flatBend }),
  n: shape({ at: "ring-finger-phalanx-proximal", offset: [0, -0.5, 1] }, { index: over, middle: over }),
  asl_n: shape({ at: "ring-finger-phalanx-proximal", offset: [0, 0, 1] }, { index: closedOver, middle: closedOver }),
  flat_n: shape(thumb.across, { index: flatBend, middle: flatBend }),
  o: shapes.o,
  flat_o: shape({ at: "middle-finger-tip", offset: [0, 0, 0.8] }, {}, bend(72, 42, 20)),
  baby_o: shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, { index: bend(50, 55, 35) }),
  bud: shape({ at: "middle-finger-tip", offset: [0, 0, 0.8] }, {}, bend(55, 65, 39)),
  p: shapes.k,
  q: shape({ at: "index-finger-tip", offset: [0.5, -2.6, 1.8] }, { index: claw }),
  r: shapes.r,
  s: shapes.fist,
  t: shape(thumb.between, { index: bend(70, 95, 55, 5) }),
  u: shapes.u,
  v: shapes.v,
  bent_3: shape(thumb.out, { index: claw, middle: claw }),
  bent_v: shape(thumb.overRing, { index: claw, middle: claw }),
  curved_v: shape(thumb.overRing, { index: halfCurved, middle: halfCurved }),
  flat_v: shape(thumb.overRing, { index: flatBend, middle: flatBend }),
  w: shapes.w,
  x: shapes.claw,
  y: shapes.y,
  // Curved / bent / stacked / open variants from ASL-LEX 2.0 & CDMX DLSM
  bent_1: shape(thumb.overFist, { index: hookIdx }),
  curved_1: shape(thumb.overFist, { index: curved }),
  flat_1: shape(thumb.overFist, { index: flatBend }),
  curved_4: shape(thumb.across, { index: halfCurved, middle: halfCurved, ring: halfCurved, pinky: halfCurved }),
  flat_4: shape(thumb.across, { index: flatBend, middle: flatBend, ring: flatBend, pinky: flatBend }),
  curved_5: shape(thumb.out, {
    index: bend(15, 55, 45, 10),
    middle: bend(15, 55, 45, 2),
    ring: bend(15, 55, 45, -8),
    pinky: bend(15, 55, 45, -16),
  }),
  flatspread_5: shape(thumb.out, {
    index: bend(75, 10, 5, 10),
    middle: bend(75, 10, 5, 2),
    ring: bend(75, 10, 5, -8),
    pinky: bend(75, 10, 5, -16),
  }),
  stacked_5: shape(thumb.out, {
    index: straight(8),
    middle: bend(20, 15, 10, 0),
    ring: bend(40, 25, 15, -6),
    pinky: bend(60, 35, 20, -14),
  }),
  open_8: shape(thumb.out, { index: straight(10), middle: midBent, ring: straight(-8), pinky: straight(-17) }),
  goody_goody: shape(thumb.side, {
    index: bend(70, 95, 60),
    middle: bend(70, 95, 60),
    ring: bend(70, 95, 60),
    pinky: bend(70, 95, 60),
  }),
  lax: shape(thumb.out, {}, bend(25, 30, 20)),
  // LSM-specific convenience shapes
  claw5: shape(thumb.out, {
    index: bend(10, 70, 55, 10),
    middle: claw,
    ring: bend(10, 70, 55, -8),
    pinky: bend(10, 70, 55, -16),
  }),
  cupped: shape(thumb.beside, {}, lightCup),
  pinch: shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, { index: bend(50, 50, 35) }),
  pinch3: shape(
    { at: "middle-finger-tip", offset: [0, 0, 0.8] },
    { index: bend(50, 50, 35), middle: bend(58, 55, 35) },
  ),
  l_all: shape(thumb.out, {}, straight()),
  l_mid: shape(thumb.out, { index: straight(), middle: straight() }),
  bent_b: shape(thumb.beside, {}, bend(75, 10, 5)),
  hook: shape(thumb.overFist, { index: bend(10, 80, 30) }),
  gape: shape(thumb.out, { index: bend(10, 20, 10) }),
  lsm_6: shape(thumb.beside, {}, nails),
  lsm_8: shape(thumb.out, { index: straight(8), middle: straight(-8) }),
  wiggle_odd: shape(thumb.out, {
    index: bend(45, 30, 20, 10),
    middle: straight(2),
    ring: bend(45, 30, 20, -8),
    pinky: straight(-16),
  }),
  wiggle_even: shape(thumb.out, {
    index: straight(10),
    middle: bend(45, 30, 20, 2),
    ring: straight(-8),
    pinky: bend(45, 30, 20, -16),
  }),
  nine: shape(thumb.across, {}, bend(80, 45, 30)),
  fist_thumb: shape(thumb.side, {}, fist),
} satisfies Record<string, HandShape>;

export type ShapeId = keyof typeof handshapes;
