// Biomechanical hand-finger feature extractor and MediaPipe 21-landmark map.
// Shared by the sign recognizer and the real-time hand-finger debugger overlay.

export type Point3 = { x: number; y: number; z: number };

export type FingerName = "thumb" | "index" | "middle" | "ring" | "pinky";
export type FingerPosture = "extended" | "curved" | "bent" | "curled";
export type ThumbZone =
  | "out"
  | "side"
  | "index-tip"
  | "middle-tip"
  | "ring-tip"
  | "pinky-tip"
  | "between-index-middle"
  | "across-palm"
  | "over-fist";
export type FacingDir = "front" | "self" | "side" | "up" | "down";

export const LANDMARK_NAMES = [
  "WRIST",
  "THUMB_CMC",
  "THUMB_MCP",
  "THUMB_IP",
  "THUMB_TIP",
  "INDEX_MCP",
  "INDEX_PIP",
  "INDEX_DIP",
  "INDEX_TIP",
  "MIDDLE_MCP",
  "MIDDLE_PIP",
  "MIDDLE_DIP",
  "MIDDLE_TIP",
  "RING_MCP",
  "RING_PIP",
  "RING_DIP",
  "RING_TIP",
  "PINKY_MCP",
  "PINKY_PIP",
  "PINKY_DIP",
  "PINKY_TIP",
] as const;

export const FINGER_CHAINS: Record<FingerName, readonly [number, number, number, number]> = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

export const FINGER_ORDER: readonly FingerName[] = ["thumb", "index", "middle", "ring", "pinky"];

export const FINGER_COLORS: Record<FingerName, string> = {
  thumb: "#f59e0b",
  index: "#38bdf8",
  middle: "#34d399",
  ring: "#a78bfa",
  pinky: "#fb7185",
};

export const FINGER_LABELS_ES: Record<FingerName, string> = {
  thumb: "Pulgar",
  index: "Índice",
  middle: "Medio",
  ring: "Anular",
  pinky: "Meñique",
};

export const HAND_CONNECTIONS: readonly [number, number, FingerName | "palm"][] = [
  [0, 1, "thumb"],
  [1, 2, "thumb"],
  [2, 3, "thumb"],
  [3, 4, "thumb"],
  [0, 5, "palm"],
  [5, 6, "index"],
  [6, 7, "index"],
  [7, 8, "index"],
  [0, 9, "palm"],
  [9, 10, "middle"],
  [10, 11, "middle"],
  [11, 12, "middle"],
  [0, 13, "palm"],
  [13, 14, "ring"],
  [14, 15, "ring"],
  [15, 16, "ring"],
  [0, 17, "palm"],
  [17, 18, "pinky"],
  [18, 19, "pinky"],
  [19, 20, "pinky"],
  [5, 9, "palm"],
  [9, 13, "palm"],
  [13, 17, "palm"],
];

export type FingerState = {
  name: FingerName;
  curl: number;
  extension: number;
  state: FingerPosture;
  angles: { mcp: number; pip: number; dip: number };
  tipToPalm: number;
  tipToThumb: number;
  tipToBase: number;
};

export type HandAnalysis = {
  fingers: Record<FingerName, FingerState>;
  spreads: {
    thumbIndex: number;
    indexMiddle: number;
    middleRing: number;
    ringPinky: number;
    indexCrossMiddle: number;
  };
  thumbContact: {
    zone: ThumbZone;
    nearestJoint: number;
    nearestName: string;
    distance: number;
  };
  orientation: {
    palmNormal: Point3;
    pointing: Point3;
    palmFacing: FacingDir;
    pointingDir: FacingDir;
  };
  scale: number;
  palmWidth: number;
  /** Compact 44-D biomechanical feature vector (0..34 mirror-invariant, 35..43 orientation & fine thumb/crossing cues). */
  bioVector: number[];
};

const DEPTH_WEIGHT = 0.35;
const RAD_TO_DEG = 180 / Math.PI;

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dist = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const norm = (v: Point3): Point3 => {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-6 ? { x: v.x / len, y: v.y / len, z: v.z / len } : { x: 0, y: 0, z: 0 };
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Bend angle in degrees between consecutive bone vectors (0 = straight, 90 = right angle, 180 = folded back). */
function bendDeg(a: Point3, b: Point3, c: Point3): number {
  const v1 = norm(sub(b, a));
  const v2 = norm(sub(c, b));
  return Math.acos(clamp(dot(v1, v2), -1, 1)) * RAD_TO_DEG;
}

/** Bone-length hand scale invariant to finger curling (matches poses.json scaling). */
export function handScale(points: readonly Point3[]): number {
  const wrist = points[0]!;
  let scale = 0;
  for (const tip of [8, 12, 16, 20]) {
    scale += dist(wrist, points[tip - 3]!);
    for (let i = tip - 2; i <= tip; i++) scale += dist(points[i]!, points[i - 1]!);
  }
  return scale / 7.5;
}

/** 37-element wrist-relative geometric descriptor matching poses.json templates. */
export function describePose(points: readonly Point3[], left: boolean): number[] {
  const wrist = points[0]!;
  const scale = handScale(points);
  const vector: number[] = [];
  for (const tip of [4, 8, 12, 16, 20]) {
    const end = points[tip]!;
    const base = points[tip - 3]!;
    vector.push(
      (end.x - wrist.x) * (left ? -1 : 1),
      end.y - wrist.y,
      (end.z - wrist.z) * DEPTH_WEIGHT,
      dist(end, base),
      dist(end, points[5]!),
      dist(end, points[17]!),
      dist(end, points[4]!),
    );
  }
  vector.push(dist(points[8]!, points[12]!), dist(points[12]!, points[16]!));
  return vector.map((value) => Math.round((100 * value) / scale));
}

function classifyPosture(curl: number): FingerPosture {
  if (curl < 0.24) return "extended";
  if (curl < 0.5) return "curved";
  if (curl < 0.72) return "bent";
  return "curled";
}

function classifyDirection(v: Point3, isPalm = false): FacingDir {
  const ax = Math.abs(v.x),
    ay = Math.abs(v.y),
    az = Math.abs(v.z);
  if (ay >= ax && ay >= az) return v.y < 0 ? "up" : "down";
  if (az >= ax && az >= ay) {
    // In MediaPipe image space, -z points toward the camera (front).
    if (isPalm) return v.z < 0 ? "front" : "self";
    return v.z < 0 ? "front" : "self";
  }
  return "side";
}

/** Flips the chirality-signed orientation and anterior-thumb components of a 44-D bioVector. */
export function flipBioChirality(bio: readonly number[]): number[] {
  const out = bio.slice();
  if (out.length > 35) out[35] = -out[35]!;
  if (out.length > 36) out[36] = -out[36]!;
  if (out.length > 39) out[39] = -out[39]!;
  return out;
}

function validPoints(points: readonly Point3[] | undefined): points is readonly Point3[] {
  if (!points || points.length !== 21) return false;
  for (let i = 0; i < 21; i++) {
    const p = points[i]!;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return false;
  }
  return true;
}

/**
 * Extracts full per-finger kinematics, thumb contact, palm orientation, and biomechanical vector.
 * When metric 3D `worldPoints` (e.g. MediaPipe worldLandmarks) are provided and aligned with `points`,
 * joint angles and inter-finger ratios use the distortion-free 3D coordinates.
 */
export function analyzeHand(points: readonly Point3[], worldPoints?: readonly Point3[]): HandAnalysis | undefined {
  if (!validPoints(points)) return undefined;
  const scale = handScale(points);
  if (!Number.isFinite(scale) || scale < 1e-4) return undefined;

  let kin = points;
  if (validPoints(worldPoints)) {
    const wScale = handScale(worldPoints);
    if (Number.isFinite(wScale) && wScale > 1e-4) {
      const imgDir = norm(sub(points[9]!, points[0]!));
      const worldDir = norm(sub(worldPoints[9]!, worldPoints[0]!));
      if (dot(imgDir, worldDir) > 0.35) kin = worldPoints;
    }
  }

  const wrist = kin[0]!;
  const indexMcp = kin[5]!;
  const middleMcp = kin[9]!;
  const ringMcp = kin[13]!;
  const pinkyMcp = kin[17]!;
  const thumbTip = kin[4]!;
  const kinScale = kin === points ? scale : handScale(kin);

  const palmWidth = Math.max(dist(indexMcp, pinkyMcp), kinScale * 0.55);
  const imgPalmWidth = Math.max(dist(points[5]!, points[17]!), scale * 0.55);
  const palmCenter: Point3 = {
    x: (wrist.x + indexMcp.x + middleMcp.x + ringMcp.x + pinkyMcp.x) / 5,
    y: (wrist.y + indexMcp.y + middleMcp.y + ringMcp.y + pinkyMcp.y) / 5,
    z: (wrist.z + indexMcp.z + middleMcp.z + ringMcp.z + pinkyMcp.z) / 5,
  };

  // Finger kinematics
  const fingers = {} as Record<FingerName, FingerState>;
  for (const name of FINGER_ORDER) {
    const [j0, j1, j2, tipIdx] = FINGER_CHAINS[name];
    const p0 = kin[j0]!,
      p1 = kin[j1]!,
      p2 = kin[j2]!,
      tip = kin[tipIdx]!;
    let mcp: number, pip: number, dip: number, curl: number;
    if (name === "thumb") {
      mcp = bendDeg(p0, p1, p2);
      pip = bendDeg(p1, p2, tip);
      dip = 0;
      const straightLen = dist(p0, p1) + dist(p1, p2) + dist(p2, tip);
      const reach = straightLen > 1e-5 ? dist(p0, tip) / straightLen : 1;
      const angleCurl = clamp((mcp * 0.55 + pip * 0.85) / 115, 0, 1);
      const reachCurl = clamp((0.97 - reach) / 0.36, 0, 1);
      const palmPull = clamp((1.15 - dist(tip, pinkyMcp) / palmWidth) / 0.8, 0, 1);
      curl = clamp(angleCurl * 0.5 + reachCurl * 0.3 + palmPull * 0.2, 0, 1);
    } else {
      mcp = bendDeg(wrist, p0, p1);
      pip = bendDeg(p0, p1, p2);
      dip = bendDeg(p1, p2, tip);
      const boneLen = dist(p0, p1) + dist(p1, p2) + dist(p2, tip);
      const reach = boneLen > 1e-5 ? dist(p0, tip) / boneLen : 1;
      const angleCurl = clamp((mcp * 0.35 + pip * 0.85 + dip * 0.45) / 155, 0, 1);
      const reachCurl = clamp((0.97 - reach) / 0.62, 0, 1);
      curl = clamp(angleCurl * 0.65 + reachCurl * 0.35, 0, 1);
    }
    const extension = 1 - curl;
    fingers[name] = {
      name,
      curl,
      extension,
      state: classifyPosture(curl),
      angles: { mcp: Math.round(mcp), pip: Math.round(pip), dip: Math.round(dip) },
      tipToPalm: dist(tip, palmCenter) / palmWidth,
      tipToThumb: name === "thumb" ? 0 : dist(tip, thumbTip) / palmWidth,
      tipToBase: dist(tip, p0) / palmWidth,
    };
  }

  // Spread & crossing features (invariant to mirroring via radial axis indexMcp - pinkyMcp)
  const radial = norm(sub(indexMcp, pinkyMcp));
  const idxMidVec = sub(kin[8]!, kin[12]!);
  const indexCrossMiddle = dot(idxMidVec, radial) / palmWidth;
  const indexDipCrossMiddle = dot(sub(kin[7]!, kin[11]!), radial) / palmWidth;

  const spreads = {
    thumbIndex: dist(kin[4]!, kin[8]!) / palmWidth,
    indexMiddle: dist(kin[8]!, kin[12]!) / palmWidth,
    middleRing: dist(kin[12]!, kin[16]!) / palmWidth,
    ringPinky: dist(kin[16]!, kin[20]!) / palmWidth,
    indexCrossMiddle,
  };

  // Thumb contact zone classification
  const contactCandidates = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  let nearestJoint = 6;
  let nearestDist = Infinity;
  for (const idx of contactCandidates) {
    const d = dist(thumbTip, kin[idx]!) / palmWidth;
    if (d < nearestDist) {
      nearestDist = d;
      nearestJoint = idx;
    }
  }
  let zone: ThumbZone = "out";
  if (nearestDist < 0.42) {
    if (nearestJoint === 8 || nearestJoint === 7) zone = "index-tip";
    else if (nearestJoint === 12 || nearestJoint === 11) zone = "middle-tip";
    else if (nearestJoint === 16 || nearestJoint === 15) zone = "ring-tip";
    else if (nearestJoint === 20 || nearestJoint === 19) zone = "pinky-tip";
    else if (nearestJoint === 5 || nearestJoint === 6) zone = "side";
    else if (nearestJoint === 9 || nearestJoint === 10) zone = "between-index-middle";
    else if (nearestJoint === 13 || nearestJoint === 14 || nearestJoint === 17 || nearestJoint === 18) {
      const closedFingers = fingers.index.curl > 0.65 && fingers.middle.curl > 0.65;
      zone = closedFingers ? "over-fist" : "across-palm";
    }
  } else if (dist(thumbTip, kin[6]!) / palmWidth < 0.62) {
    zone = "side";
  }

  // Hand orientation (computed in image space so camera-frame directions stay consistent)
  const vIndex = sub(points[5]!, points[0]!);
  const vPinky = sub(points[17]!, points[0]!);
  const rawNormal = norm(cross(vIndex, vPinky));
  const kinNormal = kin === points ? rawNormal : norm(cross(sub(indexMcp, wrist), sub(pinkyMcp, wrist)));
  const pointing = norm(sub(points[9]!, points[0]!));
  const kinPointing = kin === points ? pointing : norm(sub(middleMcp, wrist));
  // Active pointing direction combines palm axis with extended fingers (critical for G, H, P, Q, M, N)
  let fx = pointing.x * 0.4,
    fy = pointing.y * 0.4,
    fz = pointing.z * 0.4;
  for (const name of ["index", "middle", "ring", "pinky"] as const) {
    const f = fingers[name];
    if (f.extension > 0.45) {
      const [mcpIdx, , , tipIdx] = FINGER_CHAINS[name];
      const dir = norm(sub(points[tipIdx]!, points[mcpIdx]!));
      const w = f.extension;
      fx += dir.x * w;
      fy += dir.y * w;
      fz += dir.z * w;
    }
  }
  const activePointing = norm({ x: fx, y: fy, z: fz });

  const orientation = {
    palmNormal: rawNormal,
    pointing: activePointing,
    palmFacing: classifyDirection(rawNormal, true),
    pointingDir: classifyDirection(activePointing, false),
  };

  const thumbRadial = dot(sub(thumbTip, middleMcp), radial) / palmWidth;
  const thumbAxial = dot(sub(thumbTip, palmCenter), kinPointing) / palmWidth;
  const thumbAnterior = dot(sub(thumbTip, palmCenter), kinNormal) / palmWidth;
  const meanArch =
    (fingers.index.tipToPalm + fingers.middle.tipToPalm + fingers.ring.tipToPalm + fingers.pinky.tipToPalm) / 4;
  const thumbLateralBalance = (dist(thumbTip, indexMcp) - dist(thumbTip, pinkyMcp)) / palmWidth;

  // 44-D biomechanical vector: indices [0..34] match postures.json; [35..43] add full orientation & fine geometry.
  const bioVector = [
    // [0..14] 5 finger curls + 5 MCP angles + 5 PIP angles
    ...FINGER_ORDER.map((n) => Math.round(fingers[n].curl * 100)),
    ...FINGER_ORDER.map((n) => Math.round((fingers[n].angles.mcp / 120) * 100)),
    ...FINGER_ORDER.map((n) => Math.round((fingers[n].angles.pip / 140) * 100)),
    // [15..19] 5 normalized tip-to-base reaches
    ...FINGER_ORDER.map((n) => Math.round(clamp(fingers[n].tipToBase, 0, 2.5) * 45)),
    // [20..27] 4 fingertip-to-thumb distances + 4 PIP-to-thumb distances
    ...[8, 12, 16, 20].map((idx) => Math.round(clamp(dist(thumbTip, kin[idx]!) / palmWidth, 0, 2.5) * 55)),
    ...[6, 10, 14, 18].map((idx) => Math.round(clamp(dist(thumbTip, kin[idx]!) / palmWidth, 0, 2.5) * 45)),
    // [28..31] Adjacent spreads & signed index-middle crossing
    Math.round(clamp(spreads.indexMiddle, 0, 2) * 65),
    Math.round(clamp(spreads.middleRing, 0, 2) * 55),
    Math.round(clamp(spreads.ringPinky, 0, 2) * 55),
    Math.round(clamp(spreads.indexCrossMiddle, -1.5, 1.5) * 60),
    // [32..34] Mirror-invariant vertical & depth cues
    Math.round(activePointing.y * 85),
    Math.round(pointing.y * 70),
    Math.round(Math.abs(rawNormal.z) * 50),
    // [35..43] Extended orientation, fist thumb-zone, crossing & arch discriminators
    Math.round(activePointing.x * 85),
    Math.round(rawNormal.z * 55),
    Math.round(clamp(thumbRadial, -1.5, 1.5) * 60),
    Math.round(clamp(thumbAxial, -1.5, 1.5) * 60),
    Math.round(clamp(thumbAnterior, -1.5, 1.5) * 60),
    Math.round(clamp(indexDipCrossMiddle, -1.5, 1.5) * 60),
    Math.round((fingers.index.angles.dip / 140) * 100),
    Math.round(clamp(meanArch, 0, 2.5) * 45),
    Math.round(clamp(thumbLateralBalance, -1.5, 1.5) * 55),
  ];

  return {
    fingers,
    spreads,
    thumbContact: {
      zone,
      nearestJoint,
      nearestName: LANDMARK_NAMES[nearestJoint]!,
      distance: Number(nearestDist.toFixed(2)),
    },
    orientation,
    scale,
    palmWidth: imgPalmWidth,
    bioVector,
  };
}

function oneEuroAlpha(dtSec: number, cutoffHz: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / Math.max(dtSec, 1e-3));
}

/**
 * Adaptive One-Euro 3D landmark smoother with isolated single-joint spike damping.
 * Suppresses MediaPipe jitter during held signs while staying responsive during fast handshape transitions.
 */
export function createLandmarkSmoother(minCutoff = 1.5, beta = 2.2, dCutoff = 1.5) {
  let prev: Point3[] | undefined;
  let prevVel: Point3[] | undefined;
  let prevTime = -Infinity;

  return {
    reset() {
      prev = undefined;
      prevVel = undefined;
      prevTime = -Infinity;
    },
    smooth(points: readonly Point3[] | undefined, timeMs: number): Point3[] | undefined {
      if (!validPoints(points)) {
        if (timeMs - prevTime > 220) {
          prev = undefined;
          prevVel = undefined;
        }
        return undefined;
      }
      if (!prev || !prevVel || timeMs <= prevTime || timeMs - prevTime > 260) {
        prev = points.map((p) => ({ x: p.x, y: p.y, z: p.z }));
        prevVel = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
        prevTime = timeMs;
        return prev.map((p) => ({ ...p }));
      }

      const dtSec = Math.max(0.008, (timeMs - prevTime) / 1000);
      prevTime = timeMs;
      const palm = Math.max(0.03, dist(prev[0]!, prev[9]!));
      const wristJump = dist(points[0]!, prev[0]!);
      // Detect real multi-finger posture transitions vs isolated random joint spikes.
      let bigTipJumps = 0;
      for (const tip of [4, 8, 12, 16, 20]) {
        if (dist(points[tip]!, prev[tip]!) > palm * 0.42) bigTipJumps++;
      }
      const clampIsolated = wristJump < palm * 0.3 && bigTipJumps <= 2;
      const aDeriv = oneEuroAlpha(dtSec, dCutoff);
      const out: Point3[] = new Array(21);

      for (let i = 0; i < 21; i++) {
        const cur = points[i]!;
        const p = prev[i]!;
        const v = prevVel[i]!;
        let tx = cur.x,
          ty = cur.y,
          tz = cur.z;
        if (i > 0 && clampIsolated) {
          const jump = dist(cur, p);
          if (jump > palm * 0.38) {
            const blend = (palm * 0.38) / jump;
            tx = p.x + (cur.x - p.x) * blend;
            ty = p.y + (cur.y - p.y) * blend;
            tz = p.z + (cur.z - p.z) * blend;
          }
        }
        const dx = (tx - p.x) / dtSec;
        const dy = (ty - p.y) / dtSec;
        const dz = (tz - p.z) / dtSec;
        const vx = v.x + aDeriv * (dx - v.x);
        const vy = v.y + aDeriv * (dy - v.y);
        const vz = v.z + aDeriv * (dz - v.z);
        prevVel[i] = { x: vx, y: vy, z: vz };

        const speedNorm = Math.hypot(vx, vy, vz * 0.5) / palm;
        const cutoff = minCutoff + beta * speedNorm;
        const alpha = oneEuroAlpha(dtSec, cutoff);
        const nx = p.x + alpha * (tx - p.x);
        const ny = p.y + alpha * (ty - p.y);
        const nz = p.z + alpha * (tz - p.z);
        prev[i] = { x: nx, y: ny, z: nz };
        out[i] = { x: nx, y: ny, z: nz };
      }
      return out;
    },
  };
}
