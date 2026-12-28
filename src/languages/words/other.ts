// other: word signs from "Manos con voz" (Libre Acceso / CONAPRED, 2011). Cite the page on each sign.
import type { Aim, HandPose, HandShape, Keyframe, Sign } from "../../core/types";
import { both, moving, on, still, word } from "../build";
import { bend, claw, curved, nails, shape, shapes, thumb } from "../shapes";

type Offset = [number, number, number];

const over = bend(25, 12, 5);
const n = shape({ at: "ring-finger-phalanx-proximal", offset: [0, -0.5, 1] }, { index: over, middle: over });
const e = shape({ at: "pinky-finger-phalanx-proximal", offset: [1.5, -1, 2.2] }, {}, nails);
const six = shape(thumb.beside, {}, nails);
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const thumbUp = shape(thumb.side);
const claws = shape(thumb.overRing, { index: claw, middle: claw });
const pinch = shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, { index: bend(50, 50, 35) });
const gap = shape({ at: "index-finger-tip", offset: [1, -3, 1.5] }, { index: bend(20, 40, 30) });
const bud = shape(
  { at: "index-finger-tip", offset: [0, 0, 0.8] },
  { index: bend(50, 50, 35), middle: bend(58, 55, 35), ring: bend(65, 60, 40), pinky: bend(72, 60, 40) },
);
const bent = shape(thumb.across, {}, bend(80, 10, 5));

/** A pose in signing space, `offset` cm [in, up, front] from it. */
const at = (shape: HandShape, palm: Aim, fingers: Aim, offset: Offset = [0, 0, 0]): HandPose => ({
  shape,
  palm,
  fingers,
  offset,
});

const path = (start: Sign, ...offsets: Offset[]): Sign => moving(start, ...offsets.map((offset) => ({ offset })));

/** Out from the start and back, `times` times. */
const repeat = (start: Sign, step: Partial<Keyframe>, times = 2): Sign => {
  const home = start.frames[0];
  const back = { shape: home.shape, palm: home.palm, fingers: home.fingers, offset: home.offset ?? [0, 0, 0] };
  return moving(start, ...Array.from({ length: times }, () => [step, back]).flat());
};

const as = (sign: Sign, gloss: string): Sign => ({ ...sign, gloss });

// p. 25: index points at the person addressed.
const tu = path(word("TÚ", at(shapes.one, ["down", "in"], "front", [6, 0, -3])), [6, 0, 8]);
// p. 22: index points at the person spoken of, off to the side.
const el = path(word("ÉL", at(shapes.one, "down", ["front", "out"], [0, 0, -3])), [-4, -2, 5]);
// p. 22: index sweeps a half circle across several people.
const ellos = path(word("ELLOS", at(shapes.one, "down", "front", [8, 0, 0])), [2, -1, 7], [-5, -1, 7], [-10, 0, 0]);
// p. 25: index points to the chest.
const yo = repeat(
  word("YO", on("chest", "index-finger-tip", shapes.one, "self", ["in", "self"], [0, 0, 4])),
  { offset: [0, 0, 0.5] },
  1,
);
// p. 23: open hand pats the chest.
const mi = repeat(word("MI", on("chest", "middle-finger-metacarpal", shapes.spread, "self", ["in", "up"], [0, 0, 5])), {
  offset: [0, 0, 1],
});
// p. 23: letter n beside the chest, half circle to the side.
const nosotros = path(
  word("NOSOTROS", on("chest", "middle-finger-tip", n, "self", ["down", "in"], [5, 0, 5])),
  [2, 0, 12],
  [-6, 0, 12],
  [-9, 0, 5],
);
// p. 25: letter u, palm up, half circle to one side.
const usted = path(word("USTED", at(shapes.u, "up", "front", [8, 0, 0])), [2, 0, 7], [-5, 0, 7], [-9, 0, 1]);
// p. 25: letter p, wrist turns toward the other person.
const tuyo = moving(word("TUYO", at(shapes.k, "down", "in", [4, 0, 0])), { fingers: "front", ms: 450 });
// p. 24: letter p moves toward the person spoken of.
const suyo = path(word("SUYO", at(shapes.k, "down", ["in", "front"], [2, 0, -5])), [-6, 0, 8]);

// p. 21: thumbs up, fists joined by the backs of the fingers, move toward oneself or forward.
const together = (gloss: string, from: number, to: number) =>
  both(path(word(gloss, at(thumbUp, "self", "in", [14, 0, from])), [14, 0, to]));

// p. 22: index and middle hooked, shaken up and down.
const eso = repeat(word("ESO", at(claws, "down", "front", [0, 2, 0])), { offset: [0, -4, 0] });
// p. 24: index and middle point forward, closing and opening.
const tambien = repeat(word("TAMBIÉN", at(shapes.v, "in", "front", [3, 0, 0])), { shape: shapes.u });

// p. 25: both hands in t, tips facing, circling in turns.
const todo = (): Sign => {
  const circle: [number, number][] = [
    [5, 0],
    [0, 5],
    [-5, 0],
    [0, -5],
  ];
  const frames = [0, 1, 2, 3, 0, 1, 2, 3, 0].map((step): Keyframe => {
    const [up, front] = circle[step]!;
    return { ...at(t, "self", "in", [13, up, front]), other: at(t, "self", "in", [13, -up, -front]), ms: 160 };
  });
  return { gloss: "TODO", frames: frames as Sign["frames"] };
};

// p. 23: pinched index and thumb at the mouth, move forward while opening.
const mismo = moving(word("MISMO", on("mouth", "index-finger-tip", pinch, "in", ["up", "in"], [0, 0, 3])), {
  shape: shapes.l,
  fingers: "front",
  offset: [-3, -4, 16],
  ms: 450,
});
// p. 23: index at the side of the forehead, moves down and aside.
const para = moving(word("PARA", on("temple", "index-finger-tip", shapes.one, "in", ["up", "in"], [1, 1, 3])), {
  at: undefined,
  palm: "down",
  fingers: ["front", "down"],
  offset: [-3, -3, 2],
  ms: 450,
});
// p. 21: letter d moves to one side.
const de = path(word("DE", at(shapes.d, "front", "up", [6, 0, 0])), [-8, 0, 0]);
// p. 20: number 6 hopping in half circles to one side.
const cada = path(
  word("CADA", at(six, ["front", "in"], ["out", "front"], [8, 0, 0])),
  [5, 4, 0],
  [2, 0, 0],
  [-1, 4, 0],
  [-4, 0, 0],
);
// p. 199: index points at the floor.
const aqui = repeat(word("AQUÍ", at(shapes.one, "self", "down", [5, -2, 0])), { offset: [5, -8, 0] });
// p. 197: index stretched out, pointing to a far place.
const alla = path(word("ALLÁ", at(shapes.one, "down", "front", [0, -4, -2])), [-9, 0, 14]);
// p. 197: both palms up, half circles out to the sides.
const ahora = both(path(word("AHORA", at(shapes.flat, "up", "front", [13, -5, 0])), [10, -2, 5], [3, -5, 3]));
// p. 197: open hand, fingers fold down.
const adios = repeat(word("ADIÓS", at(shapes.flat, "front", "up", [-3, 12, -3])), { shape: bent });
// p. 208: palms together, moved forward and back.
const favor = both(repeat(word("FAVOR", at(shapes.flat, "in", "up", [17.5, 0, 0])), { offset: [17.5, 0, 7] }));
// p. 225: letter v at the eyes, moves straight out toward the other person.
const ver = moving(word("VER", on("temple", "index-finger-tip", shapes.v, "self", ["up", "in"], [3, -2, 5])), {
  at: undefined,
  palm: "down",
  fingers: "front",
  offset: [2, 8, 8],
  ms: 450,
});
// p. 223: c with the thumb on the chin, rises to the lips like drinking.
const tomar = moving(word("TOMAR", on("chin", "thumb-tip", shapes.c, "in", "up", [0, -1, 2])), {
  fingers: ["up", "self"],
  offset: [0, 2, 1.5],
  ms: 450,
});
// p. 216: side of a flat hand taps the forehead.
const pensar = repeat(
  word("PENSAR", on("temple", "index-finger-phalanx-proximal", shapes.flat, "down", "in", [6, 2, 3])),
  { offset: [6, 2, 6] },
);
// p. 198: open hand at the forehead, thumb side touching, closes into a bud.
const aprender = moving(
  word("APRENDER", on("temple", "thumb-phalanx-distal", shapes.spread, "down", "in", [5, 1, 4])),
  {
    shape: bud,
    ms: 450,
  },
);
// p. 202: c with the fingertips on the forehead, shaking in place.
const conocer = repeat(
  word("CONOCER", on("temple", "middle-finger-tip", shapes.c, "in", ["up", "in"], [3, 1, 3])),
  {
    offset: [4, 1, 3],
    ms: 120,
  },
  3,
);
// p. 213: letter n, palm up, short moves to the sides.
const necesitar = repeat(word("NECESITAR", at(n, "up", "front", [3, 0, 0])), { offset: [-2, 0, 0], ms: 150 }, 3);
// p. 223: open hand, palm up, little finger against the chest.
const tener = repeat(
  word("TENER", on("chest", "pinky-finger-phalanx-proximal", shapes.flat, "up", ["in", "front"], [-3, 0, 5])),
  { offset: [-3, 0, 1] },
  1,
);
// p. 207: both hands in e move down.
const estar = both(path(word("ESTAR", at(e, ["in", "front"], "up", [8, 6, 0])), [8, -8, 0]));
// p. 221: hooked index and middle on the forehead, half circle upward.
const sonar = path(
  word("SOÑAR", on("temple", "middle-finger-tip", claws, "self", ["up", "in"], [4, 1, 3])),
  [1, 4, 7],
  [-4, 9, 6],
);
// p. 214: letter n, wrist turns up and aside.
const nombre = moving(word("NOMBRE", at(n, "down", "front", [4, 0, 0])), {
  palm: ["down", "in"],
  fingers: ["up", "front", "out"],
  offset: [-3, 3, 0],
  ms: 400,
});
// p. 205: hooked index and thumb, wrist rocking side to side.
const dinero = repeat(word("DINERO", at(gap, ["in", "self"], "up")), { palm: ["out", "self"] }, 3);
// p. 205: index points up.
const dios = path(word("DIOS", at(shapes.one, "front", "up", [0, 2, 0])), [0, 11, 0]);
// p. 214: index points to the ear, then the little finger of an i bends and stretches.
const ear = on("temple", "index-finger-tip", shapes.one, "in", ["self", "up"], [-2, -5, 1]);
const hearing: HandPose = { ...ear, shape: shapes.i, at: undefined, palm: "in", offset: [2, 5, -2] };
const curled = shape(thumb.overFist, { pinky: curved });
const oir = moving(
  word("OÍR", ear),
  { ...hearing, ms: 450 },
  { shape: curled, ms: 180 },
  { shape: shapes.i, ms: 180 },
  { shape: curled, ms: 180 },
  { shape: shapes.i, ms: 180 },
);
// p. 219: back of the open hand on the cheek, wrist turns forward.
const querer = moving(
  word("QUERER", on("cheek", "middle-finger-phalanx-proximal", shapes.flat, ["out", "front"], "up", [-2, -1, 1])),
  { palm: "down", fingers: ["front", "up"], ms: 450 },
);
// p. 222: open hands, palms up, as if holding something.
const sostener = both(still("SOSTENER", shape(thumb.out, {}, bend(15, 15, 10)), "up", "front"));
sostener.frames[0].offset = sostener.frames[0].other!.offset = [10, -3, 0];

export const other: Sign[] = [
  tu,
  el,
  as(el, "ELLA"),
  ellos,
  yo,
  mi,
  as(mi, "MÍO"),
  nosotros,
  as(nosotros, "NUESTRO"),
  usted,
  tuyo,
  suyo,
  together("CONMIGO", 8, -6),
  together("CONTIGO", -3, 11),
  eso,
  tambien,
  todo(),
  mismo,
  para,
  de,
  cada,
  aqui,
  alla,
  ahora,
  adios,
  favor,
  ver,
  tomar,
  pensar,
  aprender,
  conocer,
  necesitar,
  tener,
  estar,
  sonar,
  nombre,
  dinero,
  dios,
  oir,
  querer,
];
