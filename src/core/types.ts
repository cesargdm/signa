export type FingerName = "index" | "middle" | "ring" | "pinky";

/** Flexion in degrees per joint; spread > 0 leans toward the thumb. */
export type Finger = { mcp: number; pip: number; dip: number; spread?: number };

export type JointName =
  | "wrist"
  | `thumb-${"metacarpal" | "phalanx-proximal" | "phalanx-distal" | "tip"}`
  | `${FingerName}-finger-${"metacarpal" | "phalanx-proximal" | "phalanx-intermediate" | "phalanx-distal" | "tip"}`;

/** The thumb tip reaches for a joint of the posed hand, offset in cm along [thumb side, finger direction, palm normal]. */
export type ThumbTarget = { at: JointName; offset: [t: number, f: number, p: number] };

export type HandShape = Record<FingerName, Finger> & { thumb: ThumbTarget };

/** From the signer's point of view; "in" is toward the body midline, "front" toward the viewer. */
export type Direction = "up" | "down" | "front" | "self" | "in" | "out";

/** A single direction, or a blend of them for diagonals. */
export type Aim = Direction | Direction[];

/** Where on or around the signer. The non-dominant hand uses the mirrored place. */
export type Place =
  | "space"
  | "forehead"
  | "temple"
  | "eye"
  | "ear"
  | "nose"
  | "cheek"
  | "mouth"
  | "chin"
  | "neck"
  | "shoulder"
  | "chest"
  | "rest";

export type HandPose = {
  shape: HandShape;
  palm: Aim;
  fingers: Aim;
  /** Body contact: the `touch` joint goes to the place. Without it the hand sits in signing space. */
  at?: { place: Place; touch: JointName };
  /** cm, [in, up, front] */
  offset?: [number, number, number];
};

export type Keyframe = HandPose & {
  /** The non-dominant hand, described as if it were the dominant one and then mirrored. */
  other?: HandPose;
  /** ms spent travelling into this frame */
  ms?: number;
  /** Optional explicit ms to hold at this frame (overrides default interior hold of 0). */
  hold?: number;
};

/** A static sign is one frame; movement is more frames. */
export type Sign = {
  gloss: string;
  frames: [Keyframe, ...Keyframe[]];
  /** Fingertip whose path is drawn while the sign moves. */
  trail?: JointName;
  /** Degrees to turn the signer so depth movement can be seen. */
  view?: number;
};

export type SignLanguage = {
  id: string;
  name: string;
  locale: string;
  letters: Record<string, Sign>;
  /** Whole-word signs, keyed by normalized written form. */
  words: Record<string, Sign>;
};
