import {
  BufferAttribute,
  BufferGeometry,
  MathUtils,
  Mesh,
  Quaternion,
  Vector3,
  type Material,
  type SkinnedMesh,
} from "three";
import { FOREARM_LENGTH, SHOULDER } from "../core/body";

const FOREARM_RINGS = 30;
const BEND_SEGMENTS = 10;
const UPPER_RINGS = 7;
const RINGS = FOREARM_RINGS + BEND_SEGMENTS + 1 + UPPER_RINGS;
const FOLD_RING = FOREARM_RINGS + BEND_SEGMENTS / 2;
const SIDES = 32;
const WRIST_HALF_WIDTH = 0.028;
const WRIST_HALF_DEPTH = 0.0197;
/** Straight length on each side of the elbow that shares the bend with the joint rings. */
const HINGE = 0.014;
/** Length over which the outer skin stretches around the elbow. */
const STRETCH_LOW = 0.05;
const STRETCH_HIGH = 0.045;
/** Length on each side of the elbow over which the inner skin gathers into the fold. */
const FOLD = 0.1;
const UPPER_LENGTH = 0.15;

const COS_PHI = new Float32Array(SIDES);
const SIN_PHI = new Float32Array(SIDES);
for (let s = 0; s < SIDES; s++) {
  const phi = (s / SIDES) * Math.PI * 2;
  COS_PHI[s] = Math.cos(phi);
  SIN_PHI[s] = Math.sin(phi);
}

const smooth = MathUtils.smoothstep;
const gauss = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

// Distance of each ring from the elbow along the straight arm: negative toward the wrist.
const ALONG = new Float32Array(RINGS);
for (let r = 0; r < RINGS; r++) {
  const k = r - FOREARM_RINGS;
  if (k < 0) {
    // Denser rings near the wrist and the elbow, where the skin bends.
    const u = r / FOREARM_RINGS;
    const eased = u - 0.045 * Math.sin(2 * Math.PI * u);
    ALONG[r] = -FOREARM_LENGTH + eased * (FOREARM_LENGTH - HINGE);
  } else if (k <= BEND_SEGMENTS) ALONG[r] = -HINGE + (2 * HINGE * k) / BEND_SEGMENTS;
  else {
    const u = (k - BEND_SEGMENTS) / UPPER_RINGS;
    ALONG[r] = HINGE + (UPPER_LENGTH - HINGE) * (0.55 * u + 0.45 * u * u);
  }
}

// Half extents of the cross-section in the hand's frame: across the wrist and through it.
const HAND_W = new Float32Array(RINGS);
const HAND_D = new Float32Array(RINGS);
// Half extents in the elbow's frame: along the hinge axis, toward the crook and toward the point of the elbow.
const HINGE_W = new Float32Array(RINGS);
const HINGE_IN = new Float32Array(RINGS);
const HINGE_OUT = new Float32Array(RINGS);
const FOLLOW_HAND = new Float32Array(RINGS);

for (let r = 0; r < RINGS; r++) {
  const s = ALONG[r]!;
  const t = MathUtils.clamp((s + FOREARM_LENGTH) / FOREARM_LENGTH, 0, 1);
  // The forearm widens steadily from the wrist to the muscle bellies below the elbow.
  const grow = smooth(t, 0.02, 0.78);
  const belly = gauss(t, 0.74, 0.2) * smooth(t, 0.1, 0.4);
  HAND_W[r] = WRIST_HALF_WIDTH + 0.0105 * grow + 0.0018 * belly;
  HAND_D[r] = WRIST_HALF_DEPTH + 0.0125 * grow + 0.0022 * belly;
  FOLLOW_HAND[r] = 1 - smooth(t, 0.3, 0.92);

  const up = smooth(s, 0.0, 0.1);
  const down = smooth(-s, 0.0, 0.2);
  // Epicondyles make the elbow wider than it is deep.
  HINGE_W[r] = 0.0375 + 0.002 * gauss(s, 0.008, 0.02) + 0.002 * up - 0.006 * down + 0.0025 * belly;
  // Inside the sleeve the section is round and centred again.
  const cuff = smooth(s, 0.1, UPPER_LENGTH);
  const front = 0.03 + 0.011 * up + 0.007 * belly - 0.004 * down;
  const rear = 0.029 + 0.011 * up + 0.0015 * belly - 0.005 * down;
  HINGE_IN[r] = front + (0.039 - front) * cuff;
  HINGE_OUT[r] = rear + (0.039 - rear) * cuff;
  HINGE_W[r] = HINGE_W[r]! + (0.039 - HINGE_W[r]!) * cuff;
}

export const FEMALE_ARM_SCALE = 0.9;

const IDENTITY = new Quaternion();
const NEG_Z = new Vector3(0, 0, -1);
const LATERAL = new Vector3(-1, 0, 0);

const armUVs = new Float32Array(RINGS * SIDES * 2);
for (let r = 0; r < RINGS; r++) {
  for (let s = 0; s < SIDES; s++) {
    armUVs[(r * SIDES + s) * 2] = (s / SIDES) * 3;
    armUVs[(r * SIDES + s) * 2 + 1] = (ALONG[r]! / 0.22) * 3;
  }
}

/** A single skin surface from the hand boundary through the elbow to the sleeve. */
export function createForearm(material: Material) {
  const geometry = new BufferGeometry();
  const posArr = new Float32Array(RINGS * SIDES * 3);
  const normArr = new Float32Array(RINGS * SIDES * 3);
  const colArr = new Float32Array(RINGS * SIDES * 3).fill(1);
  const positions = new BufferAttribute(posArr, 3);
  const normals = new BufferAttribute(normArr, 3);
  const colors = new BufferAttribute(colArr, 3);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("normal", normals);
  geometry.setAttribute("uv", new BufferAttribute(armUVs, 2));
  geometry.setAttribute("color", colors);
  const index = new Uint16Array((RINGS - 1) * SIDES * 6);
  let ptr = 0;
  for (let r = 0; r < RINGS - 1; r++) {
    for (let s = 0; s < SIDES; s++) {
      const a = r * SIDES + s;
      const b = r * SIDES + ((s + 1) % SIDES);
      index[ptr++] = a;
      index[ptr++] = b;
      index[ptr++] = a + SIDES;
      index[ptr++] = b;
      index[ptr++] = b + SIDES;
      index[ptr++] = a + SIDES;
    }
  }
  geometry.setIndex(new BufferAttribute(index, 1));

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;

  const shaft = new Vector3();
  const upper = new Vector3();
  const tilt = new Quaternion();
  const seam = new Quaternion();
  const axisAtWrist = new Vector3();
  const wide = new Vector3();
  const deep = new Vector3();
  const hinge = new Vector3();
  const outer = new Vector3();
  const across = new Vector3();
  const fallback = new Vector3();
  const transport = new Quaternion();
  const invOrient = new Quaternion();
  const outSeam = new Quaternion();
  const v = new Vector3();
  const last = new Float64Array(17).fill(NaN);
  const key = new Float64Array(17);

  // Per-column directions of the cross-section, in the elbow frame.
  const colOut = new Float32Array(SIDES);
  const colLat = new Float32Array(SIDES);
  const colCore = new Float32Array(SIDES);

  return {
    mesh,
    /** `along` continues the hand. */
    update(
      wrist: Vector3,
      along: Vector3,
      elbow: Vector3,
      orientation: Quaternion,
      showUpperArm: boolean,
      female = false,
      shoulder = SHOULDER,
    ) {
      key[0] = wrist.x;
      key[1] = wrist.y;
      key[2] = wrist.z;
      key[3] = along.x;
      key[4] = along.y;
      key[5] = along.z;
      key[6] = elbow.x;
      key[7] = elbow.y;
      key[8] = elbow.z;
      key[9] = orientation.x;
      key[10] = orientation.y;
      key[11] = orientation.z;
      key[12] = orientation.w;
      key[13] = shoulder.x;
      key[14] = shoulder.y;
      key[15] = shoulder.z;
      key[16] = (showUpperArm ? 1 : 0) + (female ? 2 : 0);
      let same = true;
      for (let i = 0; i < key.length; i++) {
        if (last[i] !== key[i]) {
          same = false;
          last[i] = key[i]!;
        }
      }
      if (same) return outSeam.clone();
      const scale = female ? FEMALE_ARM_SCALE : 1;

      shaft.subVectors(elbow, wrist);
      const length = shaft.length() || FOREARM_LENGTH;
      shaft.divideScalar(length);
      // Split the bend between the palm heel and the forearm at their shared rim.
      tilt.setFromUnitVectors(along, shaft).slerp(IDENTITY, 0.48);
      seam.multiplyQuaternions(tilt, orientation);
      axisAtWrist.copy(along).applyQuaternion(tilt);
      upper.subVectors(shoulder, elbow).normalize();

      // Frame of the hand, carried onto the forearm.
      wide.copy(NEG_Z).applyQuaternion(seam);
      deep.crossVectors(axisAtWrist, wide).normalize();
      const rimWX = wide.x,
        rimWY = wide.y,
        rimWZ = wide.z;
      const rimDX = deep.x,
        rimDY = deep.y,
        rimDZ = deep.z;
      transport.setFromUnitVectors(axisAtWrist, shaft);
      wide.applyQuaternion(transport);
      deep.applyQuaternion(transport);

      const cosBend = MathUtils.clamp(shaft.dot(upper), -1, 1);
      const bend = showUpperArm ? Math.acos(cosBend) : 0;
      const half = bend / 2;
      const sinH = Math.sin(half);
      const cosH = Math.cos(half);
      const flex = smooth(bend, 0.2, 2.2);

      // Hinge axis. On a straight arm it runs across the body.
      hinge.crossVectors(shaft, upper);
      const strength = hinge.length();
      fallback.copy(LATERAL).addScaledVector(shaft, -LATERAL.dot(shaft));
      if (fallback.lengthSq() < 1e-4) fallback.copy(wide);
      fallback.normalize();
      if (!showUpperArm) hinge.copy(wide);
      else {
        if (strength > 1e-6) hinge.divideScalar(strength);
        const trust = smooth(strength, 0.02, 0.25);
        if (trust < 1) {
          if (strength <= 1e-6) hinge.copy(fallback);
          else hinge.lerp(fallback, 1 - trust);
          hinge.addScaledVector(shaft, -hinge.dot(shaft)).normalize();
        }
      }
      outer.crossVectors(shaft, hinge).normalize();
      // Bisector pointing out through the point of the elbow, and the direction across it.
      across.copy(shaft).multiplyScalar(cosH).addScaledVector(outer, -sinH);
      const outX = outer.x * cosH + shaft.x * sinH;
      const outY = outer.y * cosH + shaft.y * sinH;
      const outZ = outer.z * cosH + shaft.z * sinH;

      for (let s = 0; s < SIDES; s++) {
        const c = COS_PHI[s]!,
          sn = SIN_PHI[s]!;
        v.set(wide.x * c + deep.x * sn, wide.y * c + deep.y * sn, wide.z * c + deep.z * sn);
        colOut[s] = v.dot(outer);
        colLat[s] = v.dot(hinge);
      }

      const stretch = length / FOREARM_LENGTH;
      const tanH = sinH / Math.max(cosH, 0.05);
      // Deep flexion presses the soft tissue inside the crook flat.
      const squeeze = 0.4 * smooth(bend, 1.3, 2.6);
      const folded = smooth(bend, 0.3, 1.6);
      const corner = Math.min(0.2, 0.45 * (1 / Math.max(cosH, 0.3) - 1));
      const wristBend = Math.acos(MathUtils.clamp(axisAtWrist.dot(shaft), -1, 1));
      const wristSpan = 0.04 + 0.03 * Math.min(1, wristBend / 0.7);
      const span = STRETCH_LOW + STRETCH_HIGH;
      const coreW = HINGE_W[FOLD_RING]! * scale;
      const coreD = HINGE_IN[FOLD_RING]! * scale;
      for (let s = 0; s < SIDES; s++) {
        const co = colOut[s]!;
        colCore[s] = co < 0 ? (-co * (1 - squeeze)) / Math.sqrt((colLat[s]! / coreW) ** 2 + (co / coreD) ** 2) : 0;
      }

      for (let r = 0; r < RINGS; r++) {
        const s0 = ALONG[r]!;
        const fromWrist = (s0 + FOREARM_LENGTH) * stretch;
        const k = r - FOREARM_RINGS;
        const taper = 1 + (scale - 1) * smooth(fromWrist, 0, 0.07);
        const follow = FOLLOW_HAND[r]!;
        const hw = HAND_W[r]! * taper;
        const hd = HAND_D[r]! * taper;
        const gw = HINGE_W[r]! * taper;
        const cuff = 1 - smooth(s0, 0.1, UPPER_LENGTH);
        const gin =
          (HINGE_IN[r]! + flex * cuff * (0.006 * gauss(s0, 0.09, 0.04) + 0.0025 * gauss(s0, -0.075, 0.04))) * taper;
        const gout = HINGE_OUT[r]! * taper;
        // The rings leave the hand along its own axis and settle onto the forearm within a few centimetres.
        const w = Math.min(1, fromWrist / wristSpan);
        const settle = w * w * (3 - 2 * w);
        const bow = fromWrist * (1 - w) * (1 - w);
        const bx = (axisAtWrist.x - shaft.x) * bow;
        const by = (axisAtWrist.y - shaft.y) * bow;
        const bz = (axisAtWrist.z - shaft.z) * bow;
        const press = squeeze * gauss(s0, 0, 0.07) * cuff;
        const tip = taper * (0.0015 + 0.002 * flex) * gauss(s0, 0.006, 0.024);
        const knob = taper * 0.0028 * gauss(s0, 0.014, 0.018);
        const styloid = 0.0022 * gauss(fromWrist, 0.02, 0.011);
        const tone = smooth(fromWrist, 0, 0.07);
        const elbowTone = gauss(s0, 0.005, 0.028);
        const sleeve = smooth(s0, 0.06, UPPER_LENGTH);

        for (let s = 0; s < SIDES; s++) {
          const c = COS_PHI[s]!;
          const sn = SIN_PHI[s]!;
          const idx = (r * SIDES + s) * 3;
          if (r === 0) {
            const x = c * WRIST_HALF_WIDTH;
            const z = sn * WRIST_HALF_DEPTH;
            posArr[idx] = wrist.x + rimWX * x + rimDX * z;
            posArr[idx + 1] = wrist.y + rimWY * x + rimDY * z;
            posArr[idx + 2] = wrist.z + rimWZ * x + rimDZ * z;
            continue;
          }
          const co = colOut[s]!;
          const cl = colLat[s]!;

          // The head of the ulna shows on the back of the wrist, on the little finger's side.
          const bump = styloid * Math.max(0, -0.75 * c - 0.66 * sn) ** 6;
          const handR = Math.hypot(c * hw, sn * hd) + bump;
          const gd = co > 0 ? gout : gin;
          let hingeR = 1 / Math.sqrt((cl / gw) ** 2 + (co / gd) ** 2);
          // Point of the elbow behind, and the bony knob on the inner side.
          if (co > 0) hingeR += tip * co ** 8;
          if (cl < 0) hingeR += knob * cl ** 8;
          const radius = handR * follow + hingeR * (1 - follow);
          let o = co * radius;
          let l = cl * radius;
          let crease = 0;
          let px: number;
          let py: number;
          let pz: number;

          if (!showUpperArm && k >= 0) {
            // The signer's own view hides the sleeves, so round off the exposed elbow.
            const a = (k / (BEND_SEGMENTS + UPPER_RINGS)) * Math.PI * 0.5;
            const cap = Math.cos(a);
            const d = -HINGE + Math.sin(a) * (HINGE + 0.016);
            o *= cap;
            l *= cap;
            px = elbow.x + shaft.x * d + outer.x * o + hinge.x * l;
            py = elbow.y + shaft.y * d + outer.y * o + hinge.y * l;
            pz = elbow.z + shaft.z * d + outer.z * o + hinge.z * l;
          } else {
            let X: number;
            let Y: number;
            if (o >= 0) {
              // Skin outside the joint stretches around the hinge.
              const arc = o * bend;
              let d = s0;
              if (s0 >= STRETCH_HIGH) d = s0 + arc;
              else if (s0 > -STRETCH_LOW) d = ((s0 + STRETCH_LOW) / span) * (span + arc) - STRETCH_LOW;
              if (d <= 0) {
                X = d * cosH - o * sinH;
                Y = d * sinH + o * cosH;
              } else if (d < arc) {
                const f = d / arc;
                const a = f * bend - half;
                // The olecranon squares off the corner, a little toward the upper arm.
                const square = corner * Math.sin(Math.PI * f ** 1.25) ** 2 * smooth(o, 0, 0.03);
                const rr = o * (1 + square);
                X = rr * Math.sin(a);
                Y = rr * Math.cos(a);
              } else {
                d -= arc;
                X = d * cosH + o * sinH;
                Y = o * cosH - d * sinH;
              }
            } else {
              // Skin inside the crook gathers into a fold on the plane that bisects the joint.
              const depth = -o * (1 - press);
              l *= 1 + 0.15 * press;
              const a = Math.abs(s0);
              // All rings of a column share one crease, so the skin never doubles back.
              const core = colCore[s]!;
              const meet = Math.min(core * tanH, FOLD * 0.8);
              // Where the full fold would run too far, the tissue thins to meet sooner.
              const thinned = tanH > 1e-6 ? Math.min(core, meet / tanH) : core;
              const along = a < FOLD ? meet + (a / FOLD) * (FOLD - meet) : a;
              const side = s0 < 0 ? -1 : 1;
              const gap = 0.003 * smooth(core, 0, 0.01);
              if (a < FOLD) {
                const u = a / FOLD;
                const dd = thinned + (depth - thinned) * smooth(a, 0, FOLD);
                const floor = -(meet * sinH + thinned * cosH);
                X = side * Math.max(gap * u, along * cosH - dd * sinH);
                Y = Math.min(floor - 0.004 * u * smooth(core, 0, 0.01), -along * sinH - dd * cosH);
              } else {
                const open = along * cosH - depth * sinH;
                // Inside the sleeve the section is free again.
                X = side * (open + (Math.max(gap, open) - open) * (s0 > 0 ? cuff : 1));
                Y = -along * sinH - depth * cosH;
              }
              crease = (1 - smooth(along - meet, 0, 0.035)) * smooth(depth, 0.005, 0.028);
            }
            px = elbow.x + across.x * X + outX * Y + hinge.x * l;
            py = elbow.y + across.y * X + outY * Y + hinge.y * l;
            pz = elbow.z + across.z * X + outZ * Y + hinge.z * l;
          }

          if (w < 1) {
            // Undo the difference between the rim's frame and the forearm's frame.
            const x = c * radius;
            const z = sn * radius;
            const keep = 1 - settle;
            px += bx + keep * ((rimWX - wide.x) * x + (rimDX - deep.x) * z);
            py += by + keep * ((rimWY - wide.y) * x + (rimDY - deep.y) * z);
            pz += bz + keep * ((rimWZ - wide.z) * x + (rimDZ - deep.z) * z);
          }
          posArr[idx] = px;
          posArr[idx + 1] = py;
          posArr[idx + 2] = pz;

          // The back of the arm is a little darker than its inner side, and the elbow is ruddier.
          const back = tone * follow * Math.max(0, -sn) * 0.07 + tone * (1 - follow) * Math.max(0, co) * 0.05;
          const ruddy = elbowTone * Math.max(0, co) * 0.1;
          const fold = crease * folded * 0.4;
          const shade = (1 - back) * (1 - 0.4 * sleeve * sleeve);
          colArr[idx] = shade * (1 - fold * 0.75);
          colArr[idx + 1] = shade * (1 - ruddy) * (1 - fold);
          colArr[idx + 2] = shade * (1 - ruddy * 1.1) * (1 - fold * 1.1);
        }
      }

      for (let r = 0; r < RINGS; r++) {
        const lo = Math.max(0, r - 1) * SIDES;
        const hi = Math.min(RINGS - 1, r + 1) * SIDES;
        const base = r * SIDES;
        for (let s = 0; s < SIDES; s++) {
          const i = (base + s) * 3;
          if (r === 0) {
            const nx = COS_PHI[s]! / WRIST_HALF_WIDTH;
            const nz = SIN_PHI[s]! / WRIST_HALF_DEPTH;
            v.set(rimWX * nx + rimDX * nz, rimWY * nx + rimDY * nz, rimWZ * nx + rimDZ * nz).normalize();
            v.toArray(normArr, i);
            continue;
          }
          if (!showUpperArm && r === RINGS - 1) {
            shaft.toArray(normArr, i);
            continue;
          }
          const a = (base + ((s + SIDES - 1) % SIDES)) * 3;
          const b = (base + ((s + 1) % SIDES)) * 3;
          const p = (lo + s) * 3;
          const q = (hi + s) * 3;
          const ux = posArr[b]! - posArr[a]!;
          const uy = posArr[b + 1]! - posArr[a + 1]!;
          const uz = posArr[b + 2]! - posArr[a + 2]!;
          const tx = posArr[q]! - posArr[p]!;
          const ty = posArr[q + 1]! - posArr[p + 1]!;
          const tz = posArr[q + 2]! - posArr[p + 2]!;
          const nx = uy * tz - uz * ty;
          const ny = uz * tx - ux * tz;
          const nz = ux * ty - uy * tx;
          const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
          normArr[i] = nx * inv;
          normArr[i + 1] = ny * inv;
          normArr[i + 2] = nz * inv;
        }
      }
      positions.needsUpdate = true;
      normals.needsUpdate = true;
      colors.needsUpdate = true;
      return outSeam.multiplyQuaternions(invOrient.copy(orientation).invert(), seam).clone();
    },
  };
}

const eased = new WeakSet<BufferGeometry>();

/** Spreads the wrist's pull evenly over the heel of the hand, which otherwise creases just past the seam. */
export function easeWristWeights(hand: SkinnedMesh) {
  const geometry = hand.geometry;
  if (eased.has(geometry)) return;
  eased.add(geometry);
  const bone = hand.skeleton.bones.findIndex((b) => b.name === "wrist");
  const pos = geometry.getAttribute("position");
  const joints = geometry.getAttribute("skinIndex");
  const weights = geometry.getAttribute("skinWeight");
  if (bone < 0 || !joints || !weights) return;
  const top = hand.skeleton.bones[bone]!.position.y;
  const SPAN = 0.04;
  for (let i = 0; i < pos.count; i++) {
    const d = top - pos.getY(i);
    if (d <= 1e-5 || d >= SPAN) continue;
    let slot = -1;
    let total = 0;
    for (let k = 0; k < 4; k++) {
      total += weights.getComponent(i, k);
      if (joints.getComponent(i, k) === bone && weights.getComponent(i, k) > 0) slot = k;
    }
    if (total <= 0) continue;
    const current = slot < 0 ? 0 : weights.getComponent(i, slot) / total;
    const target = Math.max(current, 1 - smooth(d, 0, SPAN));
    if (target <= current || current >= 1) continue;
    if (slot < 0) {
      slot = 0;
      for (let k = 1; k < 4; k++) if (weights.getComponent(i, k) < weights.getComponent(i, slot)) slot = k;
      total -= weights.getComponent(i, slot);
      joints.setComponent(i, slot, bone);
      weights.setComponent(i, slot, 0);
      if (total <= 0) {
        weights.setComponent(i, slot, 1);
        continue;
      }
    }
    const rest = total * (1 - current);
    for (let k = 0; k < 4; k++) {
      weights.setComponent(i, k, k === slot ? target : (weights.getComponent(i, k) / rest) * (1 - target));
    }
  }
  joints.needsUpdate = true;
  weights.needsUpdate = true;
}
