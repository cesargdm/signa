// Compact phonological sign decoder shared by cited LSM and ASL lexicons.
import type { Aim, Direction, HandPose, JointName, Keyframe, Place, Sign } from "../core/types";
import { aim } from "../core/rig";
import { normalize } from "../core/translate";
import { both, moving, on, word } from "./build";
import { handshapes, type ShapeId } from "./handshapes";

type Cm = [number, number, number];

export type LocId =
  | "space"
  | "spaceHigh"
  | "spaceLow"
  | "spaceSide"
  | "headTop"
  | "forehead"
  | "temple"
  | "eye"
  | "ear"
  | "cheek"
  | "nose"
  | "mouth"
  | "upperLip"
  | "chin"
  | "underChin"
  | "neck"
  | "headAway"
  | "shoulder"
  | "clavicle"
  | "chest"
  | "heart"
  | "torsoMid"
  | "torsoBottom"
  | "waist"
  | "hips"
  | "bodyAway"
  | "upperArm"
  | "forearm"
  | "wrist"
  | "elbow"
  | "palm"
  | "palmBack"
  | "fingerTip"
  | "fingerRadial"
  | "fingerUlnar"
  | "fingerBack"
  | "fingerFront"
  | "handAway"
  | "inFist";

export type SymId = "one" | "sym" | "alt" | "base" | "contact";

export type MovId =
  | "still"
  | "tap"
  | "down"
  | "up"
  | "front"
  | "back"
  | "out"
  | "in"
  | "apart"
  | "together"
  | "arc"
  | "arcDown"
  | "arcUp"
  | "circle"
  | "circleFront"
  | "shake"
  | "twist"
  | "nod"
  | "vibrate"
  | "wave"
  | "zigzag"
  | "cross"
  | "rub"
  | "slide"
  | "open"
  | "close"
  | "wiggle";

export type MorphemeSpec = {
  s: ShapeId;
  es?: ShapeId;
  l: LocId;
  el?: LocId;
  p: Aim;
  ep?: Aim;
  f: Aim;
  ef?: Aim;
  y: SymId;
  m: MovId;
  r?: boolean;
  os?: ShapeId;
  op?: Aim;
  of?: Aim;
};

export type SignSpec = MorphemeSpec & {
  g: string;
  /** Source citation (page, dictionary entry code, or ASL-LEX EntryID/Code). */
  c: string;
  m2?: MorphemeSpec;
};

const MID: JointName = "middle-finger-phalanx-proximal";
const TIP: JointName = "index-finger-tip";
const MTIP: JointName = "middle-finger-tip";

type Anchor = { place?: Place; touch?: JointName; offset: Cm };

// All anchors stay within arm reach and clear of the head/torso ellipsoids.
const ANCHORS: Record<LocId, Anchor> = {
  space: { offset: [0, 0, 0] },
  spaceHigh: { offset: [-2, 10, 0] },
  spaceLow: { offset: [0, -8, 0] },
  spaceSide: { offset: [-8, 0, 0] },
  headTop: { place: "forehead", touch: MTIP, offset: [-2, 5.5, 1.5] },
  forehead: { place: "forehead", touch: TIP, offset: [-2, 0, 1.5] },
  temple: { place: "temple", touch: TIP, offset: [0.5, 1, 5] },
  eye: { place: "eye", touch: TIP, offset: [0, 0, 2.5] },
  ear: { place: "ear", touch: TIP, offset: [-1, 0, 5.5] },
  cheek: { place: "cheek", touch: MTIP, offset: [-0.5, 0, 5.5] },
  nose: { place: "nose", touch: TIP, offset: [0, 0, 1.5] },
  mouth: { place: "mouth", touch: TIP, offset: [0, 0, 1.5] },
  upperLip: { place: "mouth", touch: TIP, offset: [0, 1.8, 1.5] },
  chin: { place: "chin", touch: TIP, offset: [0, 0, 1.5] },
  underChin: { place: "chin", touch: MTIP, offset: [0, -2.5, 1.5] },
  neck: { place: "neck", touch: MTIP, offset: [-1, 0, 4.5] },
  headAway: { place: "temple", touch: MID, offset: [-5, 0, 7] },
  shoulder: { place: "shoulder", touch: MTIP, offset: [8, -1, 14] },
  clavicle: { place: "shoulder", touch: MTIP, offset: [8, -2, 7] },
  chest: { place: "chest", touch: MID, offset: [-2, 2, 4] },
  heart: { place: "chest", touch: MID, offset: [6, 3, 4] },
  torsoMid: { place: "chest", touch: MID, offset: [-2, -6, 5] },
  torsoBottom: { place: "chest", touch: MID, offset: [-2, -13, 5] },
  waist: { place: "chest", touch: MID, offset: [-5, -16, 6] },
  hips: { place: "chest", touch: MID, offset: [-11, -17, 6] },
  bodyAway: { place: "chest", touch: MID, offset: [-6, 0, 15] },
  upperArm: { place: "chest", touch: MTIP, offset: [11, 2, 9] },
  forearm: { place: "chest", touch: MTIP, offset: [3, -1, 16] },
  wrist: { place: "chest", touch: TIP, offset: [1, -1, 16] },
  elbow: { place: "chest", touch: MTIP, offset: [5, -5, 11] },
  palm: { place: "chest", touch: MTIP, offset: [0, 0, 17] },
  palmBack: { place: "chest", touch: MTIP, offset: [0, 1.5, 16] },
  fingerTip: { place: "chest", touch: TIP, offset: [0, 2, 18] },
  fingerRadial: { place: "chest", touch: TIP, offset: [0, 1, 17] },
  fingerUlnar: { place: "chest", touch: "pinky-finger-phalanx-proximal", offset: [0, 1, 17] },
  fingerBack: { place: "chest", touch: TIP, offset: [0, 1.5, 17] },
  fingerFront: { place: "chest", touch: TIP, offset: [0, 0, 19] },
  handAway: { place: "chest", touch: MID, offset: [-4, 4, 17] },
  inFist: { place: "chest", touch: TIP, offset: [0, 1.5, 17] },
};

const HAND_BASE_LOCS = new Set<LocId>([
  "palm",
  "palmBack",
  "fingerTip",
  "fingerRadial",
  "fingerUlnar",
  "fingerBack",
  "fingerFront",
  "handAway",
  "inFist",
  "wrist",
  "forearm",
  "upperArm",
  "elbow",
]);

function nonCollinear(candidate: Aim, fixed: Aim, fallbacks: Direction[]): Aim {
  const f = aim(fixed);
  if (Math.abs(aim(candidate).dot(f)) < 0.9) return candidate;
  for (const fb of fallbacks) if (Math.abs(aim(fb).dot(f)) < 0.9) return fb;
  return candidate;
}

function basePose(spec: MorphemeSpec): HandPose {
  const anchor = ANCHORS[spec.l];
  const sh = handshapes[spec.s];
  const f = spec.f;
  const p = nonCollinear(spec.p, f, ["front", "self", "in", "up", "down"]);
  // For two-handed symmetrical signs in space, shift slightly inward toward midline when needed.
  const [ax, ay, az] = anchor.offset;
  const offset: Cm =
    spec.y === "contact" && !anchor.place
      ? [15, ay, az]
      : spec.y === "sym" && !anchor.place
        ? [5, ay, az]
        : [ax, ay, az];
  return anchor.place ? on(anchor.place, anchor.touch!, sh, p, f, offset) : { shape: sh, palm: p, fingers: f, offset };
}

function nonDominantBase(spec: MorphemeSpec): HandPose {
  const sh = handshapes[spec.os ?? "b"];
  const palm: Aim =
    spec.op ??
    (spec.l === "palm" || spec.l === "fingerFront"
      ? "up"
      : spec.l === "palmBack" || spec.l === "wrist" || spec.l === "forearm" || spec.l === "fingerBack"
        ? "down"
        : "in");
  const fingers: Aim = spec.of ?? ["in", "front"];
  const y = spec.l === "wrist" || spec.l === "forearm" ? -4 : -2;
  return on("chest", MID, sh, palm, fingers, [0, y, 16]);
}

function shift([x, y, z]: Cm, [dx, dy, dz]: Cm): Cm {
  return [x + dx, y + dy, z + dz];
}

function endAim(fallback: Aim, override?: Aim): Aim {
  return override ?? fallback;
}

function buildMorpheme(gloss: string, spec: MorphemeSpec): Sign {
  const start = basePose(spec);
  const home = start.offset ?? [0, 0, 0];
  const endShape = spec.es ? handshapes[spec.es] : undefined;
  const reps = spec.r ? 2 : 1;

  // Build single-hand frames first, then apply two-handed symmetry/base.
  const makeSteps = (): Partial<Keyframe>[] => {
    const withEnd = (extra: Partial<Keyframe>): Partial<Keyframe> => {
      const f = endAim(start.fingers, extra.fingers ?? spec.ef);
      const rawP = extra.palm ?? spec.ep;
      const p = rawP ? nonCollinear(rawP, f, ["up", "down", "front", "self", "in"]) : undefined;
      return {
        ...(endShape ? { shape: endShape } : {}),
        ...(p ? { palm: p } : {}),
        ...(spec.ef ? { fingers: spec.ef } : {}),
        ...extra,
        ...(p ? { palm: p } : {}),
      };
    };

    const repeatPair = (a: Partial<Keyframe>, b: Partial<Keyframe>, n = reps) =>
      Array.from({ length: n }, () => [a, b]).flat();

    const rawSteps = (): Partial<Keyframe>[] => {
      switch (spec.m) {
        case "still":
          if (endShape || spec.ep || spec.ef) return [withEnd({ ms: 340 })];
          return [];
        case "tap": {
          const lift: Cm = HAND_BASE_LOCS.has(spec.l)
            ? [0, 4, 1]
            : spec.l === "ear" || spec.l === "temple" || spec.l === "cheek"
              ? [-3, 1, 2.5]
              : [0, 1.5, 4];
          return repeatPair({ offset: shift(home, lift), ms: 160 }, withEnd({ offset: home, ms: 160 }), 2);
        }
        case "down":
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [0, -7, 0]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [0, -9, 0]), ms: 340 })];
        case "up":
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [0, 7, 0]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [0, 9, 0]), ms: 340 })];
        case "front":
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [0, 0, 7]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [0, 0, 9]), ms: 340 })];
        case "back": {
          const dz = start.at ? -2.5 : -6;
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [0, 0, dz]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [0, 0, dz]), ms: 340 })];
        }
        case "out":
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [-7, 0, 0]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [-9, 0, 0]), ms: 340 })];
        case "in":
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [6, 0, 0]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [8, 0, 0]), ms: 340 })];
        case "apart":
          return [withEnd({ offset: shift(home, [-9, 0, 0]), ms: 360 })];
        case "together":
          return repeatPair(withEnd({ offset: shift(home, [5, 0, 0]), ms: 180 }), { offset: home, ms: 180 }, reps);
        case "arc":
          return [{ offset: shift(home, [-4, 5, 3]), ms: 200 }, withEnd({ offset: shift(home, [-8, 0, 3]), ms: 220 })];
        case "arcDown":
          return [
            { offset: shift(home, [-4, -4, 4]), ms: 200 },
            withEnd({ offset: shift(home, [-8, -8, 2]), ms: 220 }),
          ];
        case "arcUp":
          return [{ offset: shift(home, [-3, 4, 4]), ms: 200 }, withEnd({ offset: shift(home, [-6, 8, 2]), ms: 220 })];
        case "circle":
          return [
            { offset: shift(home, [3, 3, 0]), ms: 160 },
            { offset: shift(home, [0, 6, 0]), ms: 160 },
            { offset: shift(home, [-3, 3, 0]), ms: 160 },
            withEnd({ offset: home, ms: 160 }),
          ];
        case "circleFront":
          return [
            { offset: shift(home, [0, 3, 3]), ms: 160 },
            { offset: shift(home, [0, 0, 6]), ms: 160 },
            { offset: shift(home, [0, -3, 3]), ms: 160 },
            withEnd({ offset: home, ms: 160 }),
          ];
        case "shake":
          return repeatPair(
            { offset: shift(home, [-3, 0, 0]), ms: 130 },
            { offset: shift(home, [3, 0, 0]), ms: 130 },
            2,
          );
        case "twist": {
          const preferred: Aim =
            spec.ep ??
            (start.palm === "front"
              ? "self"
              : start.palm === "self"
                ? "front"
                : start.palm === "up"
                  ? "down"
                  : start.palm === "down"
                    ? "up"
                    : "down");
          const fallbacks = (["down", "up", "out", "in", "front", "self"] as Direction[]).filter(
            (d) => d !== start.palm,
          );
          const p1 = nonCollinear(preferred, start.fingers, fallbacks);
          return spec.r
            ? repeatPair({ palm: p1, ms: 200 }, { palm: start.palm, ms: 200 }, 2)
            : [withEnd({ palm: p1, ms: 320 })];
        }
        case "nod": {
          const preferred: Aim = spec.ef ?? (start.fingers === "up" ? ["up", "front"] : ["front", "down"]);
          const fallbacks = (["up", "down", "front", "in"] as Direction[]).filter((d) => d !== start.fingers);
          const f1 = nonCollinear(preferred, start.palm, fallbacks);
          return repeatPair({ fingers: f1, ms: 180 }, { fingers: start.fingers, ms: 180 }, 2);
        }
        case "vibrate":
          return repeatPair(
            { offset: shift(home, [-1.2, 0.8, 0.8]), ms: 100 },
            { offset: shift(home, [1.2, -0.8, 0]), ms: 100 },
            3,
          );
        case "wave":
          return [
            { offset: shift(home, [-3, 3, 2]), ms: 180 },
            { offset: shift(home, [-6, -2, 4]), ms: 180 },
            withEnd({ offset: shift(home, [-9, 3, 6]), ms: 180 }),
          ];
        case "zigzag":
          return [
            { offset: shift(home, [-5, -2, 0]), ms: 170 },
            { offset: shift(home, [1, -5, 0]), ms: 170 },
            withEnd({ offset: shift(home, [-5, -8, 0]), ms: 170 }),
          ];
        case "cross":
          return [
            { offset: shift(home, [-5, -5, 0]), ms: 200 },
            { offset: shift(home, [-5, 0, 0]), ms: 180 },
            withEnd({ offset: shift(home, [0, -5, 0]), ms: 200 }),
          ];
        case "rub":
          return repeatPair(
            { offset: shift(home, [2, 0, 3]), ms: 170 },
            { offset: shift(home, [-2, 0, -1]), ms: 170 },
            2,
          );
        case "slide":
          return spec.r
            ? repeatPair(withEnd({ offset: shift(home, [-4, 0, 4]), ms: 200 }), { offset: home, ms: 200 }, 2)
            : [withEnd({ offset: shift(home, [-4, 0, 5]), ms: 340 })];
        case "open": {
          const opened = endShape ?? handshapes["5"];
          return spec.r
            ? repeatPair({ shape: opened, ms: 220 }, { shape: start.shape, ms: 220 }, 2)
            : [{ shape: opened, ms: 320 }];
        }
        case "close": {
          const closed = endShape ?? handshapes.s;
          return spec.r
            ? repeatPair({ shape: closed, ms: 220 }, { shape: start.shape, ms: 220 }, 2)
            : [{ shape: closed, ms: 320 }];
        }
        case "wiggle": {
          if (!endShape && (spec.s === "5" || spec.s === "open_b" || spec.s === "4" || spec.s === "b")) {
            return repeatPair({ shape: handshapes.wiggle_odd, ms: 120 }, { shape: handshapes.wiggle_even, ms: 120 }, 2);
          }
          const altShape = endShape ?? handshapes.curved_5;
          return repeatPair({ shape: altShape, ms: 140 }, { shape: start.shape, ms: 140 }, 2);
        }
      }
    };

    const baseSteps = rawSteps();
    if (!spec.el || spec.el === spec.l) return baseSteps;

    const target = ANCHORS[spec.el];
    const endLoc: Partial<Keyframe> = {
      at: target.place ? { place: target.place, touch: target.touch! } : undefined,
      offset: target.offset,
    };
    const startLoc: Partial<Keyframe> = { at: start.at, offset: home };
    if (!baseSteps.length) {
      const endStep = withEnd({ ...endLoc, ms: 360 });
      return spec.r
        ? [endStep, { ...startLoc, shape: start.shape, palm: start.palm, fingers: start.fingers, ms: 260 }, endStep]
        : [endStep];
    }
    if (baseSteps.length === 1) return [{ ...baseSteps[0], ...endLoc }];
    if (spec.r && baseSteps.length % 2 === 0) {
      return baseSteps.map((step, i) => ({ ...step, ...(i % 2 === 0 ? endLoc : startLoc) }));
    }
    return baseSteps.map((step, i) => (i === baseSteps.length - 1 ? { ...step, ...endLoc } : step));
  };

  const steps = makeSteps();
  const oneHand = steps.length ? moving(word(gloss, start), ...steps) : word(gloss, start);

  if (spec.y === "one" && !HAND_BASE_LOCS.has(spec.l)) return oneHand;

  if (spec.y === "sym" || spec.y === "contact") {
    return both(oneHand);
  }

  if (spec.y === "alt") {
    if (oneHand.frames.length === 1) {
      const hi: HandPose = { ...start, offset: shift(home, [0, 4, 2]) };
      const lo: HandPose = { ...start, offset: shift(home, [0, -4, -1]) };
      return {
        gloss,
        frames: [
          { ...hi, other: lo },
          { ...lo, other: hi, ms: 200 },
          { ...hi, other: lo, ms: 200 },
          { ...lo, other: hi, ms: 200 },
        ],
      };
    }
    const poses: HandPose[] = oneHand.frames.map(({ shape, palm, fingers, at, offset }) => ({
      shape,
      palm,
      fingers,
      at,
      offset,
    }));
    if (poses.length === 2) {
      const ms = oneHand.frames[1]!.ms ?? 220;
      const [a, b] = [poses[0]!, poses[1]!];
      return {
        gloss,
        frames: [
          { ...a, other: b },
          { ...b, other: a, ms },
          { ...a, other: b, ms },
          { ...b, other: a, ms },
        ],
      };
    }
    const shiftBy = poses.length === 5 ? 1 : Math.floor(poses.length / 2);
    return {
      gloss,
      frames: oneHand.frames.map((frame, i) => ({
        ...frame,
        other: poses[(i + shiftBy) % poses.length]!,
      })) as Sign["frames"],
    };
  }

  // "base" (or hand-located sign): attach static non-dominant base hand to every frame.
  const other = nonDominantBase(spec);
  return {
    gloss,
    frames: oneHand.frames.map((frame) => ({ ...frame, other })) as Sign["frames"],
  };
}

export function decodeSign(spec: SignSpec): Sign {
  const first = buildMorpheme(spec.g, spec);
  if (!spec.m2) return first;
  const second = buildMorpheme(spec.g, spec.m2);
  const [head, ...tail] = second.frames;
  return {
    gloss: spec.g,
    frames: [...first.frames, { ...head, ms: 340 }, ...tail],
  };
}

const ASCII_UPPER = /^[A-Z0-9 ]+$/;
const fastNorm = (text: string) => (ASCII_UPPER.test(text) ? text.toLowerCase() : normalize(text));

const unpackAim = (s: string): Aim => (s.includes("+") ? (s.split("+") as Direction[]) : (s as Direction));

const unpackBase = (raw: string, spec: MorphemeSpec) => {
  if (!raw.includes("@")) {
    spec.os = raw as ShapeId;
    return;
  }
  const [os, op, of] = raw.split("@");
  if (os) spec.os = os as ShapeId;
  if (op) spec.op = unpackAim(op);
  if (of) spec.of = unpackAim(of);
};

/** Unpacks a newline-delimited pipe-separated SignSpec table into SignSpec objects. */
export function unpackSpecs(table: string): SignSpec[] {
  if (!table) return [];
  const lines = table.split("\n");
  const out: SignSpec[] = new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const p = lines[i]!.split("|");
    const spec: SignSpec = {
      g: p[0]!,
      c: p[1]!,
      s: p[2] as ShapeId,
      l: p[3] as LocId,
      p: unpackAim(p[4]!),
      f: unpackAim(p[5]!),
      y: p[6] as SymId,
      m: p[7] as MovId,
    };
    if (p[8] === "1") spec.r = true;
    if (p[9]) spec.es = p[9] as ShapeId;
    if (p[10]) spec.el = p[10] as LocId;
    if (p[11]) spec.ep = unpackAim(p[11]);
    if (p[12]) spec.ef = unpackAim(p[12]);
    if (p[13]) unpackBase(p[13], spec);
    if (p[14]) {
      const m2: MorphemeSpec = {
        s: p[14] as ShapeId,
        l: p[15] as LocId,
        p: unpackAim(p[16]!),
        f: unpackAim(p[17]!),
        y: p[18] as SymId,
        m: p[19] as MovId,
      };
      if (p[20] === "1") m2.r = true;
      if (p[21]) m2.es = p[21] as ShapeId;
      if (p[22]) m2.el = p[22] as LocId;
      if (p[23]) unpackBase(p[23], m2);
      spec.m2 = m2;
    }
    out[i] = spec;
  }
  return out;
}

/** Unpacks an inverted `target:alias1,alias2` table into an alias->target record. */
export function unpackAliases(table: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!table) return out;
  const lines = table.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const sep = line.indexOf(":");
    if (sep <= 0) continue;
    const target = line.slice(0, sep);
    const aliases = line.slice(sep + 1).split(",");
    for (let j = 0; j < aliases.length; j++) {
      const alias = aliases[j];
      if (alias) out[alias] = target;
    }
  }
  return out;
}

/** Lazily indexes and decodes SignSpecs and packed alias tables on first lookup while staying transparent to Object.keys/values/entries. */
export function lazyWords(
  eager: Record<string, Sign>,
  specSources: readonly (readonly SignSpec[] | string)[],
  aliasSources: readonly (Record<string, string> | string)[] = [],
  overrides: Record<string, Sign> = {},
): Record<string, Sign> {
  const cache: Record<string, Sign> = { ...eager, ...overrides };
  const specCache = new Map<string, Sign>();
  let specs: Map<string, SignSpec> | undefined;
  let activeAliases: Map<string, string> | undefined;
  let allKeys: string[] | undefined;

  const ensureIndex = () => {
    if (specs) return;
    specs = new Map();
    for (const src of specSources) {
      const list = typeof src === "string" ? unpackSpecs(src) : src;
      for (let i = 0; i < list.length; i++) {
        const sp = list[i]!;
        const key = fastNorm(sp.g);
        if (!Object.hasOwn(eager, key) && !specs.has(key)) specs.set(key, sp);
      }
    }
    activeAliases = new Map();
    const addAlias = (alias: string, target: string) => {
      if (!alias || Object.hasOwn(cache, alias) || specs!.has(alias) || activeAliases!.has(alias)) return;
      if (Object.hasOwn(eager, target) || specs!.has(target)) activeAliases!.set(alias, target);
    };
    for (const src of aliasSources) {
      if (typeof src === "string") {
        if (!src) continue;
        const lines = src.split("\n");
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!;
          const sep = line.indexOf(":");
          if (sep <= 0) continue;
          const target = line.slice(0, sep);
          const aliases = line.slice(sep + 1).split(",");
          for (let j = 0; j < aliases.length; j++) addAlias(aliases[j]!, target);
        }
      } else {
        for (const [alias, target] of Object.entries(src)) addAlias(alias, target);
      }
    }
  };

  const resolvePreOverride = (key: string): Sign | undefined => {
    if (Object.hasOwn(eager, key)) return eager[key];
    const cachedSpec = specCache.get(key);
    if (cachedSpec) return cachedSpec;
    ensureIndex();
    const sp = specs!.get(key);
    if (sp) {
      const sign = decodeSign(sp);
      specCache.set(key, sign);
      return sign;
    }
    return undefined;
  };

  const resolve = (key: string): Sign | undefined => {
    if (Object.hasOwn(cache, key)) return cache[key];
    const direct = resolvePreOverride(key);
    if (direct) {
      cache[key] = direct;
      return direct;
    }
    ensureIndex();
    const target = activeAliases!.get(key);
    if (target) {
      const sign = resolvePreOverride(target);
      if (sign) cache[key] = sign;
      return sign;
    }
    return undefined;
  };

  return new Proxy(cache, {
    get(_target, prop) {
      return typeof prop === "string" ? resolve(prop) : undefined;
    },
    has(_target, prop) {
      if (typeof prop !== "string") return false;
      if (Object.hasOwn(cache, prop)) return true;
      ensureIndex();
      return specs!.has(prop) || activeAliases!.has(prop);
    },
    set(_target, prop, value) {
      if (typeof prop === "string") {
        cache[prop] = value;
        allKeys = undefined;
      }
      return true;
    },
    ownKeys() {
      ensureIndex();
      return (allKeys ??= [...new Set([...Object.keys(cache), ...specs!.keys(), ...activeAliases!.keys()])]);
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop !== "string") return undefined;
      const value = resolve(prop);
      return value ? { configurable: true, enumerable: true, writable: true, value } : undefined;
    },
  });
}
