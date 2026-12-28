// family: word signs from "Manos con voz" (Libre Acceso / CONAPRED, 2011). Cite the page on each sign.
import type { HandPose, HandShape, JointName, Keyframe, Sign } from "../../core/types";
import { both, drawn, moving, on, word } from "../build";
import { bend, fist, nails, shape, shapes, straight, thumb } from "../shapes";

type Offset = [number, number, number];

const a = shape(thumb.side, {}, nails);
const over = bend(25, 12, 5);
const n = shape({ at: "ring-finger-phalanx-proximal", offset: [0, -0.5, 1] }, { index: over, middle: over });
const s = shape(thumb.overFist);
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const g = shape(thumb.beside, { index: straight() });
const f = shape(
  { at: "index-finger-phalanx-intermediate", offset: [0.8, 0, 1] },
  { index: bend(45, 75, 30) },
  straight(),
);
const pinch = shape(
  { at: "middle-finger-tip", offset: [0, 0, 0.8] },
  { index: bend(50, 50, 35), middle: bend(58, 55, 35) },
);
const ring = shape({ at: "index-finger-tip", offset: [0, 0, 0.8] }, { index: bend(45, 60, 35) });
const folded = shape(thumb.out, {}, bend(80, 15, 10));

/** A pose in front of the chest, `offset` in cm [in, up, front]. */
const front = (
  touch: JointName,
  hand: HandShape,
  palm: HandPose["palm"],
  fingers: HandPose["fingers"],
  offset: Offset,
) => on("chest", touch, hand, palm, fingers, offset);

/** The same pose at each of the offsets, one after the other. */
const path = (gloss: string, pose: HandPose, ...offsets: Offset[]) =>
  moving(word(gloss, pose), ...offsets.map((offset) => ({ offset })));

/** Both hands tapping each other at the midline; `touch` is the contact joint. */
const knock = (
  gloss: string,
  touch: JointName,
  hand: HandShape,
  palm: HandPose["palm"],
  fingers: HandPose["fingers"],
) => {
  const near: Offset = [-1, 3, 17];
  const apart: Offset = [-4, 3, 17];
  return both(path(gloss, front(touch, hand, palm, fingers, apart), near, apart, near));
};

/** Both hands start touching and swing down and away from each other. */
const part = (gloss: string, start: HandPose, end: Partial<Keyframe> = {}) =>
  both(moving(word(gloss, start), { offset: [-6, 2, 21], ms: 250 }, { ...end, offset: [-10, -7, 18], ms: 250 }));

// The feminine forms add "slide the index down the cheek" (the MUJER movement).
const cheek = on("cheek", "index-finger-tip", shapes.one, "in", ["up", "in"], [-0.5, 0, 0]);
const feminine = (gloss: string, sign: Sign): Sign => ({
  ...sign,
  gloss,
  trail: undefined,
  frames: [...sign.frames, { ...cheek, ms: 450 }, { ...cheek, offset: [-0.5, -5, 1], ms: 450 }],
});

// p. 197: open hand, fingers bend down.
const adios = moving(
  word("ADIÓS", { shape: shapes.flat, palm: "front", fingers: "up", offset: [-3, 8, 0] }),
  { shape: folded },
  { shape: shapes.flat },
  { shape: folded },
  { shape: shapes.flat },
);

// p. 208: palms joined, moving forward and back together.
const palms = front("middle-finger-phalanx-proximal", shapes.flat, "in", ["up", "front"], [-1, 2, 13]);
const favor = both(path("FAVOR", palms, [-1, 2, 22], [-1, 2, 13], [-1, 2, 22], [-1, 2, 13]));

// p. 137: palm over palm in a cradle, swaying side to side.
const cradle = (x: number): Keyframe => ({
  ...front("middle-finger-metacarpal", shapes.flat, "up", "in", [x, -3, 17]),
  other: front("middle-finger-metacarpal", shapes.flat, "up", ["in", "front"], [-x, -6, 17]),
  ms: 350,
});
const bebe: Sign = { gloss: "BEBÉ", frames: [cradle(0), cradle(7), cradle(-7), cradle(7), cradle(0)] };

// p. 150: thumb, index and middle joined, tapping the chin.
const chin = front("middle-finger-tip", pinch, ["self", "in"], ["up", "in"], [0, 0, 0]);
const boy = path(
  "NIÑO",
  { ...chin, at: { place: "chin", touch: "middle-finger-tip" }, offset: [0, -3, 3] },
  [0, -3, 0.8],
  [0, -3, 3],
  [0, -3, 0.8],
);

// p. 146: open hand on the heart, moves down the chest closing into a bud.
const heart = front("middle-finger-phalanx-proximal", shapes.spread, "self", ["in", "up"], [7, 7, 4]);
const son = moving(word("HIJO", heart), { shape: shapes.o, offset: [-1, -6, 6], ms: 500 });

// p. 145: index fingers side by side, sliding forward and back in turns.
const rail = (z: number): Keyframe => ({
  ...front("index-finger-phalanx-intermediate", shapes.one, "down", "front", [-1, 3, 20 + z]),
  other: front("index-finger-phalanx-intermediate", shapes.one, "down", "front", [-1, 3, 20 - z]),
});
const brother: Sign = { gloss: "HERMANO", frames: [rail(0), rail(4), rail(-4), rail(4), rail(-4)] };

// p. 135: A hand taps the other fist with its little-finger side.
const stack = (y: number): Keyframe => ({
  ...front("pinky-finger-phalanx-proximal", a, "in", "front", [0, 3 + y, 18]),
  other: front("index-finger-phalanx-proximal", shapes.fist, "in", ["in", "front"], [0, 2, 18]),
});
const grandpa: Sign = { gloss: "ABUELO", frames: [stack(4), stack(0), stack(4), stack(0)] };

// p. 156: two T hands tapping on the index sides.
const uncle = knock("TÍO", "index-finger-phalanx-proximal", t, "down", "front");
// p. 153: two P hands tapping on the backs of the thumbs.
const cousin = knock("PRIMO", "thumb-phalanx-distal", shapes.k, "down", ["front", "front", "down"]);
// p. 150: two N hands, index sides together, tapping.
const grandson = knock("NIETO", "index-finger-phalanx-proximal", n, "down", ["front", "in"]);
// p. 154: two S hands tapping thumb against thumb.
const nephew = knock("SOBRINO", "thumb-phalanx-distal", s, "down", "front");

// p. 150: index and thumb tips touching, rocking side to side.
const beau = word("NOVIO", { shape: ring, palm: "in", fingers: "up", offset: [-2, 8, 0] });
const boyfriend = moving(
  beau,
  { fingers: ["up", "up", "in"] },
  { fingers: ["up", "up", "out"] },
  { fingers: ["up", "up", "in"] },
  { fingers: ["up", "up", "out"] },
);

// p. 136: one palm on the back of the other hand, patting.
const pat = (y: number): Keyframe => ({
  ...front("middle-finger-metacarpal", shapes.flat, "down", ["in", "in", "down"], [1, 2 + y, 18]),
  other: front("middle-finger-metacarpal", shapes.flat, "down", ["in", "front"], [1, 0, 17]),
  ms: 160,
});
const friend: Sign = { gloss: "AMIGO", frames: [pat(2), pat(0), pat(2), pat(0)] };

// p. 155: two S hands joined at the little fingers, arcing down and apart.
const fatherInLaw = part("SUEGRO", front("pinky-finger-phalanx-proximal", s, "self", ["up", "in"], [-1, 4, 18]));
// p. 142: two C hands, palms to self and touching, arcing down and apart.
const brotherInLaw = part("CUÑADO", front("index-finger-tip", shapes.c, "self", "in", [-0.5, 5, 18]), {
  palm: "self",
  fingers: ["in", "down"],
});
// p. 157: two Y hands joined at the little fingers, arcing down and apart.
const sonInLaw = part("YERNO", front("pinky-finger-tip", shapes.y, "self", ["in", "up"], [-0.5, 5, 18]));
// p. 150: two N hands, fingertips together, arcing down and apart.
const daughterInLaw = part("NUERA", front("middle-finger-tip", shapes.u, "down", "in", [-0.5, 5, 18]), {
  fingers: ["in", "down", "down"],
});

// p. 144: F on the other forearm, sliding in a line to the wrist.
const arm = front("wrist", shapes.fist, "down", ["in", "front"], [3, -2, 17]);
const onArm = (x: number): Keyframe => ({
  ...front("pinky-finger-phalanx-proximal", f, "in", ["front", "in"], [x, 0, 17]),
  other: arm,
  ms: 500,
});
const family_: Sign = { gloss: "FAMILIA", frames: [onArm(-11), onArm(-2)] };

// p. 147: J hands at both sides of the chest, circling up and forward.
const side = front("thumb-phalanx-distal", shapes.i, "self", "in", [-9, 0, 7]);
const young = both(path("JOVEN", side, [-9, 3, 10], [-9, 0, 13], [-9, -3, 10], [-9, 0, 7], [-9, 3, 10], [-9, 0, 13]));

// p. 135: flat hand, palm down, moving to the side in waves.
const adult = path(
  "ADULTO",
  { shape: shapes.flat, palm: "down", fingers: "front", offset: [5, 2, 0] },
  [1, 5, 0],
  [-3, 2, 0],
  [-7, 5, 0],
  [-11, 2, 0],
);

// p. 137: fist under the chin, circling forward.
const jaw: HandPose = {
  shape: shapes.fist,
  palm: "down",
  fingers: ["in", "up"],
  at: { place: "chin", touch: "thumb-phalanx-proximal" },
  offset: [-1, -6, 2],
};
const circle: Offset[] = [
  [-1, -4, 5],
  [-1, -6, 8],
  [-1, -8, 5],
  [-1, -6, 2],
];
const elder = path("ANCIANO", jaw, ...circle, ...circle);

// p. 153: B hand, palm down, index side on the forehead, moving straight forward.
const brow: HandPose = {
  shape: shapes.flat,
  palm: "down",
  fingers: ["in", "up"],
  at: { place: "temple", touch: "index-finger-phalanx-proximal" },
  offset: [3, 2, 4],
};
const sir = drawn(moving(word("SEÑOR", brow), { offset: [-2, 2, 18], ms: 500 }));

// p. 141: two G hands facing each other, moving forward and back in turns.
const g_ = (z: number): Keyframe => ({
  ...front("wrist", g, "in", "front", [-6, 2, 12 + z]),
  other: front("wrist", g, "in", "front", [-6, 2, 12 - z]),
});
const twins: Sign = { gloss: "CUATES", frames: [g_(0), g_(4), g_(-4), g_(4), g_(-4)] };

// p. 139: C hand over the heart, patting lightly.
const love = path("CARIÑO", front("thumb-tip", shapes.c, "in", "up", [8, 3, 6]), [8, 3, 2], [8, 3, 6], [8, 3, 2]);

// Carlos Gonzalez, CC BY 3.0. https://www.youtube.com/watch?v=BYNosqX6iIs
const upright = on("chest", "index-finger-phalanx-proximal", shapes.one, "self", "up", [-4, 7, 20]);
const stepbrother = moving(
  word("HERMANASTRO", brother.frames[0]),
  { ...on("chest", "index-finger-tip", shapes.one, "down", "in", [3, 11, 21]), other: upright },
  { offset: [3, 16, 21] },
  { offset: [-9, 13, 21] },
);

export const family: Sign[] = [
  stepbrother,
  adios,
  favor,
  bebe,
  boy,
  feminine("NIÑA", boy),
  son,
  feminine("HIJA", son),
  brother,
  feminine("HERMANA", brother),
  grandpa,
  feminine("ABUELA", grandpa),
  uncle,
  feminine("TÍA", uncle),
  cousin,
  feminine("PRIMA", cousin),
  grandson,
  feminine("NIETA", grandson),
  nephew,
  feminine("SOBRINA", nephew),
  boyfriend,
  feminine("NOVIA", boyfriend),
  friend,
  feminine("AMIGA", friend),
  fatherInLaw,
  feminine("SUEGRA", fatherInLaw),
  brotherInLaw,
  feminine("CUÑADA", brotherInLaw),
  sonInLaw,
  daughterInLaw,
  family_,
  young,
  adult,
  elder,
  feminine("ANCIANA", elder),
  sir,
  feminine("SEÑORA", sir),
  twins,
  love,
];
