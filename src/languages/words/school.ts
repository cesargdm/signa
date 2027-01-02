// school: word signs from "Manos con voz" (Libre Acceso / CONAPRED, 2011). Cite the page on each sign.
import type { Aim, HandPose, HandShape, Keyframe, Sign } from "../../core/types";
import { moving, on, still, word } from "../build";
import { bend, nails, shape, shapes, straight, thumb } from "../shapes";

type Offset = [number, number, number];

const a = shape(thumb.side, {}, nails);
const e = shape({ at: "pinky-finger-phalanx-proximal", offset: [1.5, -1, 2.2] }, {}, nails);
const f = shape(
  { at: "index-finger-phalanx-intermediate", offset: [0.8, 0, 1] },
  { index: bend(45, 75, 30) },
  straight(),
);
const over = bend(25, 12, 5);
const m = shape(
  { at: "pinky-finger-phalanx-proximal", offset: [0.5, -0.5, 1] },
  { index: over, middle: over, ring: over },
);
const n = shape({ at: "ring-finger-phalanx-proximal", offset: [0, -0.5, 1] }, { index: over, middle: over });
const s = shape(thumb.overFist);
const g = shape(thumb.out, { index: straight() });
const lMiddle = shape(thumb.out, { index: straight(), middle: straight() });
const lAll = shape(thumb.out, {}, straight());
const ily = shape(thumb.out, { index: straight(5), pinky: straight(-15) });
const pinch = shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, { index: bend(50, 50, 35) });

/** The pose shifted by each offset in turn, relative to where it starts. */
const path = (sign: Sign, ms: number, ...offsets: Offset[]): Sign => {
  const [x, y, z] = sign.frames[0].offset ?? [0, 0, 0];
  return moving(sign, ...offsets.map(([dx, dy, dz]): Partial<Keyframe> => ({ offset: [x + dx, y + dy, z + dz], ms })));
};
/** As `path`, with the non-dominant hand holding still. */
const tap = (sign: Sign, by: Offset, times = 2) =>
  path(sign, 180, ...Array.from({ length: times }, (): Offset[] => [by, [0, 0, 0]]).flat());

// Days: the letter drawing a circle, clockwise as the viewer sees it (p. 89).
const day = (gloss: string, handShape: HandShape, palm: Aim = "front") =>
  path(still(gloss, handShape, palm), 180, [4, -4, 0], [0, -8, 0], [-4, -4, 0], [0, 0, 0]);

// Months: the letter turning at the wrist from side to side (pp. 90-91).
const month = (gloss: string, handShape: HandShape, palm: Aim = "front", fingers: Aim = "up") => {
  const sign = still(gloss, handShape, palm, fingers);
  const left = { palm: (palm === "in" ? ["in", "front"] : [palm, "in"].flat()) as Aim, ms: 200 };
  const right = { palm: (palm === "in" ? ["in", "self"] : [palm, "out"].flat()) as Aim, ms: 200 };
  return moving(sign, left, right, left, right);
};

/** Letter circling beside the ear (p. 90). */
const earCircle = (
  gloss: string,
  handShape: HandShape,
  touch: "middle-finger-tip" | "thumb-tip",
  palm: Aim,
  fingers: Aim,
) =>
  path(
    word(gloss, on("temple", touch, handShape, palm, fingers, [-5, -1, 4])),
    180,
    [0, -3, 3],
    [0, -6, 0],
    [0, -3, -3],
    [0, 0, 0],
  );

// Colours and others on the other hand, which is held in front of the chest.
const palmUp = on("chest", "middle-finger-phalanx-proximal", shapes.flat, "up", ["in", "front"], [-2, -7, 15]);
const onBase = (gloss: string, base: HandPose, dominant: HandPose): Sign => ({
  gloss,
  frames: [{ ...dominant, other: base }],
});
const circle = (sign: Sign) =>
  path(sign, 160, [2, 0, 2], [0, 0, 4], [-2, 0, 2], [0, 0, 0], [2, 0, 2], [0, 0, 4], [-2, 0, 2], [0, 0, 0]);

const fistDown = on("chest", "middle-finger-phalanx-proximal", s, "down", ["in", "front"], [-2, -8, 14]);

export const school: Sign[] = [
  // p. 89: L, circle.
  day("LUNES", shapes.l),
  // p. 89: L with the middle finger also out, circle.
  day("MARTES", lMiddle),
  // p. 89: L with all fingers out, circle.
  day("MIÉRCOLES", lAll),
  // p. 89: J hand (little finger), circle.
  day("JUEVES", shapes.i),
  // p. 89: V, circle.
  day("VIERNES", shapes.v),
  // p. 89: S, circle.
  day("SÁBADO", s),
  // p. 89: D, circle.
  day("DOMINGO", shapes.d),

  // p. 90: E, wrist turns side to side.
  month("ENERO", e),
  // p. 90: F, wrist turns side to side.
  month("FEBRERO", f, "in"),
  // p. 90: M circles around the ear.
  earCircle("MARZO", m, "middle-finger-tip", "self", ["in", "up"]),
  // p. 90: A circles around the ear, thumb toward it.
  earCircle("ABRIL", a, "thumb-tip", "front", "up"),
  // p. 90: M, wrist turns side to side.
  month("MAYO", m, "front", ["up", "in"]),
  // p. 90: I, wrist turns side to side.
  month("JUNIO", shapes.i, "in"),
  // p. 91: I with thumb and index also out, wrist turns.
  month("JULIO", ily),
  // p. 91: A, wrist turns.
  month("AGOSTO", a),
  // p. 91: S, wrist turns.
  month("SEPTIEMBRE", s),
  // p. 91: O, wrist turns.
  month("OCTUBRE", shapes.o, ["in", "front"]),
  // p. 91: U, wrist turns.
  month("NOVIEMBRE", shapes.u),
  // p. 91: D, wrist turns.
  month("DICIEMBRE", shapes.d),

  // p. 93: A beside the mouth, drawn back to the ear.
  moving(word("AYER", on("mouth", "thumb-tip", a, "front", "up", [-4, 0, 1])), {
    at: { place: "temple", touch: "thumb-tip" },
    offset: [-7, -3, 3],
    ms: 450,
  }),
  // p. 95: A circles around the fist of the other hand.
  path(
    onBase(
      "AÑO",
      on("chest", "middle-finger-phalanx-proximal", a, "self", "in", [-1, -8, 15]),
      on("chest", "middle-finger-phalanx-proximal", a, "self", "in", [-1, -1, 15]),
    ),
    200,
    [0, -6, 6],
    [0, -14, 0],
    [0, -6, -5],
    [0, 0, 0],
  ),
  // p. 96: G on the forehead, moves straight down.
  moving(word("NOCHE", on("mouth", "index-finger-phalanx-proximal", g, "self", "in", [-1, 9, 3])), {
    offset: [-1, -17, 8],
    ms: 600,
  }),
  // p. 96: S arcs over onto the back of the other fist.
  moving(
    onBase(
      "SEMANA",
      fistDown,
      on("chest", "middle-finger-phalanx-proximal", s, "down", ["in", "front"], [-13, -4.5, 14]),
    ),
    { offset: [-8, 3, 15], ms: 300 },
    { offset: [-1, -4.5, 14], ms: 300 },
  ),

  // p. 120: A on the back of the other hand, circles without lifting.
  circle(
    onBase(
      "AMARILLO",
      fistDown,
      on("chest", "middle-finger-phalanx-intermediate", a, "down", ["in", "front"], [1, -5.5, 14]),
    ),
  ),
  // p. 120: A, little-finger side on the other palm, circles.
  circle(onBase("AZUL", palmUp, on("chest", "pinky-finger-phalanx-proximal", a, "in", "front", [-2, -5, 14]))),
  // p. 120: B on the back of the other hand, slides off to the side.
  path(
    onBase(
      "BLANCO",
      { ...palmUp, palm: "down" },
      on("chest", "pinky-finger-phalanx-proximal", shapes.flat, "self", "in", [-3, -6, 15]),
    ),
    450,
    [-1, -1, 7],
  ),
  // p. 122: M fingertips on the index side of the other hand, side to side.
  path(
    onBase(
      "MORADO",
      on("chest", "index-finger-phalanx-proximal", shapes.flat, "self", "in", [-2, -7, 15]),
      on("chest", "middle-finger-tip", m, "self", ["down", "in"], [-2, -6, 15]),
    ),
    220,
    [3, 0, 0],
    [-3, 0, 0],
    [3, 0, 0],
    [0, 0, 0],
  ),
  // p. 122: N fingertips on the other palm, forward and back.
  path(
    onBase("NEGRO", palmUp, on("chest", "middle-finger-tip", n, "self", ["down", "in", "front"], [-2, -5.5, 15])),
    220,
    [0, 0, 4],
    [0, 0, -1],
    [0, 0, 4],
    [0, 0, 0],
  ),
  // p. 122: index touches the lips and strokes down, repeated.
  tap(word("ROJO", on("mouth", "index-finger-tip", shapes.one, "self", ["up", "in"], [0, 0, 1])), [0, -2.5, 0], 3),
  // p. 123: R on the other palm, slides forward and back several times.
  path(
    onBase("ROSA", palmUp, on("chest", "middle-finger-tip", shapes.r, "self", ["down", "in", "front"], [-2, -5.5, 15])),
    220,
    [0, 0, 4],
    [0, 0, -1],
    [0, 0, 4],
    [0, 0, 0],
  ),
  // p. 123: V on the other palm, slides to its fingertips and back.
  path(
    onBase(
      "VERDE",
      palmUp,
      on("chest", "middle-finger-tip", shapes.v, "self", ["down", "in", "front"], [-2, -5.5, 15]),
    ),
    450,
    [5, 0, 3],
    [0, 0, 0],
  ),

  // p. 124: index circles around the mouth.
  path(
    word("BOCA", on("mouth", "index-finger-tip", shapes.one, "self", ["up", "in"], [-3, 0, 2])),
    160,
    [3, 2.5, 0],
    [6, 0, 0],
    [3, -2.5, 0],
    [0, 0, 0],
  ),
  // p. 125: index points at a tooth and taps it.
  tap(word("DIENTE", on("mouth", "index-finger-tip", shapes.one, "in", ["up", "in"], [-1, 0.5, 0.5])), [-0.5, 0, 2]),
  // p. 126: palm pats the stomach.
  tap(
    word("ESTÓMAGO", on("chest", "middle-finger-phalanx-proximal", shapes.flat, "self", "in", [-2, -15, 3])),
    [0, 0, 4],
  ),
  // p. 127: index tip points to the nose.
  word("NARIZ", on("mouth", "index-finger-tip", shapes.one, "in", ["up", "in"], [0, 3, 1.5])),
  // p. 127: index points to the eye.
  word("OJO", on("mouth", "index-finger-tip", shapes.one, "self", ["up", "in"], [-3, 6.5, 1])),
  // p. 128: index and thumb take the ear and pull it.
  path(
    word("OREJA", on("temple", "index-finger-tip", pinch, ["front", "down"], ["in", "up"], [-2, -4, -4])),
    300,
    [-4, 0, 0],
    [0, 0, 0],
    [-4, 0, 0],
  ),
  // p. 128: hand pats the chest.
  tap(
    word("PECHO", on("chest", "middle-finger-phalanx-proximal", shapes.flat, "self", ["in", "up"], [-4, 3, 2])),
    [0, 0, 4],
  ),
  // p. 132: side of the index taps the chin.
  tap(
    word("LÁPIZ", on("chin", "index-finger-phalanx-intermediate", shapes.one, "down", "in", [0, -0.5, 1.5])),
    [0, 0, 3],
    3,
  ),
];
