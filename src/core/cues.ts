// Shared canonical upper-body cue model (shoulders + head landmarks) used by both
// Text-to-Sign (3D figure placement & profiles) and Sign-to-Text (MediaPipe PoseLandmarker).
import { LEFT_SHOULDER, PLACES, SHOULDER } from "./body";
import type { Skeleton } from "./rig";
import { signStates } from "./timeline";
import type { JointName, Place, Sign } from "./types";

export type BodyCue = Exclude<Place, "rest">;

export type BodyZone = "headUpper" | "headLower" | "neckShoulder" | "chest" | "space";

export type Point2 = { x: number; y: number };
export type PosePoint = { x: number; y: number; z: number; visibility?: number };

export type BodyLandmarks = {
  leftShoulder: Point2;
  rightShoulder: Point2;
  midShoulder: Point2;
  shoulderWidth: number;
  forehead: Point2;
  leftEye: Point2;
  rightEye: Point2;
  leftEar: Point2;
  rightEar: Point2;
  nose: Point2;
  mouth: Point2;
  chin: Point2;
  neck: Point2;
  chest: Point2;
  /** Unit vector from midShoulder toward rightShoulder (signer's right). */
  rightAxis: Point2;
  /** Unit vector perpendicular to rightAxis pointing from shoulders toward head. */
  upAxis: Point2;
  /** Distance along upAxis from midShoulder to chin. */
  torsoNeck: number;
  /** Distance along upAxis from chin to forehead. */
  headSpan: number;
};

export type BodySpacePoint = {
  /** Lateral coordinate relative to midShoulder / shoulderWidth (+ = signer's right, - = signer's left). */
  bx: number;
  /** Piecewise vertical coordinate: chest ≈ -0.26, midShoulder = 0, neck ≈ 0.15, chin = 0.30, mouth ≈ 0.40, nose ≈ 0.50, eye ≈ 0.60, forehead = 0.72. */
  by: number;
  cue: BodyCue;
  zone: BodyZone;
  /** True when the hand sits tightly over the head/face region (not neutral space). */
  onHead: boolean;
  /** Distance in normalized body space to the closest head cue. */
  headDist: number;
};

export type SignBodyProfile = {
  points: BodySpacePoint[];
  primaryCue: BodyCue;
  primaryZone: BodyZone;
  cues: Set<BodyCue>;
  zones: Set<BodyZone>;
  meanBx: number;
  meanBy: number;
  maxBy: number;
};

export const BODY_CUE_LABELS: Record<"lsm" | "asl", Record<BodyCue, string>> = {
  lsm: {
    forehead: "Frente",
    temple: "Sien",
    eye: "Ojo",
    ear: "Oreja",
    nose: "Nariz",
    cheek: "Mejilla",
    mouth: "Boca",
    chin: "Barbilla",
    neck: "Cuello",
    shoulder: "Hombro",
    chest: "Pecho",
    space: "Espacio",
  },
  asl: {
    forehead: "Forehead",
    temple: "Temple",
    eye: "Eye",
    ear: "Ear",
    nose: "Nose",
    cheek: "Cheek",
    mouth: "Mouth",
    chin: "Chin",
    neck: "Neck",
    shoulder: "Shoulder",
    chest: "Chest",
    space: "Space",
  },
};

const CUE_TO_ZONE: Record<BodyCue, BodyZone> = {
  forehead: "headUpper",
  temple: "headUpper",
  eye: "headUpper",
  ear: "headUpper",
  nose: "headLower",
  cheek: "headLower",
  mouth: "headLower",
  chin: "headLower",
  neck: "neckShoulder",
  shoulder: "neckShoulder",
  chest: "chest",
  space: "space",
};

export const cueToZone = (cue: BodyCue): BodyZone => CUE_TO_ZONE[cue];

// Canonical (|bx|, by) prototypes in normalized body coordinates (shared by 3D figure & webcam pose).
const CUE_PROTOTYPES: readonly [BodyCue, number, number, number][] = [
  ["forehead", 0.0, 0.72, 0.15],
  ["temple", 0.18, 0.65, 0.15],
  ["eye", 0.09, 0.6, 0.12],
  ["ear", 0.24, 0.54, 0.16],
  ["nose", 0.0, 0.5, 0.12],
  ["cheek", 0.15, 0.45, 0.14],
  ["mouth", 0.0, 0.4, 0.13],
  ["chin", 0.0, 0.3, 0.15],
  ["neck", 0.0, 0.15, 0.14],
  ["shoulder", 0.44, 0.06, 0.13],
  ["chest", 0.0, -0.26, 0.26],
];

const validPoint = (p: PosePoint | undefined, minVis = 0.2): p is PosePoint =>
  Boolean(
    p &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      (p.visibility === undefined || p.visibility >= minVis),
  );

const mid = (a: Point2, b: Point2): Point2 => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
const lerpPt = (a: Point2, b: Point2, t: number): Point2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const dot2 = (a: Point2, b: Point2) => a.x * b.x + a.y * b.y;
const sub2 = (a: Point2, b: Point2): Point2 => ({ x: a.x - b.x, y: a.y - b.y });

function buildBodyFrame(
  leftShoulder: Point2,
  rightShoulder: Point2,
  nose: Point2,
  leftEye: Point2,
  rightEye: Point2,
  leftEar: Point2,
  rightEar: Point2,
  mouth: Point2,
  chin: Point2,
  forehead: Point2,
  neck: Point2,
  chest: Point2,
): BodyLandmarks | undefined {
  const sVec = sub2(rightShoulder, leftShoulder);
  const shoulderWidth = Math.hypot(sVec.x, sVec.y);
  if (!Number.isFinite(shoulderWidth) || shoulderWidth < 0.06) return undefined;

  const midShoulder = mid(leftShoulder, rightShoulder);
  const rightAxis: Point2 = { x: sVec.x / shoulderWidth, y: sVec.y / shoulderWidth };

  // Choose the perpendicular axis that points from midShoulder toward the nose.
  const perpA: Point2 = { x: -rightAxis.y, y: rightAxis.x };
  const perpB: Point2 = { x: rightAxis.y, y: -rightAxis.x };
  const toNose = sub2(nose, midShoulder);
  const upAxis = dot2(toNose, perpA) >= dot2(toNose, perpB) ? perpA : perpB;

  const torsoNeck = Math.max(shoulderWidth * 0.18, dot2(sub2(chin, midShoulder), upAxis));
  const headSpan = Math.max(shoulderWidth * 0.22, dot2(sub2(forehead, chin), upAxis));

  return {
    leftShoulder,
    rightShoulder,
    midShoulder,
    shoulderWidth,
    forehead,
    leftEye,
    rightEye,
    leftEar,
    rightEar,
    nose,
    mouth,
    chin,
    neck,
    chest,
    rightAxis,
    upAxis,
    torsoNeck,
    headSpan,
  };
}

let cachedFigureFrame: BodyLandmarks | undefined;

/** Canonical upper-body frame derived directly from the 3D signer's measured body constants. */
export function figureBodyFrame(): BodyLandmarks {
  if (cachedFigureFrame) return cachedFigureFrame;
  const pt = (v: { x: number; y: number }): Point2 => ({ x: v.x, y: -v.y });
  const rightEye = pt(PLACES.eye);
  const leftEye: Point2 = { x: -rightEye.x, y: rightEye.y };
  const rightEar = pt(PLACES.ear);
  const leftEar: Point2 = { x: -rightEar.x, y: rightEar.y };
  cachedFigureFrame = buildBodyFrame(
    pt(LEFT_SHOULDER),
    pt(SHOULDER),
    pt(PLACES.nose),
    leftEye,
    rightEye,
    leftEar,
    rightEar,
    pt(PLACES.mouth),
    pt(PLACES.chin),
    pt(PLACES.forehead),
    pt(PLACES.neck),
    pt(PLACES.chest),
  )!;
  return cachedFigureFrame;
}

/**
 * Extracts canonical upper-body landmarks (shoulders + head) from MediaPipe PoseLandmarker's
 * 33-point normalized pose output (y scaled by video aspect ratio, matching HandLandmarker).
 */
export function bodyFrameFromPose(pose: readonly PosePoint[], aspect = 1): BodyLandmarks | undefined {
  if (pose.length < 13) return undefined;
  const noseRaw = pose[0];
  const lShRaw = pose[11];
  const rShRaw = pose[12];
  if (!validPoint(noseRaw, 0.25) || !validPoint(lShRaw, 0.25) || !validPoint(rShRaw, 0.25)) return undefined;

  const toPt = (p: PosePoint): Point2 => ({ x: p.x, y: p.y * aspect });
  const nose = toPt(noseRaw);
  const leftShoulder = toPt(lShRaw);
  const rightShoulder = toPt(rShRaw);
  const sVec = sub2(rightShoulder, leftShoulder);
  const shoulderWidth = Math.hypot(sVec.x, sVec.y);
  if (shoulderWidth < 0.08) return undefined;

  const midShoulder = mid(leftShoulder, rightShoulder);
  const rightAxis: Point2 = { x: sVec.x / shoulderWidth, y: sVec.y / shoulderWidth };
  const perpA: Point2 = { x: -rightAxis.y, y: rightAxis.x };
  const perpB: Point2 = { x: rightAxis.y, y: -rightAxis.x };
  const upAxis = dot2(sub2(nose, midShoulder), perpA) >= dot2(sub2(nose, midShoulder), perpB) ? perpA : perpB;

  const shift = (base: Point2, r: number, u: number): Point2 => ({
    x: base.x + rightAxis.x * r + upAxis.x * u,
    y: base.y + rightAxis.y * r + upAxis.y * u,
  });

  const leftEye = validPoint(pose[2], 0.2) ? toPt(pose[2]) : shift(nose, -0.09 * shoulderWidth, 0.085 * shoulderWidth);
  const rightEye = validPoint(pose[5], 0.2) ? toPt(pose[5]) : shift(nose, 0.09 * shoulderWidth, 0.085 * shoulderWidth);
  const eyesMid = mid(leftEye, rightEye);

  const leftEar = validPoint(pose[7], 0.15) ? toPt(pose[7]) : shift(eyesMid, -0.22 * shoulderWidth, -0.04 * shoulderWidth);
  const rightEar = validPoint(pose[8], 0.15) ? toPt(pose[8]) : shift(eyesMid, 0.22 * shoulderWidth, -0.04 * shoulderWidth);

  const mouth =
    validPoint(pose[9], 0.2) && validPoint(pose[10], 0.2)
      ? mid(toPt(pose[9]), toPt(pose[10]))
      : shift(nose, 0, -0.075 * shoulderWidth);

  const noseToMouth = Math.max(shoulderWidth * 0.055, dot2(sub2(nose, mouth), upAxis));
  const eyesToNose = Math.max(shoulderWidth * 0.06, dot2(sub2(eyesMid, nose), upAxis));
  const chin = shift(mouth, 0, -noseToMouth * 1.05);
  const forehead = shift(eyesMid, 0, eyesToNose * 1.25);
  const neck = lerpPt(midShoulder, chin, 0.5);
  const chest = shift(midShoulder, 0, -0.262 * shoulderWidth);

  return buildBodyFrame(
    leftShoulder,
    rightShoulder,
    nose,
    leftEye,
    rightEye,
    leftEar,
    rightEar,
    mouth,
    chin,
    forehead,
    neck,
    chest,
  );
}

/** Exponential smoothing of detected body landmarks to eliminate frame-to-frame pose jitter. */
export function smoothBodyFrame(prev: BodyLandmarks | undefined, next: BodyLandmarks, alpha = 0.35): BodyLandmarks {
  if (!prev) return next;
  const s = (a: Point2, b: Point2) => lerpPt(a, b, alpha);
  return (
    buildBodyFrame(
      s(prev.leftShoulder, next.leftShoulder),
      s(prev.rightShoulder, next.rightShoulder),
      s(prev.nose, next.nose),
      s(prev.leftEye, next.leftEye),
      s(prev.rightEye, next.rightEye),
      s(prev.leftEar, next.leftEar),
      s(prev.rightEar, next.rightEar),
      s(prev.mouth, next.mouth),
      s(prev.chin, next.chin),
      s(prev.forehead, next.forehead),
      s(prev.neck, next.neck),
      s(prev.chest, next.chest),
    ) ?? next
  );
}

/**
 * Projects any 2D hand landmark into canonical shoulder-and-head normalized coordinates,
 * returning `(bx, by)`, nearest `BodyCue`, coarse `BodyZone`, and head proximity.
 */
export function handInBodySpace(point: Point2, body: BodyLandmarks, mirrorLateral = false): BodySpacePoint {
  const rel = sub2(point, body.midShoulder);
  const rawX = dot2(rel, body.rightAxis) / body.shoulderWidth;
  const bx = mirrorLateral ? -rawX : rawX;
  const rawY = dot2(rel, body.upAxis);

  let by: number;
  if (rawY >= body.torsoNeck) {
    by = 0.3 + ((rawY - body.torsoNeck) / body.headSpan) * 0.42;
  } else if (rawY >= 0) {
    by = (rawY / body.torsoNeck) * 0.3;
  } else {
    by = rawY / body.shoulderWidth;
  }

  const abx = Math.abs(bx);
  let bestCue: BodyCue = "space";
  let bestNormDist = Infinity;
  let headDist = Infinity;

  for (let i = 0; i < CUE_PROTOTYPES.length; i++) {
    const [cue, px, py, radius] = CUE_PROTOTYPES[i]!;
    const d = Math.hypot((abx - px) * 1.1, by - py);
    if (CUE_TO_ZONE[cue] === "headUpper" || CUE_TO_ZONE[cue] === "headLower") {
      if (d < headDist) headDist = d;
    }
    const norm = d / radius;
    if (norm < 1.15 && norm < bestNormDist) {
      bestNormDist = norm;
      bestCue = cue;
    }
  }

  const zone = CUE_TO_ZONE[bestCue];
  const onHead = headDist < 0.17 && abx < 0.34 && by >= 0.24 && by <= 0.88;
  return { bx, by, cue: bestCue, zone, onHead, headDist };
}

const signProfileCache = new WeakMap<Skeleton, WeakMap<Sign, SignBodyProfile>>();
const DEFAULT_TOUCH: JointName = "middle-finger-phalanx-proximal";

/**
 * Computes the canonical body-cue profile directly from a Text-to-Sign 3D sign definition
 * using `signStates(bind, sign)` and `figureBodyFrame()`.
 */
export function signBodyProfile(bind: Skeleton, sign: Sign): SignBodyProfile {
  let bySign = signProfileCache.get(bind);
  if (!bySign) {
    bySign = new WeakMap();
    signProfileCache.set(bind, bySign);
  }
  const hit = bySign.get(sign);
  if (hit) return hit;

  const body = figureBodyFrame();
  const states = signStates(bind, sign);
  const points: BodySpacePoint[] = states.map((state, i) => {
    const frame = sign.frames[i]!;
    const jointName = frame.at?.touch ?? DEFAULT_TOUCH;
    const j = state.hand.joints[jointName].position
      .clone()
      .sub(state.hand.joints.wrist.position)
      .applyQuaternion(state.hand.rotation)
      .add(state.hand.position);
    const projected = handInBodySpace({ x: j.x, y: -j.y }, body);
    // Preserve explicit phonological place metadata when the 3D sign explicitly declares a head/shoulder contact.
    const declared = frame.at?.place;
    if (declared && declared !== "rest" && declared !== "space") {
      return { ...projected, cue: declared, zone: CUE_TO_ZONE[declared] };
    }
    return projected;
  });

  const cues = new Set<BodyCue>();
  const zones = new Set<BodyZone>();
  let sumBx = 0;
  let sumBy = 0;
  let maxBy = -Infinity;
  for (const p of points) {
    cues.add(p.cue);
    zones.add(p.zone);
    sumBx += p.bx;
    sumBy += p.by;
    if (p.by > maxBy) maxBy = p.by;
  }

  const first = points[0]!;
  const profile: SignBodyProfile = {
    points,
    primaryCue: first.cue,
    primaryZone: first.zone,
    cues,
    zones,
    meanBx: sumBx / points.length,
    meanBy: sumBy / points.length,
    maxBy,
  };
  bySign.set(sign, profile);
  return profile;
}

export type ObservedBodySummary = {
  meanBx: number;
  meanBy: number;
  maxBy: number;
  cues: Set<BodyCue>;
  zones: Set<BodyZone>;
};

/** Summarizes a hand's body-space trajectory across frames for sequence disambiguation. */
export function summarizeObservedBody(points: readonly BodySpacePoint[]): ObservedBodySummary | undefined {
  if (!points.length) return undefined;
  const cues = new Set<BodyCue>();
  const zones = new Set<BodyZone>();
  let sumBx = 0;
  let sumBy = 0;
  let maxBy = -Infinity;
  for (const p of points) {
    cues.add(p.cue);
    zones.add(p.zone);
    sumBx += p.bx;
    sumBy += p.by;
    if (p.by > maxBy) maxBy = p.by;
  }
  return {
    meanBx: sumBx / points.length,
    meanBy: sumBy / points.length,
    maxBy,
    cues,
    zones,
  };
}

/**
 * Returns a calibrated body-location mismatch penalty in `[0, 1]` between an observed live
 * trajectory and a 3D sign's canonical body profile (0 = same head/shoulder/chest cue, 1 = far apart).
 */
export function bodyMismatchPenalty(observed: ObservedBodySummary, expected: SignBodyProfile): number {
  let cueOverlap = false;
  for (const c of observed.cues) if (expected.cues.has(c)) cueOverlap = true;
  let zoneOverlap = false;
  for (const z of observed.zones) if (expected.zones.has(z)) zoneOverlap = true;

  // Vertical separation in normalized body space (head vs chin vs chest) is the strongest invariant cue.
  const dy = Math.abs(observed.meanBy - expected.meanBy);
  const dMaxY = Math.abs(observed.maxBy - expected.maxBy);
  const dx = Math.abs(Math.abs(observed.meanBx) - Math.abs(expected.meanBx));
  const dist = Math.hypot(dx * 0.45, Math.min(dy, dMaxY) * 1.15 + dy * 0.45);

  if (cueOverlap) return Math.min(0.15, dist * 0.25);
  if (zoneOverlap) return Math.min(0.3, dist * 0.45);
  // Head-vs-chest or head-vs-space mismatch carries a clear disambiguating penalty.
  return Math.min(1, 0.2 + dist * 1.25);
}
