import type { HandPose, Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { bend, shape, shapes, thumb } from "../shapes";

// Bill Vicars, ASL University. Each key names its entry at
// https://www.lifeprint.com/asl101/pages-signs/{first letter}/{word}.htm
// Cheek contacts also checked against handspeak.com/word/2444/ and /word/2233/.
const extended = shape(thumb.side);
const food = shape({ at: "middle-finger-tip", offset: [1, -2, 2] }, {}, bend(55, 45, 30));
const run = on("chest", "thumb-tip", shapes.l, "down", "front", [-1, 1, 9]);
const flex = shape(thumb.out, { index: bend(15, 65, 25) });
const cheek = (palm: HandPose["palm"]) => on("cheek", "thumb-tip", extended, palm, "up", [-2, -2, 2]);
const beside = on("temple", "wrist", shapes.flat, "self", "up", [-10, -18, 7]);

export const aslWords: Record<string, Sign> = {
  me: moving(word("ME", on("chest", "index-finger-tip", shapes.one, "self", ["in", "self"], [0, 0, 5])),
    { offset: [0, 0, 1] }),
  yesterday: moving(word("YESTERDAY", cheek(["in", "front"])), { offset: [-4, 1, -4], ms: 350 }),
  tomorrow: moving(word("TOMORROW", cheek("in")), { offset: [-2, -1, 7], fingers: ["up", "front"] },
    { offset: [-2, -3, 13], fingers: "front" }),
  past: moving(word("PAST", beside), { offset: [-15, -12, -1] }, { offset: [-17, -13, -13] }),
  will: moving(word("WILL", { ...beside, palm: "in" }), { offset: [-10, -16, 20], ms: 360 }),
  not: moving(word("NOT", on("chin", "thumb-tip", extended, "in", "up", [0, -2, 1])),
    { offset: [0, -2, 12] }),
  // RUN, the thumbs-touching variant. PIZZA uses the ZZA variant.
  run: both(moving(word("RUN", run),
    { shape: flex, offset: [-1, 1, 13] }, { shape: shapes.l, offset: [-1, 1, 16] },
    { shape: flex, offset: [-1, 1, 20] }, { shape: shapes.l, offset: [-1, 1, 23] })),
  eat: moving(word("EAT", on("mouth", "middle-finger-tip", food, ["self", "in"], "up", [-2, -5, 11])),
    { offset: [0, 0, 1], ms: 350 }),
  pizza: moving(word("PIZZA", { shape: shape(thumb.overRing, { index: bend(0, 55, 15, 9), middle: bend(0, 55, 15, -9) }),
    palm: "front", fingers: "up", offset: [-4, 4, 0] }),
    { offset: [5, 4, 0] }, { offset: [-4, -4, 0] }, { offset: [5, -4, 0] }, { shape: shape(thumb.beside) }),
  go: both(moving(word("GO", { shape: shapes.one, palm: "in", fingers: "up", offset: [7, 0, -6] }),
    { fingers: ["up", "front"], offset: [7, 4, 0] }, { fingers: "front", offset: [7, 0, 7] })),
  want: both(moving(word("WANT", { shape: shapes.spread, palm: "up", fingers: "front", offset: [6, -5, 3] }),
    { shape: shapes.claw, offset: [6, -5, -10], ms: 360 })),
  small: both(moving(word("SMALL", { shape: shapes.flat, palm: "in", fingers: "front" }),
    { offset: [15, 0, 0] })),
  dog: moving(word("DOG", { shape: shapes.d, palm: "front", fingers: "up" }),
    { shape: shape(thumb.beside, { index: shapes.one.index }), palm: "self", fingers: "in", ms: 150 }),
};
