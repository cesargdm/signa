// LSM numbers 11-1,000,000 from "Manos con voz. Diccionario de Lengua de Señas Mexicana"
// (Libre Acceso / CONAPRED, 2011), pp. 173-179.
import type { HandPose, HandShape, Keyframe, Sign } from "../../core/types";
import { moving, on, word } from "../build";
import { handshapes } from "../handshapes";
import { bend, nails, shape, shapes, straight, thumb } from "../shapes";

const a = shape(thumb.side, {}, nails);
const g = shape(thumb.out, { index: straight() });
const four = handshapes["4"];
const eight = handshapes.lsm_8;
const nine = handshapes.nine;
const m = handshapes.m;

const pinch = shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, { index: bend(50, 50, 35) });
const gape = shape(thumb.out, { index: bend(10, 20, 10) });
const thirtyClosed = shape(
  { at: "middle-finger-tip", offset: [0, 0, 0.8] },
  { index: bend(25, 20, 15, 8), middle: bend(55, 55, 35) },
);
const thirtyOpen = shape(thumb.out, { index: bend(20, 15, 10, 8), middle: bend(10, 15, 10, -4) });
const sixtyOpen = shape(thumb.beside, {}, bend(62, 78, 52));
const eightyClosed = handshapes.pinch3;
const ninetyOpen = shape(thumb.out, {}, bend(55, 10, 5));

/** 11-15: start in digit pose with palm toward self, arc up and outward (-x). */
const teenArc = (gloss: string, pose: HandPose): Sign =>
  moving(word(gloss, pose), { offset: [-3, 5, 0], ms: 200 }, { offset: [-8, 2, 0], ms: 220 });

/** 16-19: palm down, fingers forward, crisp push forward (+z). */
const teenPush = (gloss: string, handShape: HandShape): Sign => ({
  ...moving(word(gloss, { shape: handShape, palm: "down", fingers: "front", offset: [0, 0, -4] }), {
    offset: [0, 0, 10],
    ms: 300,
  }),
  view: 25,
});

/** Repeated open/close finger movement (tens 20-90). */
const pulse = (gloss: string, start: HandPose, alt: HandShape, ms = 170): Sign =>
  moving(
    word(gloss, start),
    { shape: alt, ms },
    { shape: start.shape, ms },
    { shape: alt, ms },
    { shape: start.shape, ms },
  );

/** 100-900: hold leading digit 1..9, then slide outward (-x) morphing into C. */
const hundred = (gloss: string, digit: HandPose, midSteps: Partial<Keyframe>[] = []): Sign =>
  moving(word(gloss, { ...digit, hold: 180 }), ...midSteps, {
    shape: shapes.c,
    palm: "in",
    fingers: "up",
    offset: [-10, 0, 0],
    ms: 340,
  });

const verticalPalm = on("chest", "middle-finger-phalanx-proximal", shapes.flat, ["in", "front"], "up", [2, 0, 16]);

export const numbers: Sign[] = [
  // pp. 173-174: 11-15 arc up and outward from palm-self digit poses.
  teenArc("ONCE", { shape: a, palm: "self", fingers: "in" }),
  teenArc("DOCE", { shape: g, palm: "self", fingers: ["in", "up"] }),
  teenArc("TRECE", { shape: eight, palm: "self", fingers: ["in", "up"] }),
  teenArc("CATORCE", { shape: four, palm: "self", fingers: "in" }),
  teenArc("QUINCE", { shape: shapes.spread, palm: "self", fingers: ["up", "in"] }),

  // pp. 174-175: 16-19 palm down, fingers forward, moving straight forward.
  teenPush("DIECISÉIS", a),
  teenPush("DIECISIETE", g),
  teenPush("DIECIOCHO", eight),
  teenPush("DIECINUEVE", four),

  // pp. 175-176: tens 20-90.
  pulse("VEINTE", { shape: pinch, palm: ["in", "front"], fingers: ["up", "in"] }, gape),
  // p. 175 (variant 1): 20 pinch then 5 spread.
  moving(
    word("VEINTICINCO", { shape: pinch, palm: ["in", "front"], fingers: ["up", "in"] }),
    { shape: gape, ms: 160 },
    { shape: pinch, ms: 160 },
    { shape: shapes.spread, palm: "front", fingers: "up", ms: 260 },
  ),
  pulse("TREINTA", { shape: thirtyClosed, palm: ["in", "front"], fingers: ["up", "in"] }, thirtyOpen),
  pulse("CUARENTA", { shape: handshapes.f, palm: ["in", "front"], fingers: "up" }, handshapes.open_f),
  moving(
    word("CINCUENTA", { shape: shapes.spread, palm: "self", fingers: "up" }),
    { shape: handshapes.wiggle_odd, ms: 130 },
    { shape: handshapes.wiggle_even, ms: 130 },
    { shape: handshapes.wiggle_odd, ms: 130 },
    { shape: handshapes.wiggle_even, ms: 130 },
  ),
  pulse("SESENTA", { shape: shapes.fist, palm: "front", fingers: "up" }, sixtyOpen),
  pulse("SETENTA", { shape: g, palm: ["self", "in"], fingers: ["in", "up"] }, pinch),
  pulse("OCHENTA", { shape: eightyClosed, palm: ["in", "front"], fingers: ["front", "up"] }, eight),
  pulse("NOVENTA", { shape: handshapes.flat_o, palm: ["front", "in"], fingers: "up" }, ninetyOpen),

  // pp. 177-178: 100-900 start on the digit 1..9 and slide outward into C.
  hundred("CIEN", { shape: shapes.one, palm: "front", fingers: "up" }),
  hundred("DOSCIENTOS", { shape: shapes.v, palm: "front", fingers: "up" }),
  hundred("TRESCIENTOS", { shape: shapes.w, palm: "front", fingers: "up" }),
  hundred("CUATROCIENTOS", { shape: four, palm: "front", fingers: "up" }),
  hundred("QUINIENTOS", { shape: shapes.spread, palm: "front", fingers: "up" }),
  hundred("SEISCIENTOS", { shape: a, palm: "self", fingers: "in" }),
  hundred("SETECIENTOS", { shape: g, palm: "self", fingers: ["in", "in", "up"] }),
  hundred("OCHOCIENTOS", { shape: eight, palm: "self", fingers: "in" }),
  hundred("NOVECIENTOS", { shape: shapes.flat, palm: "self", fingers: "up" }, [{ shape: nine, ms: 260 }]),

  // p. 178: M fingertips touch the center of the vertical non-dominant open palm.
  moving(
    word("MIL", {
      ...on("chest", "middle-finger-tip", m, "down", "in", [-5, 0, 16]),
      other: verticalPalm,
    }),
    { offset: [0, 0, 16], ms: 260 },
  ),

  // p. 179: M fingertips touch the vertical non-dominant palm, then arc upward to its top.
  moving(
    word("MILLÓN", {
      ...on("chest", "middle-finger-tip", m, "down", "in", [0, -2, 16]),
      other: verticalPalm,
    }),
    { offset: [-4, 2, 16], ms: 200 },
    { offset: [0, 6, 16], ms: 220 },
  ),
];
