import type { HandPose, Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { handshapes } from "../handshapes";
import { bend, shape, shapes, straight, thumb } from "../shapes";
import { lift, move, twice } from "./motion";

// Bill Vicars, ASL University. Each key names its entry at
// https://www.lifeprint.com/asl101/pages-signs/{first letter}/{word}.htm
// Cheek contacts also checked against handspeak.com/word/2444/ and /word/2233/.
const extended = shape(thumb.side);
const food = shape({ at: "middle-finger-tip", offset: [1, -2, 2] }, {}, bend(55, 45, 30));
const run = on("chest", "thumb-tip", shapes.l, "down", "front", [-1, 1, 9]);
const flex = shape(thumb.out, { index: bend(15, 65, 25) });
const cheek = (palm: HandPose["palm"]) => on("cheek", "thumb-tip", extended, palm, "up", [-2, -2, 2]);
const beside = on("temple", "wrist", shapes.flat, "self", "up", [-10, -18, 7]);

const open = shape(thumb.out, {}, straight());
const bent = shape(thumb.out, {}, bend(75, 5, 5));
const bentIndex = shape(thumb.out, { index: bend(5, 65, 25) });
const x = shape(thumb.overFist, { index: bend(10, 80, 55) });
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const f = shape(
  { at: "index-finger-tip", offset: [0, 0, 0.8] },
  { index: bend(45, 75, 30), middle: straight(2), ring: straight(-8), pinky: straight(-18) },
);
const chin = on("chin", "middle-finger-tip", shapes.flat, "self", "up", [0, 1, 3]);
const base = on("chest", "middle-finger-phalanx-proximal", shapes.flat, "up", "in", [0, -5, 14]);
const present: HandPose = { shape: shapes.y, palm: "up", fingers: "front", offset: [6, 3, 0] };
const circle = (gloss: string, start: HandPose) =>
  move(gloss, start, [4, 0, 5], [0, -4, 5], [-4, 0, 5], [0, 4, 5], [4, 0, 5], [0, -4, 5], [-4, 0, 5], [0, 4, 5]);

// ASL University, entries by key as above. WE and LIKE also checked against
// https://www.handspeak.com/word/2364/ and https://www.handspeak.com/word/1276/.
const third = move("HE", { shape: shapes.one, palm: "down", fingers: ["out", "front"] }, [-5, 0, 6]);

export const aslWords: Record<string, Sign> = {
  me: moving(word("ME", on("chest", "index-finger-tip", shapes.one, "self", ["in", "self"], [0, 0, 5])), {
    offset: [0, 0, 1],
  }),
  yesterday: moving(word("YESTERDAY", cheek(["in", "front"])), { offset: [-4, 1, -4], ms: 350 }),
  tomorrow: moving(
    word("TOMORROW", cheek("in")),
    { offset: [-2, -1, 7], fingers: ["up", "front"] },
    { offset: [-2, -3, 13], fingers: "front" },
  ),
  past: moving(word("PAST", beside), { offset: [-15, -12, -1] }, { offset: [-17, -13, -13] }),
  will: moving(word("WILL", { ...beside, palm: "in" }), { offset: [-10, -16, 20], ms: 360 }),
  not: moving(word("NOT", on("chin", "thumb-tip", extended, "in", "up", [0, -2, 1])), { offset: [0, -2, 12] }),
  // RUN, the thumbs-touching variant. PIZZA uses the ZZA variant.
  run: both(
    moving(
      word("RUN", run),
      { shape: flex, offset: [-1, 1, 13] },
      { shape: shapes.l, offset: [-1, 1, 16] },
      { shape: flex, offset: [-1, 1, 20] },
      { shape: shapes.l, offset: [-1, 1, 23] },
    ),
  ),
  eat: moving(word("EAT", on("mouth", "middle-finger-tip", food, ["self", "in"], "up", [-2, -5, 11])), {
    offset: [0, 0, 1],
    ms: 350,
  }),
  pizza: moving(
    word("PIZZA", {
      shape: shape(thumb.overRing, { index: bend(0, 55, 15, 9), middle: bend(0, 55, 15, -9) }),
      palm: "front",
      fingers: "up",
      offset: [-4, 4, 0],
    }),
    { offset: [5, 4, 0] },
    { offset: [-4, -4, 0] },
    { offset: [5, -4, 0] },
    { shape: shape(thumb.beside) },
  ),
  go: both(
    moving(
      word("GO", { shape: shapes.one, palm: "in", fingers: "up", offset: [7, 0, -6] }),
      { fingers: ["up", "front"], offset: [7, 4, 0] },
      { fingers: "front", offset: [7, 0, 7] },
    ),
  ),
  want: both(
    moving(word("WANT", { shape: shapes.spread, palm: "up", fingers: "front", offset: [6, -5, 3] }), {
      shape: handshapes.claw5,
      offset: [6, -5, -10],
      ms: 360,
    }),
  ),
  small: both(moving(word("SMALL", { shape: shapes.flat, palm: "in", fingers: "front" }), { offset: [15, 0, 0] })),
  dog: moving(word("DOG", { shape: shapes.d, palm: "front", fingers: "up" }), {
    shape: shape(thumb.beside, { index: shapes.one.index }),
    palm: "self",
    fingers: "in",
    ms: 150,
  }),
  you: move("YOU", { shape: shapes.one, palm: "down", fingers: "front", offset: [8, 0, -3] }, [8, 0, 7]),
  we: move(
    "WE",
    on("chest", "index-finger-tip", shapes.one, "self", ["in", "self"], [-11, 7, 4]),
    [-2, 7, 11],
    [7, 7, 9],
    [12, 7, 4],
  ),
  they: move(
    "THEY",
    { shape: shapes.one, palm: "down", fingers: "front", offset: [11, 1, 1] },
    [4, 0, 6],
    [-4, 0, 6],
    [-12, 1, 1],
  ),
  he: third,
  she: { ...third, gloss: "SHE" },
  it: { ...third, gloss: "IT" },
  my: move("MY", on("chest", "middle-finger-phalanx-proximal", open, "self", ["in", "up"], [0, 3, 8]), [0, 3, 3]),
  your: move("YOUR", { shape: open, palm: "front", fingers: "up", offset: [8, 0, -3] }, [8, 0, 7]),
  // ASL University, thank-you.htm.
  thankyou: moving(
    word("THANKS", chin),
    { offset: [0, -3, 13], fingers: ["up", "front"] },
    { offset: [0, -8, 24], palm: "up", fingers: "front" },
  ),
  sorry: circle("SORRY", on("chest", "middle-finger-phalanx-proximal", shape(thumb.beside), "self", "in", [0, 4, 5])),
  yes: twice("YES", { shape: shapes.fist, palm: "down", fingers: ["front", "up"] }, { fingers: ["front", "down"] }),
  need: moving(word("NEED", { shape: x, palm: "front", fingers: "up" }), {
    fingers: "front",
    palm: "down",
    offset: [0, -5, 0],
  }),
  can: both(move("CAN", { shape: shapes.fist, palm: "down", fingers: "front", offset: [6, 6, 0] }, [6, -9, 0])),
  help: lift("HELP", extended, 0),
  drink: moving(
    word("DRINK", on("mouth", "thumb-tip", shapes.c, "in", "up", [-6, -11, 13])),
    { offset: [-3, -3, 7] },
    { offset: [-1, 0, 2], fingers: ["up", "self"] },
  ),
  hungry: move("HUNGRY", on("chest", "index-finger-tip", shapes.c, "self", "in", [4, 10, 5]), [4, -7, 5]),
  have: both(move("HAVE", on("chest", "middle-finger-tip", bent, "self", "up", [-9, 8, 12]), [-9, 8, 3])),
  like: moving(word("LIKE", on("chest", "middle-finger-phalanx-proximal", shapes.spread, "self", "in", [-2, 5, 7])), {
    shape: shape({ at: "middle-finger-tip", offset: [0, 0, 1] }, { middle: bend(50, 70, 30) }, straight()),
    offset: [-2, 5, 20],
  }),
  feel: move(
    "FEEL",
    on(
      "chest",
      "middle-finger-tip",
      shape(thumb.out, { middle: bend(65, 5, 0) }, straight()),
      "self",
      "in",
      [1, -5, 3],
    ),
    [1, 7, 3],
  ),
  happy: twice("HAPPY", on("chest", "middle-finger-phalanx-proximal", open, "self", "in", [0, -5, 5]), {
    offset: [0, 7, 6],
  }),
  now: both(move("NOW", present, [6, -5, 0])),
  today: both(twice("TODAY", present, { offset: [6, -5, 0] })),
  good: moving(word("GOOD", { ...chin, other: base }), {
    palm: "down",
    fingers: ["in", "front"],
    at: base.at,
    offset: [0, -1, 14],
    ms: 380,
  }),
  big: both(move("BIG", { shape: bentIndex, palm: "in", fingers: "up", offset: [12, 1, 0] }, [-8, 1, 0])),
  where: twice("WHERE", { shape: shapes.one, palm: "front", fingers: ["up", "out"] }, { fingers: ["up", "in"] }),
  why: moving(word("WHY", on("temple", "middle-finger-tip", shapes.spread, "self", ["in", "up"], [4, 0, 7])), {
    shape: shapes.y,
    at: undefined,
    fingers: "up",
    offset: [6, -5, 0],
    ms: 360,
  }),
  who: twice("WHO", on("chin", "thumb-tip", shapes.l, "in", "up", [-1, -1, 3]), { shape: bentIndex }),
  how: both(
    moving(
      word("HOW", {
        shape: shape(thumb.side, {}, bend(45, 30, 10)),
        palm: "down",
        fingers: "front",
        offset: [13, 1, 0],
      }),
      { palm: "in", fingers: "front", offset: [10, 0, 4] },
      { palm: "up", offset: [9, 0, 8] },
    ),
  ),
  know: move("KNOW", on("temple", "middle-finger-tip", shapes.flat, "self", ["in", "up"], [-4, 0, 11]), [1, 0, 5]),
  sleep: moving(word("SLEEP", on("temple", "wrist", shapes.spread, "self", "up", [6, -12, 16])), {
    shape: food,
    offset: [6, -21, 17],
    ms: 400,
  }),
  work: twice(
    "WORK",
    {
      ...on("chest", "middle-finger-phalanx-proximal", shapes.fist, "down", ["front", "in"], [0, 8, 16]),
      other: on("chest", "wrist", shapes.fist, "down", "in", [0, -3, 16]),
    },
    { offset: [0, 3, 16] },
  ),
  play: both(
    twice(
      "PLAY",
      { shape: shapes.y, palm: "self", fingers: "up", offset: [3, 0, 0] },
      { palm: "in", fingers: ["up", "out"] },
    ),
  ),
  school: twice(
    "SCHOOL",
    {
      ...on("chest", "middle-finger-phalanx-proximal", shapes.flat, "down", ["in", "front"], [0, 6, 14]),
      other: base,
    },
    { offset: [0, -1, 14] },
  ),
  name: twice(
    "NAME",
    {
      ...on("chest", "index-finger-phalanx-intermediate", shapes.u, "down", ["in", "front"], [0, 5, 16]),
      other: on("chest", "index-finger-phalanx-intermediate", shapes.u, "down", ["in", "front"], [0, -3, 16]),
    },
    { offset: [0, -1, 16] },
  ),
  with: both(move("WITH", { shape: shape(thumb.beside), palm: "in", fingers: "front", offset: [5, 0, 0] }, [15, 0, 0])),
  meet: both(move("MEET", { shape: shapes.one, palm: "in", fingers: "up", offset: [3, 0, 0] }, [15, 0, 0])),
  nice: move(
    "NICE",
    { ...on("chest", "middle-finger-phalanx-proximal", shapes.flat, "down", "in", [-8, -1, 14]), other: base },
    [7, -1, 14],
  ),
  family: both(
    moving(
      word("FAMILY", { shape: f, palm: "front", fingers: "up", offset: [12, 0, -6] }),
      { palm: "in", offset: [0, 0, 2] },
      { palm: "self", offset: [12, 0, 13] },
    ),
  ),

  time: twice(
    "TIME",
    {
      ...on("chest", "index-finger-tip", shapes.one, "down", ["down", "in", "in", "in"], [5, 4, 16]),
      other: on("chest", "wrist", shapes.fist, "down", "in", [-5, -5, 16]),
    },
    { offset: [5, -1, 16] },
  ),
  morning: moving(
    word("MORNING", {
      ...on("chest", "wrist", shapes.flat, "up", ["in", "in", "in", "down"], [-7, -4, 16]),
      other: on("chest", "middle-finger-tip", shapes.flat, "down", "in", [7, -7, 16]),
    }),
    { fingers: "in" },
    { fingers: ["in", "up"] },
  ),
  love: moving(
    word("LOVE", {
      ...on("chest", "wrist", shapes.fist, "self", ["in", "up"], [-11, -3, 12]),
      other: on("chest", "wrist", shapes.fist, "self", ["in", "up"], [-11, -3, 6]),
    }),
    { offset: [5, 4, 13], other: on("chest", "wrist", shapes.fist, "self", ["in", "up"], [5, 4, 5]) },
  ),
  friend: moving(
    word("FRIEND", {
      ...on("chest", "index-finger-phalanx-intermediate", x, "down", "in", [0, 3, 15]),
      other: on("chest", "index-finger-phalanx-intermediate", x, "up", "in", [0, 0, 15]),
    }),
    {
      palm: "in",
      fingers: "front",
      offset: [-12, 0, 17],
      other: on("chest", "index-finger-phalanx-intermediate", x, "in", "front", [-12, 0, 17]),
    },
    {
      palm: "up",
      offset: [0, 0, 15],
      fingers: "in",
      other: on("chest", "index-finger-phalanx-intermediate", x, "down", "in", [0, 3, 15]),
    },
  ),

  // Baby Sign Language ASL dictionary, https://babysignlanguage.com/dictionary/{word}/
  hello: moving(word("HELLO", on("temple", "index-finger-tip", shapes.flat, "front", ["in", "up"], [-1, 1, 6])), {
    offset: [-12, 6, 13],
    fingers: "up",
  }),
  goodbye: twice("GOODBYE", { shape: open, palm: "front", fingers: "up", offset: [0, 7, 0] }, { shape: bent }),
  please: circle("PLEASE", on("chest", "middle-finger-phalanx-proximal", open, "self", "in", [0, 4, 5])),
  water: twice("WATER", on("chin", "index-finger-tip", shapes.w, "in", "up", [-1, 0, 5]), { offset: [-1, 0, 1.5] }),
  mother: twice("MOTHER", on("chin", "thumb-tip", shapes.spread, "in", "up", [-1, 0, 2]), { offset: [-1, 0, 6] }),
  father: twice("FATHER", on("forehead", "thumb-tip", shapes.spread, "in", "up", [-1, 0, 2]), { offset: [-1, 0, 6] }),
  house: both(
    moving(
      word("HOUSE", on("chest", "middle-finger-tip", shapes.flat, ["in", "down"], ["up", "in"], [-0.5, 9, 14])),
      {
        offset: [-9, 3, 14],
        palm: "in",
        fingers: "front",
        ms: 240,
      },
      {
        offset: [-9, -6, 14],
        palm: "in",
        fingers: "front",
        ms: 240,
      },
    ),
  ),
  book: both(
    moving(
      word("BOOK", on("chest", "pinky-finger-phalanx-proximal", shapes.flat, "in", ["front", "up"], [-0.8, 0, 15])),
      { palm: ["up", "self"], ms: 340 },
      { palm: "in", ms: 260 },
      { palm: ["up", "self"], ms: 340 },
    ),
  ),
  what: both(
    twice("WHAT", { shape: shapes.spread, palm: "up", fingers: "front", offset: [1, 0, 0] }, { offset: [7, 0, 0] }),
  ),
  no: twice(
    "NO",
    { shape: shape(thumb.out, { index: straight(), middle: straight() }), palm: "down", fingers: "front" },
    {
      shape: shape(
        { at: "index-finger-tip", offset: [1, -2, 2] },
        { index: bend(50, 40, 30), middle: bend(50, 40, 30) },
      ),
    },
  ),
  more: both(twice("MORE", on("chest", "middle-finger-tip", food, "self", "in", [-7, 1, 15]), { offset: [-1, 1, 15] })),
  bathroom: twice("BATHROOM", { shape: t, palm: "front", fingers: ["up", "out"] }, { fingers: ["up", "in"] }),
};
