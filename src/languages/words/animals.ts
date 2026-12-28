// animals: word signs from "Manos con voz" (Libre Acceso / CONAPRED, 2011). Cite the page on each sign.
import type { HandPose, Keyframe, Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { bend, claw, curved, nails, shape, shapes, straight, thumb } from "../shapes";

type Offset = [number, number, number];

/** Successive positions, `ms` apart. */
const path = (sign: Sign, offsets: Offset[], ms = 220) => moving(sign, ...offsets.map((offset) => ({ offset, ms })));
/** Alternate between two sets of changes, ending on the second. */
const repeat = (sign: Sign, a: Partial<Keyframe>, b: Partial<Keyframe>, times = 2) =>
  moving(
    sign,
    ...Array.from({ length: times }, () => [
      { ms: 180, ...a },
      { ms: 180, ...b },
    ]).flat(),
  );
/** The non-dominant hand holding still from the first frame. */
const withOther = (gloss: string, pose: HandPose, other: HandPose): Sign => ({ gloss, frames: [{ ...pose, other }] });
/** Continue as a two-handed mirrored sign. */
const thenBoth = (sign: Sign, pose: HandPose, offsets: Offset[]): Sign =>
  moving(sign, ...offsets.map((offset, i) => ({ ...pose, offset, other: { ...pose, offset }, ms: i ? 250 : 450 })));

const openClaw = shape(
  thumb.out,
  { index: bend(10, 70, 55, 10), ring: bend(10, 70, 55, -8), pinky: bend(10, 70, 55, -16) },
  claw,
);
const pinch = shape({ at: "index-finger-tip", offset: [0, 0, 0.7] }, { index: bend(55, 55, 33) });
const gape = shape(thumb.out, { index: bend(10, 20, 10) });
const bud = shape({ at: "middle-finger-tip", offset: [0, 0, 0.8] }, {}, bend(55, 65, 39));
const muzzle = shape({ at: "middle-finger-tip", offset: [0.9, -4.5, 0.8] }, {}, bend(35, 40, 25));
const a = shape(thumb.side, {}, nails);
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const over = bend(25, 12, 5);
const m = shape(
  { at: "pinky-finger-phalanx-proximal", offset: [0.5, -0.5, 1] },
  { index: over, middle: over, ring: over },
);
const rThumb = shape(thumb.out, { index: bend(0, 0, 0, -11), middle: bend(16, 4, 2, 13) });
const vThumb = shape(thumb.out, { index: straight(10), middle: straight(-8) });
const horns = shape(thumb.overFist, { index: straight(8), pinky: straight(-18) });
const frog = shape(thumb.out, {
  index: straight(12),
  middle: bend(65, 10, 5),
  ring: straight(-9),
  pinky: straight(-20),
});

/** Flat non-dominant palm up in front of the chest, as a base for the other hand. */
const palmUp = on("chest", "middle-finger-metacarpal", shapes.flat, "up", ["in", "front"], [0, -1, 15]);

// p. 61: thumb, index and middle tips together snap, as when calling a dog.
const dogShut = shape(
  { at: "middle-finger-tip", offset: [0, 0, 0.7] },
  { index: bend(55, 65, 39), middle: bend(55, 65, 39) },
);
const dogSnap = shape(thumb.beside, { index: bend(45, 40, 20), middle: bend(80, 60, 35) });
const perro = repeat(
  word("PERRO", on("chest", "wrist", dogShut, ["up", "in"], "front", [-14, 0, 10])),
  { shape: dogSnap },
  { shape: dogShut },
);

// p. 56: clawed open hand on the cheek drags backward.
const gato = path(
  word("GATO", on("cheek", "middle-finger-tip", openClaw, "in", ["up", "in"], [-1, -1, 3])),
  [[-6, 0, 1]],
  450,
);

// p. 61: flat upright hand swims forward in waves.
const fish = on("chest", "wrist", shapes.flat, "in", "front", [-16, 0, 8]);
const pez: Sign = {
  ...moving(
    word("PEZ", fish),
    { fingers: ["front", "in"], offset: [-13, 0, 11] },
    { fingers: ["front", "out"], offset: [-17, 0, 14] },
    { fingers: ["front", "in"], offset: [-13, 0, 17] },
    { fingers: "front", offset: [-16, 0, 20] },
  ),
  view: 45,
};

// pp. 60, 62: beak of index and thumb at the mouth opens and shuts.
const beak = on("mouth", "index-finger-phalanx-proximal", pinch, "in", "front", [-1, -1, 3]);
const chick = (gloss: string) => repeat(word(gloss, beak), { shape: gape }, { shape: pinch });

// p. 60: beak, then both hands in V move out to the sides.
const wings = on("chest", "wrist", shapes.v, "front", "up", [-22, -2, 14]);
const flutter: Offset[] = [
  [-20, -2, 14],
  [-28, -2, 14],
  [-20, -2, 14],
  [-28, -2, 14],
];
const pajaro = thenBoth(chick("PÁJARO"), wings, flutter);

// p. 48: index and middle on the lips move down, then both V hands move sideways.
const sting = on("mouth", "index-finger-tip", shapes.u, "self", ["up", "in"], [-0.5, 0.5, 2]);
const abeja = thenBoth(path(word("ABEJA", sting), [[-1, -4, 3]], 350), wings, flutter);

// p. 48: A, palm down, arcs up into L and its index tip touches the other fist.
const animal = moving(
  withOther(
    "ANIMAL",
    on("chest", "wrist", a, "down", ["in", "front"], [-12, -12, 14]),
    on("chest", "middle-finger-phalanx-proximal", shapes.fist, ["self", "down"], "in", [-3, -1, 16]),
  ),
  { offset: [-16, 2, 14], ms: 300 },
  { shape: shapes.l, at: { place: "chest", touch: "index-finger-tip" }, offset: [0, 2, 17], ms: 350 },
);

// p. 51: D at the side of the forehead, wrist rocks forward and back.
const caballo = repeat(
  word("CABALLO", on("temple", "thumb-phalanx-proximal", shapes.d, "front", "up", [-2, 0, 2])),
  { fingers: ["up", "front"] },
  { fingers: "up" },
);

// p. 51: B with the wrist on the side of the head, bends forward and back without leaving.
const burro = repeat(
  word("BURRO", on("temple", "wrist", shapes.flat, "front", "up", [-3, 1, 1])),
  { fingers: ["up", "front"], palm: ["front", "down"] },
  { fingers: "up", palm: "front" },
);

// p. 64: thumb, middle and ring joined, index and little finger raised.
const vaca = word(
  "VACA",
  on(
    "chest",
    "wrist",
    shape(
      { at: "middle-finger-tip", offset: [0, 0, 0.7] },
      { index: straight(8), pinky: straight(-14) },
      bend(55, 65, 39),
    ),
    ["in", "front"],
    "up",
    [-15, 0, 14],
  ),
);

// p. 64: both Y hands, thumb tips on the forehead, push forward like horns.
const bullHorn = on("temple", "thumb-tip", shapes.y, "front", "up", [-1, 0, 1.5]);
const toro = both(path(word("TORO", bullHorn), [[-1, 0, 8]], 400));

// p. 54: R with thumb out at the side of the forehead, fingers flick back and forth.
const conejo = repeat(
  word("CONEJO", on("temple", "thumb-tip", rThumb, "front", "up", [-1, 0, 1.5])),
  { fingers: ["up", "front"] },
  { fingers: "up" },
  3,
);

// p. 64: thumbs on the forehead with two fingers up, both hands rise and part.
const antler = on("temple", "thumb-tip", vThumb, "front", "up", [-1, 0, 1.5]);
const venado = both(
  path(
    word("VENADO", antler),
    [
      [-4, 4, 3],
      [-7, 7, 2],
    ],
    250,
  ),
);

// p. 63: R under the nose moves aside, drawing whiskers.
const whisker = on("mouth", "index-finger-tip", shapes.r, "self", ["in", "up"], [-0.5, 2, 2]);
const raton = path(word("RATÓN", whisker), [[-7, 2, 2]], 400);

// pp. 58, 60, 65: fingertips around the nose.
const snout = on("mouth", "middle-finger-tip", muzzle, "self", ["in", "up"], [0, 3.5, 2.5]);
const oso = repeat(word("OSO", snout), { offset: [-0.8, 3.5, 2.5], ms: 110 }, { offset: [0.8, 3.5, 2.5], ms: 110 }, 4);
// p. 58: the hand then draws forward and closes to a bud.
const lobo = moving(word("LOBO", snout), { shape: bud, offset: [-1, 3, 18], ms: 500 });

// p. 65: same as wolf, then one index circles the other.
const otherIndex = on("chest", "index-finger-phalanx-intermediate", shapes.one, "self", "in", [0, -10, 17]);
const circler = (offset: Offset) => on("chest", "index-finger-tip", shapes.one, "self", ["down", "in"], offset);
const zorro = moving(
  { ...lobo, gloss: "ZORRO" },
  { ...circler([0, -6, 20.5]), other: otherIndex, ms: 500 },
  { offset: [3.5, -6, 17] },
  { offset: [0, -6, 13.5] },
  { offset: [-3.5, -6, 17] },
  { offset: [0, -6, 20.5] },
);

// p. 58: clawed hand from the top of the head down around the face.
const leon = moving(
  word("LEÓN", on("temple", "middle-finger-tip", openClaw, ["down", "in"], ["in", "up"], [2, 6, 1])),
  { palm: "in", fingers: ["up", "in"], offset: [-4, 0, 3], ms: 300 },
  { offset: [-2, -8, 5], ms: 300 },
);

// p. 64: T on the cheek, short stroke backward.
const tigre = path(
  word("TIGRE", on("cheek", "index-finger-phalanx-intermediate", t, "in", "up", [-1.5, 0, 2.5])),
  [[-4.5, 0, 0]],
  300,
);

// p. 55: open hand with the wrist at the nose swings down and forward like a trunk.
const elefante = moving(
  word("ELEFANTE", on("mouth", "wrist", shapes.flat, "self", "down", [-1, 4, 6])),
  { offset: [-8, -12, 17], palm: ["self", "down"], fingers: ["down", "front"], ms: 300 },
  { offset: [-12, -18, 24], palm: "down", fingers: "front", ms: 300 },
);

// p. 59: both M hands at the chest move out to the sides repeatedly.
const monoHand = on("chest", "middle-finger-phalanx-proximal", m, "self", "in", [-6, 0, 8]);
const mono = both(repeat(word("MONO", monoHand), { offset: [-14, 0, 10] }, { offset: [-6, 0, 8] }));

// p. 53, variant 1: clawed hands, palms to the chest, move sideways together.
const itch = on("chest", "middle-finger-tip", openClaw, "self", "in", [-3, 0, 4]);
const chango = both(repeat(word("CHANGO", itch), { offset: [-11, 0, 4] }, { offset: [-3, 0, 4] }));

// p. 56: fists beat the chest in turns.
const fistOn: HandPose = on("chest", "middle-finger-phalanx-intermediate", shapes.fist, "self", "in", [-6, 1, 2]);
const fistOff: HandPose = { ...fistOn, offset: [-6, 1, 9] };
const gorila = repeat(
  withOther("GORILA", fistOn, fistOff),
  { ...fistOff, other: fistOn },
  { ...fistOn, other: fistOff },
  3,
);

// p. 58, variant 1: thumbs joined, palms down, both hands flap.
const wing = on("chest", "thumb-tip", shapes.spread, "down", "front", [-0.6, 2, 20]);
const mariposa = both(repeat(word("MARIPOSA", wing), { palm: ["down", "in"] }, { palm: ["down", "out"] }, 3));

// p. 59: V with the index tip at the forehead, moves up and down.
const fly = on("mouth", "index-finger-tip", shapes.v, "in", ["up", "self"], [-1, 10, 2]);
const mosca = repeat(word("MOSCA", fly), { offset: [-1, 13, 2] }, { offset: [-1, 10, 2] });

// p. 59: index tip pricks the back of the other hand several times.
const prick = on("chest", "index-finger-tip", shapes.one, "down", ["down", "in", "front"], [0, -6.5, 16]);
const mosquito = repeat(
  withOther("MOSQUITO", prick, on("chest", "middle-finger-phalanx-proximal", shapes.fist, "down", "in", [0, -8, 16])),
  { offset: [-3, -2, 16] },
  { offset: [0, -6.5, 16] },
  3,
);

// p. 57: back of a V on the forehead, the two fingers wiggle in turns.
const legA = shape(thumb.overRing, { index: bend(35, 10, 5, 10), middle: straight(-8) });
const legB = shape(thumb.overRing, { index: straight(10), middle: bend(35, 10, 5, -8) });
const hormiga = repeat(
  word("HORMIGA", on("mouth", "index-finger-phalanx-proximal", legA, "front", "up", [-3, 10.5, 1])),
  { shape: legB },
  { shape: legA },
  3,
);

// p. 63: pad of the bent middle finger touches the chin; toad repeats it.
const croak = on("chin", "middle-finger-tip", frog, "self", ["up", "in"], [0, 0, 1.2]);
const away: Offset = [-1, 0, 5];
const rana = path(word("RANA", { ...croak, offset: away }), [[0, 0, 1.2]], 350);
const sapo = repeat(word("SAPO", croak), { offset: away }, { offset: [0, 0, 1.2] }, 3);

// p. 64: A under the other palm, the thumb bends and stretches.
const head = shape(thumb.out, {}, nails);
const nod = shape(thumb.overFist, {}, nails);
const tortuga = repeat(
  withOther(
    "TORTUGA",
    on("chest", "index-finger-phalanx-proximal", head, "down", "front", [-1, 0, 17]),
    on("chest", "middle-finger-phalanx-proximal", shape(thumb.across, {}, curved), "down", "in", [0, 3.5, 17]),
  ),
  { shape: nod },
  { shape: head },
);

// pp. 62, 54: bud of fingers in the other palm slides forward and back.
const trotter = on("chest", "middle-finger-tip", bud, "self", "down", [0, 0.5, 14]);
const pig = (gloss: string) =>
  repeat(withOther(gloss, trotter, palmUp), { offset: [0, 0.5, 20] }, { offset: [0, 0.5, 14] });

// p. 54: facing palms open and close like jaws.
const jaw: HandPose = on("chest", "wrist", shapes.flat, "down", "front", [-1, 1.5, 14]);
const lowerJaw: HandPose = { ...jaw, palm: "up", offset: [-1, -1.5, 14] };
const cocodrilo: Sign = {
  ...repeat(
    withOther("COCODRILO", jaw, lowerJaw),
    { fingers: ["front", "up"], other: { ...lowerJaw, fingers: ["front", "down"] }, ms: 300 },
    { fingers: "front", other: lowerJaw, ms: 300 },
  ),
  view: 55,
};

// p. 56: index creeps sideways, curling and stretching.
const inch = shape(thumb.overFist, { index: bend(10, 80, 55) });
const gusano = moving(
  word("GUSANO", on("chest", "index-finger-phalanx-proximal", shapes.one, "down", "in", [-6, 0, 18])),
  { shape: inch, offset: [-10, 1.5, 18] },
  { shape: shapes.one, offset: [-14, 0, 18] },
  { shape: inch, offset: [-18, 1.5, 18] },
  { shape: shapes.one, offset: [-22, 0, 18] },
);

// p. 65: two fingers from the nose, wrist back against it, trace a small circle.
const viper = on("mouth", "wrist", shapes.u, "down", "front", [0, 3.5, 3]);
const vibora: Sign = {
  ...moving(
    word("VÍBORA", viper),
    { fingers: ["front", "front", "up"] },
    { fingers: ["front", "front", "out"] },
    { fingers: ["front", "front", "down"] },
    { fingers: ["front", "front", "in"] },
    { fingers: ["front", "front", "up"] },
  ),
  view: 55,
};

// p. 55: upright open hand rises and dips in waves toward the side.
const delfin = moving(
  word("DELFÍN", on("chest", "wrist", shapes.flat, "in", ["up", "front"], [-4, -8, 14])),
  { offset: [-9, 2, 15], fingers: ["front", "up"], ms: 300 },
  { offset: [-15, -5, 15], fingers: ["front", "down"], ms: 300 },
  { offset: [-22, -2, 15], fingers: ["up", "front"], ms: 300 },
);

// p. 52: index and little finger glide forward over the other palm.
const snail = on("chest", "middle-finger-phalanx-proximal", horns, "down", ["front", "in"], [0, 2.5, 13]);
const caracol: Sign = { ...path(withOther("CARACOL", snail, palmUp), [[0, 2.5, 23]], 700), view: 45 };

// p. 61: hooked index and thumb over the nose, back of the hand against it, open and shut.
const bill = shape({ at: "index-finger-tip", offset: [0.3, -0.5, 0.8] }, { index: bend(20, 70, 40) });
const billOpen = shape(thumb.out, { index: bend(5, 55, 35) });
const perico = repeat(
  word("PERICO", on("mouth", "index-finger-metacarpal", bill, "in", "front", [-1, 2, 2])),
  { shape: billOpen },
  { shape: bill },
);

// p. 48: hooked index and thumb, back of the hand on the mouth, moves out and back.
const beakHook: Offset = [-1, -0.5, 2];
const aguila = path(word("ÁGUILA", on("mouth", "index-finger-metacarpal", bill, "in", "front", beakHook)), [
  [-1, -0.5, 8],
  beakHook,
  [-1, -0.5, 8],
  beakHook,
]);

// p. 61: back of the open hand at the mouth, fingers and thumb clap like a bill.
const quackOpen = shape(thumb.out, {}, bend(25, 5, 5));
const quack = shape({ at: "middle-finger-tip", offset: [0, 0, 1] }, {}, bend(80, 40, 20));
const pato = repeat(
  word("PATO", on("mouth", "middle-finger-metacarpal", quackOpen, "in", "front", [-1, -0.5, 2.5])),
  { shape: quack },
  { shape: quackOpen },
);

// Carlos Gonzalez, CC BY 3.0. https://www.youtube.com/watch?v=fNAmaP1jzbc
const gallina = thenBoth(
  moving(word("GALLINA", { ...beak, palm: "self", fingers: "in" }), { shape: gape }, { shape: pinch }),
  on("chest", "wrist", shapes.fist, "self", "up"),
  [
    [-15, 4, 13],
    [-19, -3, 13],
    [-15, 4, 13],
    [-19, -3, 13],
    [-15, 4, 13],
  ],
);

// Carlos Gonzalez, CC BY 3.0. https://www.youtube.com/watch?v=bKepSrFEunQ
const spot = shape({ at: "index-finger-tip", offset: [0, 0, 0.7] }, { index: bend(55, 55, 35) }, straight());
const mark = (x: number, y: number) => on("chest", "index-finger-tip", spot, "front", ["up", "in"], [x, y, 12]);
const leopardo = moving(
  word("LEOPARDO", on("mouth", "middle-finger-tip", shapes.spread, "self", "in", [5, 0, 4])),
  { offset: [-7, 3, 4] },
  { ...mark(-6, 9), other: mark(-15, 9) },
  { ...mark(-27, 6), other: mark(-6, 5) },
  { ...mark(-7, 0), other: mark(-27, -3) },
  { ...mark(-26, -8), other: mark(-7, -10) },
);

export const animals: Sign[] = [
  gallina,
  leopardo,
  perro,
  gato,
  pez,
  pajaro,
  chick("POLLO"),
  pato,
  caballo,
  vaca,
  toro,
  pig("PUERCO"),
  pig("COCHINO"),
  burro,
  conejo,
  raton,
  animal,
  leon,
  tigre,
  elefante,
  oso,
  mono,
  chango,
  mariposa,
  abeja,
  mosca,
  mosquito,
  hormiga,
  rana,
  sapo,
  tortuga,
  venado,
  lobo,
  zorro,
  cocodrilo,
  gorila,
  gusano,
  vibora,
  delfin,
  caracol,
  aguila,
  perico,
];
