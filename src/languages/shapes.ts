import type { Finger, HandShape, ThumbTarget } from "../core/types";

export const straight = (spread = 0): Finger => ({ mcp: 0, pip: 0, dip: 0, spread });
export const bend = (mcp: number, pip: number, dip: number, spread = 0): Finger => ({ mcp, pip, dip, spread });

/** Folded into a fist. */
export const fist = bend(85, 100, 65);
/** "Garra": knuckle mostly open, last two joints hooked. */
export const claw = bend(10, 70, 55);
/** The curve of a C. */
export const curved = bend(30, 40, 30);
/** Nails showing, fingertips on the upper palm. */
export const nails = bend(45, 105, 70);

/** Shape from a base finger pose plus the fingers that differ. */
export const shape = (thumb: ThumbTarget, fingers: Partial<Omit<HandShape, "thumb">> = {}, rest = fist): HandShape => ({
  index: rest,
  middle: rest,
  ring: rest,
  pinky: rest,
  ...fingers,
  thumb,
});

export const thumb = {
  /** stretched away from the hand */
  out: { at: "index-finger-phalanx-proximal", offset: [6.5, -1, 0.5] },
  /** stretched sideways from a fist */
  side: { at: "index-finger-phalanx-proximal", offset: [5.5, -0.5, 1] },
  /** straight up alongside a closed hand */
  beside: { at: "index-finger-phalanx-proximal", offset: [2.5, 2, 0.5] },
  /** folded flat across the palm */
  across: { at: "ring-finger-metacarpal", offset: [0, 4.5, 2] },
  /** over the curled fingers */
  overFist: { at: "middle-finger-phalanx-intermediate", offset: [0.5, -0.5, 1.6] },
  /** over ring and little when index and middle are raised */
  overRing: { at: "ring-finger-phalanx-intermediate", offset: [0.5, -0.5, 1.6] },
  /** pad wedged between index and middle */
  between: { at: "index-finger-phalanx-intermediate", offset: [-1.2, -0.5, 0.6] },
  /** pad against the raised index and middle */
  onMiddle: { at: "middle-finger-phalanx-proximal", offset: [1, 1.5, 1.2] },
} satisfies Record<string, ThumbTarget>;

/** Fingers reused across alphabets. */
export const shapes = {
  fist: shape(thumb.overFist),
  spread: shape(thumb.out, { index: straight(12), middle: straight(2), ring: straight(-9), pinky: straight(-20) }),
  flat: shape(thumb.across, {}, straight()),
  c: shape({ at: "index-finger-tip", offset: [1, -5.5, 2] }, {}, curved),
  o: shape(
    { at: "index-finger-tip", offset: [0, 0, 0.8] },
    { index: bend(50, 50, 35), middle: bend(58, 55, 35), ring: bend(65, 60, 40), pinky: bend(72, 60, 40) },
  ),
  d: shape({ at: "middle-finger-tip", offset: [0, 0, 0.6] }, { index: straight() }, bend(60, 60, 35)),
  l: shape(thumb.out, { index: straight() }),
  i: shape(thumb.overFist, { pinky: straight(-5) }),
  y: shape(thumb.out, { pinky: straight(-18) }),
  one: shape(thumb.overFist, { index: straight() }),
  u: shape(thumb.overRing, { index: straight(-1), middle: straight(3) }),
  v: shape(thumb.overRing, { index: straight(10), middle: straight(-8) }),
  w: shape(
    { at: "pinky-finger-phalanx-intermediate", offset: [0, 0, 1.4] },
    {
      index: straight(11),
      middle: straight(),
      ring: straight(-12),
    },
  ),
  r: shape(thumb.overRing, { index: bend(0, 0, 0, -11), middle: bend(16, 4, 2, 13) }),
  k: shape(thumb.onMiddle, { index: straight(8), middle: bend(45, 0, 0, -3) }),
  claw: shape({ at: "index-finger-tip", offset: [1.3, -2.8, 2] }, { index: claw }),
} satisfies Record<string, HandShape>;
