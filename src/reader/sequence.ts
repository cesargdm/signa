import {
  bodyMismatchPenalty,
  handInBodySpace,
  summarizeObservedBody,
  type BodyLandmarks,
  type BodySpacePoint,
  type SignBodyProfile,
} from "../core/cues";
import type { Point3 } from "./features";

export type Observation = { time: number; hands: Point3[][]; body?: BodyLandmarks };

export type SequenceCandidate = {
  label: string;
  confidence: number;
  distance: number;
};

export type SequenceResult = {
  word: string;
  confidence: number;
  candidates: SequenceCandidate[];
};
const bins = 8;
// Each hand contributes a wrist offset and six wrist-relative 3D landmarks per bin.
const width = 20;
const stride = width * 2;

function palm(hand: Point3[]) {
  const a = hand[0]!,
    b = hand[9]!;
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function validHand(points: Point3[]) {
  return (
    points.length === 21 &&
    points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) &&
    palm(points) > 1e-6
  );
}

// Bridge brief 1–3 frame tracking dropouts (plus 1-frame boundary dropouts) in two-hand segments
// without altering genuine one-hand signs or transitions.
function bridgeDropouts(frames: Observation[]): Observation[] {
  const out = frames.map((f) => ({ time: f.time, hands: f.hands, body: f.body }));
  const lerpHand = (a: Point3[], b: Point3[], t: number): Point3[] =>
    a.map((p, k) => ({
      x: p.x + (b[k]!.x - p.x) * t,
      y: p.y + (b[k]!.y - p.y) * t,
      z: p.z + (b[k]!.z - p.z) * t,
    }));
  let i = 1;
  while (i < out.length - 1) {
    if (out[i]!.hands.length !== 1 || out[i - 1]!.hands.length !== 2) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j]!.hands.length === 1 && j - i < 3) j++;
    if (j < out.length && out[j]!.hands.length === 2) {
      const prev = out[i - 1]!,
        next = out[j]!;
      const dt = next.time - prev.time;
      if (dt > 0 && dt <= 450) {
        for (let k = i; k < j; k++) {
          const cur = out[k]!;
          const h = cur.hands[0]!;
          const t = (cur.time - prev.time) / dt;
          const m0 = lerpHand(prev.hands[0]!, next.hands[0]!, t);
          const m1 = lerpHand(prev.hands[1]!, next.hands[1]!, t);
          const d0 = Math.hypot(h[0]!.x - m0[0]!.x, h[0]!.y - m0[0]!.y);
          const d1 = Math.hypot(h[0]!.x - m1[0]!.x, h[0]!.y - m1[0]!.y);
          cur.hands = d0 <= d1 ? [h, m1] : [m0, h];
        }
      }
    }
    i = j + 1;
  }
  // Carry partner hand across an isolated 1-frame dropout on the first or last frame of a 2-hand sign.
  if (out.length >= 3) {
    if (
      out[0]!.hands.length === 1 &&
      out[1]!.hands.length === 2 &&
      out[2]!.hands.length === 2 &&
      out[1]!.time - out[0]!.time <= 180
    ) {
      const h = out[0]!.hands[0]!,
        n0 = out[1]!.hands[0]!,
        n1 = out[1]!.hands[1]!;
      const d0 = Math.hypot(h[0]!.x - n0[0]!.x, h[0]!.y - n0[0]!.y);
      const d1 = Math.hypot(h[0]!.x - n1[0]!.x, h[0]!.y - n1[0]!.y);
      out[0]!.hands = d0 <= d1 ? [h, n1] : [n0, h];
    }
    const last = out.length - 1;
    if (
      out[last]!.hands.length === 1 &&
      out[last - 1]!.hands.length === 2 &&
      out[last - 2]!.hands.length === 2 &&
      out[last]!.time - out[last - 1]!.time <= 180
    ) {
      const h = out[last]!.hands[0]!,
        p0 = out[last - 1]!.hands[0]!,
        p1 = out[last - 1]!.hands[1]!;
      const d0 = Math.hypot(h[0]!.x - p0[0]!.x, h[0]!.y - p0[0]!.y);
      const d1 = Math.hypot(h[0]!.x - p1[0]!.x, h[0]!.y - p1[0]!.y);
      out[last]!.hands = d0 <= d1 ? [h, p1] : [p0, h];
    }
  }
  return out;
}

export function describeSequence(frames: Observation[], mirror = false) {
  frames = bridgeDropouts(frames);
  const scales = frames.flatMap((f) => f.hands.map(palm)).sort((a, b) => a - b);
  if (scales.length === 0) return new Float32Array(stride * bins);
  const unit = scales[Math.floor(scales.length / 2)]!;
  // Exclude leading and trailing rest without losing dips inside the sign.
  const high = Math.min(...frames.flatMap((f) => f.hands.map((h) => h[0]!.y)));
  const raised = (f: Observation) => f.hands.some((h) => h[0]!.y <= high + unit * 3.2);
  let end = frames.length;
  while (end && !raised(frames[end - 1]!)) end--;
  const startIdx = frames.findIndex(raised);
  const active = startIdx >= 0 ? frames.slice(startIdx, end) : frames;
  if (active.length >= 5) frames = active;
  const start = frames[0]!.time,
    span = Math.max(1, frames.at(-1)!.time - start);
  const values = new Float32Array(stride * bins);
  const center = frames.flatMap((f) => f.hands.map((h) => h[0]!));
  const cx = center.reduce((sum, p) => sum + p.x, 0) / center.length;
  const cy = center.reduce((sum, p) => sum + p.y, 0) / center.length;
  for (let i = 0; i < bins; i++) {
    const at = start + (span * (i + 0.5)) / bins;
    let total = 0;
    for (const { time, hands } of frames) {
      const weight = Math.max(0, 1 - (Math.abs(at - time) * bins) / (span * 1.35));
      if (!weight) continue;
      total += weight;
      for (let j = 0; j < hands.length; j++) {
        const hand = hands[mirror ? hands.length - 1 - j : j]!,
          wrist = hand[0]!;
        const scale = Math.max(unit * 0.6, palm(hand));
        let k = i * stride + j * width;
        const add = (v: number) => {
          values[k] = values[k]! + weight * v;
          k++;
        };
        add(((wrist.x - cx) / unit) * (mirror ? -1 : 1));
        add((wrist.y - cy) / unit);
        for (const id of [9, 4, 8, 12, 16, 20]) {
          const p = hand[id]!;
          add(((p.x - wrist.x) / scale) * (mirror ? -1 : 1));
          add((p.y - wrist.y) / scale);
          add(((p.z - wrist.z) * 0.6) / scale);
        }
      }
    }
    if (total) for (let j = i * stride; j < (i + 1) * stride; j++) values[j] = values[j]! / total;
  }
  return values;
}

type SeqFeatures = {
  shapes: Float32Array;
  vel: Float32Array;
  disp: Float32Array;
  vNorm: Float32Array;
  dNorm: Float32Array;
  wristMotion: number;
  poseMotion: number;
};

const featureCache = new WeakMap<Float32Array, SeqFeatures>();

function featuresOf(raw: Float32Array): SeqFeatures {
  const cached = featureCache.get(raw);
  if (cached) return cached;
  const shapes = new Float32Array(bins * 22);
  const vel = new Float32Array(bins * 4);
  const disp = new Float32Array(bins * 4);
  const vNorm = new Float32Array(2);
  const dNorm = new Float32Array(2);
  const active = new Uint8Array(bins * 2);
  const startX = [0, 0];
  const startY = [0, 0];
  const hasStart = [false, false];
  let wristMotion = 0;
  let poseMotion = 0;

  for (let b = 0; b < bins; b++) {
    for (let s = 0; s < 2; s++) {
      const off = b * stride + s * width;
      let energy = 0;
      for (let k = 2; k < width; k++) energy += Math.abs(raw[off + k]!);
      if (energy < 0.2) continue;
      active[b * 2 + s] = 1;
      if (b > 0 && active[(b - 1) * 2 + s]) {
        const poff = (b - 1) * stride + s * width;
        wristMotion += Math.hypot(raw[off]! - raw[poff]!, raw[off + 1]! - raw[poff + 1]!);
        let lmDiff2 = 0;
        for (let k = 2; k < width; k++) lmDiff2 += (raw[off + k]! - raw[poff + k]!) ** 2;
        poseMotion += Math.sqrt(lmDiff2);
      }
      if (!hasStart[s]) {
        startX[s] = raw[off]!;
        startY[s] = raw[off + 1]!;
        hasStart[s] = true;
      }
      const dx = raw[off]! - startX[s]!;
      const dy = raw[off + 1]! - startY[s]!;
      disp[b * 4 + s * 2] = dx;
      disp[b * 4 + s * 2 + 1] = dy;
      dNorm[s] = dNorm[s]! + dx * dx + dy * dy;

      const so = b * 22 + s * 11;
      for (let t = 0; t < 5; t++) {
        const p = off + 2 + (t + 1) * 3;
        shapes[so + t] = Math.hypot(raw[p]!, raw[p + 1]!, raw[p + 2]!);
      }
      const tx = raw[off + 5]!,
        ty = raw[off + 6]!,
        tz = raw[off + 7]!;
      for (let t = 0; t < 4; t++) {
        const p = off + 8 + t * 3;
        shapes[so + 5 + t] = Math.hypot(raw[p]! - tx, raw[p + 1]! - ty, raw[p + 2]! - tz);
      }
      shapes[so + 9] = Math.hypot(
        raw[off + 8]! - raw[off + 11]!,
        raw[off + 9]! - raw[off + 12]!,
        raw[off + 10]! - raw[off + 13]!,
      );
      shapes[so + 10] = Math.hypot(
        raw[off + 11]! - raw[off + 14]!,
        raw[off + 12]! - raw[off + 15]!,
        raw[off + 13]! - raw[off + 16]!,
      );
    }
  }
  for (let b = 0; b < bins; b++) {
    const prev = Math.max(0, b - 1),
      next = Math.min(bins - 1, b + 1);
    const dt = next - prev;
    for (let s = 0; s < 2; s++) {
      if (active[prev * 2 + s] && active[next * 2 + s]) {
        const vx = (raw[next * stride + s * width]! - raw[prev * stride + s * width]!) / dt;
        const vy = (raw[next * stride + s * width + 1]! - raw[prev * stride + s * width + 1]!) / dt;
        vel[b * 4 + s * 2] = vx;
        vel[b * 4 + s * 2 + 1] = vy;
        vNorm[s] = vNorm[s]! + vx * vx + vy * vy;
      }
    }
  }
  vNorm[0] = Math.sqrt(vNorm[0]!);
  vNorm[1] = Math.sqrt(vNorm[1]!);
  dNorm[0] = Math.sqrt(dNorm[0]!);
  dNorm[1] = Math.sqrt(dNorm[1]!);
  const result = { shapes, vel, disp, vNorm, dNorm, wristMotion, poseMotion };
  featureCache.set(raw, result);
  return result;
}

// Reject stationary or tiny-jitter holds when the matched reference relies on real movement.
function motionConsistent(inputFeat: SeqFeatures, bestRef: Float32Array, primaryRef: Float32Array): boolean {
  const refFeat = featuresOf(bestRef);
  const primFeat = featuresOf(primaryRef);
  const refWrist = Math.max(refFeat.wristMotion, primFeat.wristMotion * 0.5);
  const refPose = Math.max(refFeat.poseMotion, primFeat.poseMotion * 0.5);
  const refTotal = refWrist + refPose;
  if (refTotal < 0.6) return true;
  const inTotal = inputFeat.wristMotion + inputFeat.poseMotion;
  if (inTotal < Math.max(0.42, refTotal * 0.22)) return false;
  if (
    refWrist >= 0.85 &&
    inputFeat.wristMotion < Math.min(0.28, refWrist * 0.16) &&
    inputFeat.poseMotion < refPose * 0.35
  ) {
    return false;
  }
  return true;
}

function rotateView(raw: Float32Array, yaw: number, pitch: number): Float32Array {
  const out = new Float32Array(raw.length);
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  for (let b = 0; b < bins; b++) {
    for (let s = 0; s < 2; s++) {
      const off = b * stride + s * width;
      out[off] = raw[off]! * cy;
      out[off + 1] = raw[off + 1]! * cp;
      for (let lm = 0; lm < 6; lm++) {
        const p = off + 2 + lm * 3;
        const x = raw[p]!,
          y = raw[p + 1]!,
          z = raw[p + 2]! / 0.6;
        const x1 = x * cy - z * sy;
        const z1 = x * sy + z * cy;
        out[p] = x1;
        out[p + 1] = y * cp - z1 * sp;
        out[p + 2] = (y * sp + z1 * cp) * 0.6;
      }
    }
  }
  return out;
}

function swapSlots(raw: Float32Array): Float32Array {
  const out = new Float32Array(raw.length);
  for (let b = 0; b < bins; b++) {
    const off = b * stride;
    out.set(raw.subarray(off + width, off + stride), off);
    out.set(raw.subarray(off, off + width), off + width);
  }
  return out;
}

const costMat = new Float64Array(bins * bins);
const dpBuf = new Float64Array(bins * bins);
const stepBuf = new Uint8Array(bins * bins);

function distanceCore(
  a: Float32Array,
  b: Float32Array,
  fa: SeqFeatures,
  fb: SeqFeatures,
  gRoll: number,
  localLim: number,
): number {
  const sa = fa.shapes,
    sb = fb.shapes,
    va = fa.vel,
    vb = fb.vel;
  const cg = Math.cos(gRoll),
    sg = Math.sin(gRoll);

  let e1 = 0;
  for (let i = 0; i < bins; i++) {
    let best = Infinity;
    const jLo = Math.max(0, i - 2);
    const jHi = Math.min(bins - 1, i + 2);
    for (let j = jLo; j <= jHi; j++) {
      let total = 0;
      for (let s = 0; s < 2; s++) {
        let dot = 1.5,
          cross = 0,
          handCost = 0;
        const ao = i * stride + s * width;
        const bo = j * stride + s * width;
        const wx = a[ao]! * cg - a[ao + 1]! * sg;
        const wy = a[ao]! * sg + a[ao + 1]! * cg;
        const bx = b[bo]!,
          by = b[bo + 1]!;
        handCost += 0.14 * ((wx - bx) ** 2 + (wy - by) ** 2);
        dot += 0.14 * (wx * bx + wy * by);
        cross += 0.14 * (wx * by - wy * bx);
        for (let lm = 0; lm < 6; lm++) {
          const ap = ao + 2 + lm * 3;
          const bp = bo + 2 + lm * 3;
          const x = a[ap]! * cg - a[ap + 1]! * sg;
          const y = a[ap]! * sg + a[ap + 1]! * cg;
          const z = a[ap + 2]!;
          const rx = b[bp]!,
            ry = b[bp + 1]!,
            rz = b[bp + 2]!;
          handCost += (x - rx) ** 2 + (y - ry) ** 2 + (z - rz) ** 2;
          dot += x * rx + y * ry;
          cross += x * ry - y * rx;
        }
        const localRoll = Math.min(localLim, Math.atan2(Math.abs(cross), Math.max(1e-3, dot)));
        handCost += 2 * (dot * (1 - Math.cos(localRoll)) - Math.abs(cross) * Math.sin(localRoll));
        const vo = i * 4 + s * 2,
          vbo = j * 4 + s * 2;
        const vax = va[vo]! * cg - va[vo + 1]! * sg;
        const vay = va[vo]! * sg + va[vo + 1]! * cg;
        handCost += 0.3 * Math.min(4, (vax - vb[vbo]!) ** 2 + (vay - vb[vbo + 1]!) ** 2);
        const sao = i * 22 + s * 11,
          sbo = j * 22 + s * 11;
        let sc = 0;
        for (let f = 0; f < 11; f++) sc += (sa[sao + f]! - sb[sbo + f]!) ** 2;
        handCost += 0.4 * sc;
        total += Math.min(Math.max(0, handCost), 5.6);
      }
      const cell = Math.sqrt(total) + (i === j ? 0 : 0.02);
      costMat[i * bins + j] = cell;
      if (cell < best) best = cell;
    }
    e1 += best;
  }

  let e2 = 0;
  for (let j = 0; j < bins; j++) {
    let best = Infinity;
    const iLo = Math.max(0, j - 2);
    const iHi = Math.min(bins - 1, j + 2);
    for (let i = iLo; i <= iHi; i++) {
      const cell = costMat[i * bins + j]!;
      if (cell < best) best = cell;
    }
    e2 += best;
  }

  // Blend symmetric band matching (shift-tolerant) with monotonic banded DTW (order-preserving).
  dpBuf.fill(1e9);
  dpBuf[0] = costMat[0]!;
  stepBuf[0] = 1;
  dpBuf[1] = costMat[1]! + 0.14;
  stepBuf[1] = 1;
  dpBuf[bins] = costMat[bins]! + 0.14;
  stepBuf[bins] = 1;
  for (let i = 0; i < bins; i++) {
    const jLo = Math.max(0, i - 2);
    const jHi = Math.min(bins - 1, i + 2);
    for (let j = jLo; j <= jHi; j++) {
      if ((i === 0 && j <= 1) || (i === 1 && j === 0)) continue;
      let bp = 1e9,
        bs = 1;
      if (i > 0 && j > 0) {
        const d = dpBuf[(i - 1) * bins + (j - 1)]!;
        if (d < bp) {
          bp = d;
          bs = stepBuf[(i - 1) * bins + (j - 1)]! + 1;
        }
      }
      if (i > 0) {
        const d = dpBuf[(i - 1) * bins + j]! + 0.03;
        if (d < bp) {
          bp = d;
          bs = stepBuf[(i - 1) * bins + j]! + 1;
        }
      }
      if (j > 0) {
        const d = dpBuf[i * bins + (j - 1)]! + 0.03;
        if (d < bp) {
          bp = d;
          bs = stepBuf[i * bins + (j - 1)]! + 1;
        }
      }
      dpBuf[i * bins + j] = bp + costMat[i * bins + j]!;
      stepBuf[i * bins + j] = bs;
    }
  }
  const dtwAvg = Math.min(
    dpBuf[63]! / stepBuf[63]!,
    (dpBuf[62]! + 0.14) / stepBuf[62]!,
    (dpBuf[55]! + 0.14) / stepBuf[55]!,
  );
  const symAvg = (e1 + e2) / (bins * 2);
  const avg = 0.62 * symAvg + 0.38 * dtwAvg;

  // Direction-correlation penalties reject opposite trajectories (e.g. letter Z vs ELLA or open-set waves)
  // while staying invariant to signer amplitude differences.
  let pathPen = 0;
  for (let s = 0; s < 2; s++) {
    const na = fa.vNorm[s]!,
      nb = fb.vNorm[s]!;
    const minN = Math.min(na, nb),
      maxN = Math.max(na, nb);
    if (maxN > 0.5) {
      if (minN > 0.3) {
        let bestCos = -1;
        for (let sh = -1; sh <= 1; sh++) {
          let dotV = 0,
            a2 = 0,
            b2 = 0;
          for (let i = 0; i < bins; i++) {
            const j = i + sh;
            if (j < 0 || j >= bins) continue;
            const ax = va[i * 4 + s * 2]! * cg - va[i * 4 + s * 2 + 1]! * sg;
            const ay = va[i * 4 + s * 2]! * sg + va[i * 4 + s * 2 + 1]! * cg;
            const bx = vb[j * 4 + s * 2]!,
              by = vb[j * 4 + s * 2 + 1]!;
            dotV += ax * bx + ay * by;
            a2 += ax * ax + ay * ay;
            b2 += bx * bx + by * by;
          }
          if (a2 > 1e-4 && b2 > 1e-4) {
            bestCos = Math.max(bestCos, dotV / Math.sqrt(a2 * b2) - (sh === 0 ? 0 : 0.14));
          }
        }
        pathPen += 0.28 * Math.min(1, (minN - 0.3) / 0.55) * (1 - Math.max(-0.5, bestCos));
      } else {
        pathPen += 0.28 * 0.45 * Math.min(1, (maxN - 0.5) / 0.9);
      }
    }
    const minD = Math.min(fa.dNorm[s]!, fb.dNorm[s]!);
    if (minD > 0.6) {
      let dotD = 0,
        a2 = 0,
        b2 = 0;
      for (let i = 1; i < bins; i++) {
        const ax = fa.disp[i * 4 + s * 2]! * cg - fa.disp[i * 4 + s * 2 + 1]! * sg;
        const ay = fa.disp[i * 4 + s * 2]! * sg + fa.disp[i * 4 + s * 2 + 1]! * cg;
        const bx = fb.disp[i * 4 + s * 2]!,
          by = fb.disp[i * 4 + s * 2 + 1]!;
        dotD += ax * bx + ay * by;
        a2 += ax * ax + ay * ay;
        b2 += bx * bx + by * by;
      }
      if (a2 > 1e-4 && b2 > 1e-4) {
        pathPen += 0.2 * Math.min(1, (minD - 0.6) / 1.0) * (1 - Math.max(-0.5, dotD / Math.sqrt(a2 * b2)));
      }
    }
  }
  return (avg * avg + 0.12 * gRoll * gRoll + pathPen) / stride;
}

function distance(a: Float32Array, b: Float32Array): number {
  const fa = featuresOf(a),
    fb = featuresOf(b);
  let bestScore = -Infinity,
    bestDot = 10,
    bestCross = 0;
  for (let shift = -2; shift <= 2; shift++) {
    let d = 10,
      c = 0;
    for (let i = 0; i < bins; i++) {
      const j = i + shift;
      if (j < 0 || j >= bins) continue;
      for (let s = 0; s < 2; s++) {
        const ao = i * stride + s * width,
          bo = j * stride + s * width;
        d += 0.14 * (a[ao]! * b[bo]! + a[ao + 1]! * b[bo + 1]!);
        c += 0.14 * (a[ao]! * b[bo + 1]! - a[ao + 1]! * b[bo]!);
        for (let lm = 0; lm < 6; lm++) {
          const ap = ao + 2 + lm * 3,
            bp = bo + 2 + lm * 3;
          d += a[ap]! * b[bp]! + a[ap + 1]! * b[bp + 1]!;
          c += a[ap]! * b[bp + 1]! - a[ap + 1]! * b[bp]!;
        }
      }
    }
    const mag = Math.hypot(d, c);
    if (mag > bestScore) {
      bestScore = mag;
      bestDot = d;
      bestCross = c;
    }
  }
  const gRoll = Math.max(-0.64, Math.min(0.64, Math.atan2(bestCross, Math.max(1e-3, bestDot))));
  const dZero = distanceCore(a, b, fa, fb, 0, 0.35);
  if (Math.abs(gRoll) < 0.16) return dZero;
  return Math.min(dZero, distanceCore(a, b, fa, fb, gRoll, 0.24));
}

// Leak-free pairwise & per-recording neighborhood caches for local-scaling CSLS hubness normalization.
const pairCache = new WeakMap<Float32Array, WeakMap<Float32Array, number>>();
const hubCache = new WeakMap<Map<string, Float32Array[]>, WeakMap<Float32Array, number>>();

function cachedRefDistance(a: Float32Array, b: Float32Array): number {
  let row = pairCache.get(a);
  if (row) {
    const hit = row.get(b);
    if (hit !== undefined) return hit;
  } else {
    row = new WeakMap();
    pairCache.set(a, row);
  }
  const d = distance(a, b);
  row.set(b, d);
  return d;
}

function refHubness(ref: Float32Array, label: string, models: Map<string, Float32Array[]>): number {
  let modelCache = hubCache.get(models);
  if (modelCache) {
    const hit = modelCache.get(ref);
    if (hit !== undefined) return hit;
  } else {
    modelCache = new WeakMap();
    hubCache.set(models, modelCache);
  }
  // Measure the exact matched recording's 5-NN distance to other labels (using mean per other label
  // so the radius stays scale-invariant whether a dictionary has 1, 2, or 4 recordings per word,
  // and one outlier variant can never distort another recording's neighborhood scale).
  const nearest: number[] = [];
  for (const [other, oRefs] of models) {
    if (other === label || oRefs.length === 0) continue;
    let pairSum = 0;
    for (let j = 0; j < oRefs.length; j++) pairSum += cachedRefDistance(ref, oRefs[j]!);
    const meanPair = pairSum / oRefs.length;
    if (Number.isFinite(meanPair)) nearest.push(meanPair);
  }
  nearest.sort((a, b) => a - b);
  const k = Math.min(5, nearest.length);
  let sum = 0;
  for (let m = 0; m < k; m++) sum += nearest[m]!;
  const val = k > 0 ? sum / k : 0.05;
  modelCache.set(ref, val);
  return val;
}

const STAGE2_ANGLES: readonly [number, number, number][] = [
  [-0.42, 0, 0.002],
  [0.42, 0, 0.002],
  [0, -0.32, 0.0018],
  [0, 0.32, 0.0018],
  [-0.36, -0.26, 0.003],
  [-0.36, 0.26, 0.003],
  [0.36, -0.26, 0.003],
  [0.36, 0.26, 0.003],
];

function seqConfidence(ratio: number): number {
  return Math.round(Math.max(0, Math.min(100, 100 * Math.exp(-Math.pow(ratio / 0.85, 2.2)))));
}

/** Matches a recorded sequence of 1- or 2-hand observations against reference word models. */
export function analyzeSequence(
  frames: Observation[],
  models: Map<string, Float32Array[]>,
  bodyProfiles?: Map<string, SignBodyProfile>,
): SequenceResult {
  if (frames.length < 5 || frames.at(-1)!.time - frames[0]!.time < 220 || models.size === 0) {
    return { word: "", confidence: 0, candidates: [] };
  }
  const input = describeSequence(frames, false);
  const mirrored = describeSequence(frames, true);

  // When head/shoulder landmarks are available on enough frames, extract body-space cues to disambiguate candidates.
  let observedBody: ReturnType<typeof summarizeObservedBody>;
  if (bodyProfiles && bodyProfiles.size > 0) {
    const bodySamples: BodySpacePoint[] = [];
    for (const f of frames) {
      if (!f.body || !f.hands.length) continue;
      // Pick the highest hand in frame (dominant active hand for head/shoulder contact signs).
      let bestHand = f.hands[0]!;
      for (let i = 1; i < f.hands.length; i++) {
        if (f.hands[i]![9]!.y < bestHand[9]!.y) bestHand = f.hands[i]!;
      }
      const palmPt = bestHand[9]!;
      const tipPt = bestHand[8]!;
      bodySamples.push(handInBodySpace({ x: (palmPt.x + tipPt.x) * 0.5, y: (palmPt.y + tipPt.y) * 0.5 }, f.body));
    }
    if (bodySamples.length >= Math.max(3, frames.length * 0.3)) {
      observedBody = summarizeObservedBody(bodySamples);
    }
  }

  const two = frames.filter((f) => f.hands.length === 2).length >= frames.length * 0.3;
  const bodyWeight = two ? 0.042 : 0.032;
  const swapped = two ? swapSlots(input) : undefined;
  const swappedMirrored = two ? swapSlots(mirrored) : undefined;

  // Stage 1: coarse alignment across all labels (including slot-swapped views for crossed-start 2-hand signs).
  const ranked: {
    label: string;
    d: number;
    scaled: number;
    rR: number;
    bodyPen: number;
    bestRef: Float32Array;
    refs: Float32Array[];
  }[] = [];
  for (const [label, refs] of models) {
    if (refs.length === 0) continue;
    let d = Infinity;
    let bestRef = refs[0]!;
    for (let r = 0; r < refs.length; r++) {
      const ref = refs[r]!;
      let rd = Math.min(distance(input, ref), distance(mirrored, ref));
      if (swapped && swappedMirrored) {
        const d3 = distance(swapped, ref) + 0.002;
        const d4 = distance(swappedMirrored, ref) + 0.002;
        if (d3 < rd) rd = d3;
        if (d4 < rd) rd = d4;
      }
      if (rd < d) {
        d = rd;
        bestRef = ref;
      }
    }
    const expectedBody = observedBody ? bodyProfiles?.get(label) : undefined;
    const bodyPen = observedBody && expectedBody ? bodyMismatchPenalty(observedBody, expectedBody) * bodyWeight : 0;
    const totalD = d + bodyPen;
    if (Number.isFinite(totalD)) ranked.push({ label, d: totalD, scaled: totalD, rR: 0.05, bodyPen, bestRef, refs });
  }
  ranked.sort((a, b) => a.d - b.d);

  // Stage 2: refine top-18 shortlist across 3D yaw/pitch views.
  const views: { v: Float32Array; pen: number }[] = [];
  for (const [yaw, pitch, pen] of STAGE2_ANGLES) {
    views.push({ v: rotateView(input, yaw, pitch), pen });
    views.push({ v: rotateView(mirrored, yaw, pitch), pen });
  }
  if (swapped && swappedMirrored) {
    for (const [yaw, pitch, pen] of STAGE2_ANGLES.slice(0, 4)) {
      views.push({ v: rotateView(swapped, yaw, pitch), pen: pen + 0.002 });
      views.push({ v: rotateView(swappedMirrored, yaw, pitch), pen: pen + 0.002 });
    }
  }
  const topN = Math.min(18, ranked.length);
  for (let i = 0; i < topN; i++) {
    const item = ranked[i]!;
    for (let r = 0; r < item.refs.length; r++) {
      const ref = item.refs[r]!;
      for (let v = 0; v < views.length; v++) {
        const cand = distance(views[v]!.v, ref) + views[v]!.pen + item.bodyPen;
        if (cand < item.d) {
          item.d = cand;
          item.bestRef = ref;
        }
      }
    }
    item.scaled = item.d;
  }
  ranked.sort((a, b) => a.d - b.d);

  const bestRaw = ranked[0];
  if (!bestRaw) return { word: "", confidence: 0, candidates: [] };

  let word = "";
  let confRatio = bestRaw.d / (two ? 0.145 : 0.048);
  const inputFeat = featuresOf(input);

  if (ranked.length >= 8) {
    // Local-scaling CSLS: normalize each shortlisted label by its matched recording's 5-NN neighborhood radius
    // so sparse wide-energy 2-hand signs aren't crushed and dense hub words can't steal noisy inputs.
    let qSum = 0;
    for (let i = 1; i <= 5; i++) qSum += ranked[i]!.d;
    const rQ = Math.max(1e-4, qSum / 5);
    for (let i = 0; i < topN; i++) {
      const item = ranked[i]!;
      item.rR = Math.max(0.015, refHubness(item.bestRef, item.label, models));
      item.scaled = item.d / Math.pow(item.rR, 0.58);
    }
    const shortlist = ranked.slice(0, topN).sort((a, b) => a.scaled - b.scaled);
    for (let i = 0; i < topN; i++) ranked[i] = shortlist[i]!;

    const best = ranked[0]!;
    const next = ranked[1]!;
    let bgSum = 0;
    for (let i = 1; i <= 5; i++) bgSum += ranked[i]!.scaled;
    const bgS = bgSum / 5;
    const rSelf = best.d / best.rR;
    const rQuery = best.d / rQ;
    const absLim = two ? 0.22 : 0.056;
    const accepted =
      best.d < absLim &&
      rSelf < 0.92 &&
      rQuery < 0.83 &&
      rSelf * rQuery < 0.64 &&
      best.scaled < next.scaled * (0.98 - 0.12 * rSelf) &&
      best.scaled < bgS * (0.83 - 0.08 * rSelf) &&
      motionConsistent(inputFeat, best.bestRef, best.refs[0]!);
    if (accepted) word = best.label;
    confRatio = Math.sqrt(Math.max(0, rSelf * rQuery));
  } else {
    const next = ranked[1];
    const limit = two ? 0.145 : 0.048;
    const loss = bestRaw.d / limit;
    if (
      loss < 1 &&
      (!next || bestRaw.d < next.d * (0.93 - 0.24 * loss)) &&
      motionConsistent(inputFeat, bestRaw.bestRef, bestRaw.refs[0]!)
    ) {
      word = bestRaw.label;
    }
    confRatio = loss;
  }

  return {
    word,
    confidence: seqConfidence(confRatio),
    candidates: ranked.slice(0, 5).map((item) => ({
      label: item.label,
      confidence: seqConfidence(ranked.length >= 8 ? item.d / item.rR : item.d / (two ? 0.145 : 0.048)),
      distance: Number(item.d.toFixed(4)),
    })),
  };
}

export function matchSequence(
  frames: Observation[],
  models: Map<string, Float32Array[]>,
  bodyProfiles?: Map<string, SignBodyProfile>,
) {
  return analyzeSequence(frames, models, bodyProfiles).word;
}
