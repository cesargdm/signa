// food: word signs from "Manos con voz" (Libre Acceso / CONAPRED, 2011). Cite the page on each sign.
import type { HandPose, Keyframe, Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { bend, claw, fist, nails, shape, shapes, straight, thumb } from "../shapes";

type Offset = [number, number, number];

const a = shape(thumb.side, {}, nails);
const over = bend(25, 12, 5);
const m = shape(
  { at: "pinky-finger-phalanx-proximal", offset: [0.5, -0.5, 1] },
  { index: over, middle: over, ring: over },
);
const f = shape(
  { at: "index-finger-phalanx-intermediate", offset: [0.8, 0, 1] },
  { index: bend(45, 75, 30) },
  straight(),
);
const g = shape(thumb.beside, { index: straight() });
/** Capullo: every fingertip meets the thumb. */
const bud = shape({ at: "middle-finger-tip", offset: [1, -2, 2] }, {}, bend(55, 45, 30));
/** Index and thumb tips together, the rest closed. */
const pinch = shape({ at: "index-finger-tip", offset: [1, -1, 1.5] }, { index: bend(55, 45, 30) });
const three = shape(
  { at: "index-finger-tip", offset: [1, -2, 2] },
  { index: bend(50, 40, 30), middle: bend(50, 40, 30) },
);
const horns = shape(thumb.overFist, { index: straight(), pinky: straight(-12) });
const garra = shape(thumb.out, {}, claw);
const hookedPair = shape(thumb.overRing, { index: claw, middle: claw });
const cupped = shape(thumb.beside, {}, bend(20, 20, 15));

/** Same pose at a series of offsets. */
const path = (start: Sign, ...offsets: Offset[]): Sign => moving(start, ...offsets.map((offset) => ({ offset })));
/** Out from the starting offset and back, a few times. */
const toFro = (start: Sign, [x, y, z]: Offset, times = 2): Sign => {
  const [sx, sy, sz] = start.frames[0].offset ?? [0, 0, 0];
  const steps: Offset[] = [];
  for (let i = 0; i < times; i++) steps.push([sx + x, sy + y, sz + z], [sx, sy, sz]);
  return path(start, ...steps);
};
/** Two-handed signs whose hands take turns: each frame gives the dominant and the other hand. */
const turns = (gloss: string, one: HandPose, two: HandPose): Sign =>
  moving(
    { gloss, frames: [{ ...one, other: two }] },
    ...[two, one, two, one].map((pose, i): Partial<Keyframe> => ({ ...pose, other: i % 2 ? two : one })),
  );

// p. 26: capullo points at the mouth, moves forward and back.
const toMouth = (gloss: string) =>
  toFro(word(gloss, on("mouth", "middle-finger-tip", bud, ["self", "in"], "up", [0, 0, 1])), [-1, -1, 6]);

const inSpace = (
  s: HandPose["shape"],
  palm: HandPose["palm"],
  fingers: HandPose["fingers"],
  offset?: Offset,
): HandPose => ({
  shape: s,
  palm,
  fingers,
  offset,
});

// p. 45: a, thumb tip on the neck, runs down it.
const sed = word("SED", on("chin", "thumb-tip", a, ["in", "self"], ["up", "in"], [0, -3.5, -2]));
// p. 44: open hand on the stomach, half circle.
const full = word("SATISFECHO", on("chest", "middle-finger-phalanx-proximal", shapes.flat, "self", "in", [1, -15, 3]));
// p. 43: fingertips brush the lips / touch them side to side.
const lips = (gloss: string, offset: Offset) =>
  word(gloss, on("mouth", "middle-finger-tip", cupped, "self", ["up", "in"], offset));
// p. 32: u on the lips, moves down closing the hand.
const sweet = word("DULCE", on("mouth", "index-finger-tip", shapes.u, "self", "up", [0, 0, 1]));
// p. 37: m on the lips, moves down.
const honey = word("MIEL", on("mouth", "middle-finger-phalanx-distal", m, "self", ["up", "in"], [0, 0, 1.5]));
// p. 38: m on the chin by the index side, slides to the side and down.
const mole = word("MOLE", on("chin", "index-finger-phalanx-intermediate", m, "down", "in", [0, -1, 1]));
// p. 161 / p. 40: index and little finger out, index side on the chin, slides aside and down shaking.
const hot = (gloss: string) =>
  moving(
    word(gloss, on("chin", "index-finger-phalanx-intermediate", horns, "down", "in", [0, -1, 1])),
    { offset: [-3, -2, 3], palm: ["down", "self"] },
    { offset: [-6, -4, 3], palm: ["down", "front"] },
    { offset: [-8, -7, 3], palm: ["down", "self"] },
    { offset: [-10, -10, 3], palm: ["down", "front"] },
  );
// p. 163 / p. 166: b, index side on the lips, slides aside while the hand turns.
const corn = (gloss: string) =>
  moving(
    word(gloss, on("mouth", "index-finger-phalanx-proximal", shapes.flat, "down", "in", [0, 0, 1])),
    { offset: [-4, 0, 2], palm: ["down", "self"] },
    { offset: [-7, 0, 2], palm: ["down", "front"] },
    { offset: [-10, 0, 2], palm: ["down", "self"] },
    { offset: [-13, 0, 2], palm: "down" },
  );
// p. 162: o, then the index runs down over the lips.
const plum = word("CIRUELA", on("mouth", "index-finger-tip", shapes.o, ["in", "front"], "up", [-4, -1, 6]));
const downLips = on("mouth", "index-finger-tip", shapes.one, "self", ["up", "in"], [0, 0.5, 1]);
// p. 167: m, fingertips on the cheek, small circle.
const apple = word("MANZANA", on("cheek", "middle-finger-tip", m, ["in", "self"], ["up", "in"], [-1, 0, 1]));
// p. 167: c on the cheek, closes and opens.
const orange = word("NARANJA", on("cheek", "index-finger-tip", shapes.c, "in", ["up", "self"], [-1, 1, 1]));
// p. 166: c over the nose, moves down.
const mango = word("MANGO", on("mouth", "index-finger-tip", shapes.c, "in", ["self", "up", "in"], [-0.5, 2.8, 1]));
// p. 163: f on the nose, forward and back.
const strawberry = word("FRESA", on("mouth", "index-finger-tip", f, "in", ["up", "self"], [-1, 3.5, 1]));
// p. 29: c at mouth height, fingertips toward it, forward and back.
const dinner = word("CENA", on("mouth", "middle-finger-tip", shapes.c, "in", ["self", "in"], [-1, 0, 2]));
// p. 32: d points at the mouth, forward and back.
const breakfast = word("DESAYUNO", on("mouth", "index-finger-tip", shapes.d, "in", ["self", "up", "in"], [0, 0, 1]));
// p. 27: a over the mouth, palm in, short move down.
const sugar = word("AZÚCAR", on("mouth", "middle-finger-phalanx-proximal", a, "self", "up", [0, 0, 2]));
// p. 27: a at the mouth, thumb touching it.
const oats = word("AVENA", on("mouth", "thumb-tip", a, "in", ["up", "self"], [0, 0, 0.5]));
// p. 29: c shaken several times.
const cereal = word("CEREAL", inSpace(shapes.c, "in", "front"));
// p. 44: s shaken like a salt shaker.
const salt = word("SAL", inSpace(shapes.fist, "down", ["front", "in"]));
// p. 33: both i, little fingertips touching, pulled apart.
const spaghetti = word("ESPAGUETI", on("chest", "pinky-finger-tip", shapes.i, "self", "in", [-0.3, 0, 15]));
// p. 33: index and thumbs joined, short straight move apart.
const noodle = word("FIDEO", on("chest", "index-finger-tip", pinch, "down", ["in", "front"], [-0.5, 0, 15]));
// p. 33: clawed hands, palms up, tossing the salad.
const salad = word("ENSALADA", inSpace(garra, "up", "front", [3, -6, 0]));
// p. 34: fingertips on the stomach, hands move forward and close.
const hunger = word("HAMBRE", on("chest", "middle-finger-tip", cupped, "self", "in", [-2, -13, 1]));
// p. 36: two g hands, moving up and down in turn.
const milk = (y: number) => inSpace(g, "self", "in", [8, y, 0]);
// p. 39: fists knuckle to knuckle, move forward turning palms up and apart.
const bread = word("PAN", inSpace(shapes.fist, "self", "in", [13, 0, -4]));
// p. 40: two l hands move down together.
const cake = word("PASTEL", inSpace(shapes.l, "front", "up", [6, 8, 0]));
// p. 40: index and middle clawed, zigzag.
const pizza = word("PIZZA", inSpace(hookedPair, "front", "up", [0, 8, 0]));
// p. 44: c hands joined at the index sides, pulled apart while closing.
const sausage = word("SALCHICHA", inSpace(shapes.c, "down", "front", [13.5, 0, 0]));
// p. 27: two a hands, alternately rising and turning down.
const atole = (y: number, palm: HandPose["palm"]) => inSpace(a, palm, "front", [6, y, 0]);
// p. 171: two v hands, up and down in turn.
const veg = (y: number) => inSpace(shapes.v, "front", "up", [6, y, 0]);
// p. 44: palms together at mouth height, fingertips toward the mouth.
const sandwich = word("SÁNDWICH", on("mouth", "middle-finger-tip", shapes.flat, "in", ["self", "up"], [-1.2, -1, 4]));
// p. 169: open palms up, move apart and in toward the mouth.
const watermelon = word("SANDÍA", on("chin", "middle-finger-tip", cupped, ["up", "self"], ["in", "up"], [-1, -3, 6]));
// p. 167: thumb, index and middle face to face, same slice movement.
const melon = word("MELÓN", on("chin", "middle-finger-tip", three, ["up", "self"], ["in", "up"], [-1, -3, 6]));

export const food: Sign[] = [
  toMouth("ALIMENTO"),
  toMouth("COMIDA"), // p. 31, COMIDA (2): same movement as ALIMENTO.
  toFro(breakfast, [-1, -1, 6]),
  toFro(dinner, [-1, 0, 6], 3),
  moving(sugar, { offset: [0, -4, 2] }),
  toFro(oats, [0, 0, 2.5]),
  moving(sweet, { offset: [0, -7, 4], shape: shapes.fist, ms: 450 }),
  moving(cereal, { palm: ["in", "down"] }, { palm: ["in", "up"] }, { palm: ["in", "down"] }, { palm: "in" }),
  toFro(salt, [0, -3, 2], 3),
  moving(sed, { offset: [0, -10, -2], ms: 500 }),
  moving(full, { offset: [-4, -11, 3] }, { offset: [0, -7, 3] }),
  toFro(lips("RICO", [1.5, 0, 1]), [-3, 0, 0]),
  moving(
    lips("SABROSO", [2, 0, 1]),
    { offset: [0, 0, 3] },
    { offset: [-2, 0, 1] },
    { offset: [0, 0, 3] },
    { offset: [2, 0, 1] },
  ),
  moving(honey, { offset: [0, -7, 2], ms: 450 }),
  moving(mole, { offset: [-5, -3, 3] }, { offset: [-8, -8, 4] }),
  hot("CHILE"),
  hot("PICOSO"),
  corn("MAÍZ"),
  corn("ELOTE"),
  moving(plum, { ...downLips, ms: 400 }, { offset: [0, -5, 1], ms: 350 }),
  path(apple, [-2.5, 1.5, 1], [-1, 3, 1], [0.5, 1.5, 1], [-1, 0, 1]),
  moving(orange, { shape: shapes.fist }, { shape: shapes.c }, { shape: shapes.fist }, { shape: shapes.c }),
  moving(mango, { offset: [0, -3, 3], ms: 450 }),
  toFro(strawberry, [0, 0, 4]),
  // p. 165: clawed thumb and index on the cheek.
  word("JITOMATE", on("cheek", "index-finger-tip", shapes.claw, "in", ["up", "in"], [-0.5, -1, 0.5])),
  // p. 170: thumb and index face to face over the eye.
  word("UVA", on("temple", "index-finger-tip", pinch, "in", ["self", "up"], [3, -3, 6])),
  // p. 168: a nut pinched between the teeth.
  word("NUEZ", on("mouth", "index-finger-tip", pinch, "in", ["self", "up", "in"], [-0.5, 0, 0.5])),
  both(toFro(sandwich, [0, -1, 5])),
  both(path(watermelon, [-5, -3, 8], [-8, 0, 2])),
  both(path(melon, [-5, -3, 8], [-8, 0, 2])),
  both(path(spaghetti, [-8, 0, 15])),
  both(path(noodle, [-10, 0, 15])),
  both(path(salad, [5, -2, 2], [2, 1, 0], [0, -4, -2], [3, -6, 0])),
  both(moving(hunger, { offset: [-6, -13, 11], shape: shapes.fist, fingers: ["in", "front"], ms: 450 })),
  turns("LECHE", milk(3), milk(-5)),
  both(moving(bread, { offset: [8, 0, 8], palm: "up", fingers: ["front", "in"], ms: 450 })),
  both(path(cake, [3, 2, 0], [2, -8, 0])),
  moving(pizza, { offset: [-7, 8, 0] }, { offset: [0, 0, 0] }, { offset: [-7, -2, 0] }),
  both(moving(sausage, { offset: [5, 0, 0], shape: shapes.fist, ms: 450 })),
  turns("ATOLE", atole(4, "in"), atole(-4, "down")),
  turns("VERDURA", veg(5), veg(-4)),
];
