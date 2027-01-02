import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3, type Material } from "three";
import { FOREARM_LENGTH, SHOULDER } from "../core/body";

// Compress inner-crease soft tissue while keeping the forearm, upper arm, and outer bony olecranon crisp.
const COMPRESSION = 0.6;
const ELBOW_HALF = 0.018;
const ELBOW_RADIUS = 0.0315;
const SHAFT_BLEND_RINGS = 4;
const WRIST_RINGS = 8;
const FOREARM_RINGS = 30;
const BEND_SEGMENTS = 10;
const RINGS = FOREARM_RINGS + BEND_SEGMENTS + 8;
const SIDES = 32;

// Pre-compute constant trigonometric & ring profile tables once at module load.
const COS_PHI = new Float32Array(SIDES);
const SIN_PHI = new Float32Array(SIDES);
const RIM_NX = new Float32Array(SIDES);
const RIM_NZ = new Float32Array(SIDES);
for (let s = 0; s < SIDES; s++) {
  const phi = (s / SIDES) * Math.PI * 2;
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  COS_PHI[s] = c;
  SIN_PHI[s] = sn;
  const rx = -sn / 0.0197;
  const rz = -c / 0.028;
  const inv = 1 / Math.hypot(rx, rz);
  RIM_NX[s] = rx * inv;
  RIM_NZ[s] = rz * inv;
}

const SHAFT_T = new Float32Array(FOREARM_RINGS);
const SECTION_X = new Float32Array(FOREARM_RINGS * SIDES);
const SECTION_Z = new Float32Array(FOREARM_RINGS * SIDES);
const SHAFT_FLEX = new Float32Array(FOREARM_RINGS);
const SHAFT_BLEND = new Float32Array(FOREARM_RINGS);
const RIM_WEIGHT = new Float32Array(5);
for (let r = 0; r < FOREARM_RINGS; r++) {
  const t = r / FOREARM_RINGS;
  // Proximal-third brachioradialis/flexor belly peaking cleanly below the elbow, zero at r=0 for exact wrist weld.
  const dt = (t - 0.72) / 0.23;
  const bulge = r === 0 ? 0 : Math.min(1, r / 3) * Math.exp(-(dt * dt));
  const u = r < WRIST_RINGS ? r / WRIST_RINGS : 1;
  SHAFT_T[r] = t;
  const taper = Math.sin(Math.PI * t);
  const tendons = Math.sin(Math.PI * Math.min(1, t / 0.42)) ** 2;
  const wrist = Math.sin(Math.PI * Math.min(1, r / 7)) ** 2;
  const elbowBlend = Math.max(0, 5 * t - 4) ** 2;
  // Slender bony wrist tapering cleanly up to muscular proximal forearm belly, then crisp elbow condyles.
  const a = 0.028 + 0.004 * t + 0.0078 * bulge - 0.0018 * taper;
  const b = 0.0197 + 0.0108 * t + 0.0072 * bulge;
  for (let s = 0; s < SIDES; s++) {
    const c = COS_PHI[s]!;
    const sn = SIN_PHI[s]!;
    // Radial brachioradialis ridge & ulnar shaft definition so the forearm reads as muscle+bone, not a smooth tube.
    const ridge = Math.exp(-(((c - 0.22 + 0.26 * t) / 0.2) ** 2));
    const styloid = c > 0 ? 0.0018 * (1 - r / 7) : 0.0019 * (1 - sn);
    const relief =
      wrist * (styloid * c ** 6 - 0.0009 * sn ** 2 + 0.0008 * ridge) +
      taper * (0.0013 * c - 0.0018 * sn * c + 0.0015 * (4 * c ** 3 - 3 * c)) +
      tendons * (0.0012 * ridge - 0.0007 * sn ** 2);
    SECTION_X[r * SIDES + s] = c * ((a + relief) * (1 - elbowBlend) + ELBOW_RADIUS * elbowBlend);
    SECTION_Z[r * SIDES + s] = sn * ((b + relief) * (1 - elbowBlend) + ELBOW_RADIUS * elbowBlend);
  }
  // Keep wrist flexion strictly localized to the carpal joint so the forearm bones stay straight.
  const wu = Math.min(1, r / 5);
  SHAFT_FLEX[r] = t * (1 - wu) * (1 - wu) * 0.22;
  SHAFT_BLEND[r] = u * (2 - u);
  if (r < 5) RIM_WEIGHT[r] = (1 - r / 5) * (1 - r / 5);
}

function armProfile(scale: number) {
  const taper = (value: number, i: number) => {
    const t = Math.min(1, Math.floor(i / SIDES) / WRIST_RINGS);
    return value * (1 + (scale - 1) * t * t * (3 - 2 * t));
  };
  const sectionX = scale === 1 ? SECTION_X : SECTION_X.map(taper);
  const sectionZ = scale === 1 ? SECTION_Z : SECTION_Z.map(taper);
  const normalX = new Float32Array(sectionX.length);
  const normalY = new Float32Array(sectionX.length);
  const normalZ = new Float32Array(sectionX.length);
  // Cross the circumferential and lengthwise tangents once in the transported frame.
  for (let r = 0; r < FOREARM_RINGS; r++) {
    const lo = Math.max(0, r - 1);
    const hi = Math.min(FOREARM_RINGS - 1, r + 1);
    const length = ((hi - lo) * (FOREARM_LENGTH - ELBOW_HALF)) / FOREARM_RINGS;
    for (let s = 0; s < SIDES; s++) {
      const i = r * SIDES + s;
      const before = r * SIDES + ((s + SIDES - 1) % SIDES);
      const after = r * SIDES + ((s + 1) % SIDES);
      const x = sectionZ[after]! - sectionZ[before]!;
      const z = sectionX[before]! - sectionX[after]!;
      const dx = sectionX[hi * SIDES + s]! - sectionX[lo * SIDES + s]!;
      const dz = sectionZ[hi * SIDES + s]! - sectionZ[lo * SIDES + s]!;
      const y = -(x * dx + z * dz) / length;
      const inv = 1 / Math.hypot(x, y, z);
      normalX[i] = x * inv;
      normalY[i] = y * inv;
      normalZ[i] = z * inv;
    }
  }

  return { sectionX, sectionZ, normalX, normalY, normalZ, scale };
}
const MALE_ARM = armProfile(1);
export const FEMALE_ARM_SCALE = 0.9;
const FEMALE_ARM = armProfile(FEMALE_ARM_SCALE);

const CAP_SIN = new Float32Array(RINGS - FOREARM_RINGS);
const CAP_RAD = new Float32Array(RINGS - FOREARM_RINGS);

for (let s = 0; s < CAP_SIN.length; s++) {
  const angle = (s / (CAP_SIN.length - 1)) * (Math.PI * 0.5);
  CAP_SIN[s] = Math.sin(angle);
  CAP_RAD[s] = ELBOW_RADIUS * Math.cos(angle);
}

const baseSkinTones = new Uint8Array(RINGS * SIDES * 3);
const armUVs = new Float32Array(RINGS * SIDES * 2);
for (let r = 0; r < RINGS; r++) {
  const sleeve = Math.max(0, (r - RINGS + 6) / 5);
  const elbow = Math.exp(-(((r - FOREARM_RINGS - BEND_SEGMENTS / 2) / 3.4) ** 2));
  const wristBlend = Math.min(1, r / 6);
  const forearmMid = Math.sin(Math.min(1, r / FOREARM_RINGS) * Math.PI);
  for (let s = 0; s < SIDES; s++) {
    const uvIdx = (r * SIDES + s) * 2;
    armUVs[uvIdx] = (s / SIDES) * 2.5;
    armUVs[uvIdx + 1] = (r / RINGS) * 4.5;
    const i = (r * SIDES + s) * 3;
    const c = COS_PHI[s]!;
    const sn = SIN_PHI[s]!;
    // Dorsal/ventral anatomical skin tone variation: slightly warmer/deeper outer arm, lighter inner forearm, deep sleeve AO.
    const dorsalTone = 0.04 * forearmMid * wristBlend * (0.5 - 0.5 * sn);
    const groove = 0.025 * forearmMid * wristBlend * Math.exp(-(((c - 0.35) / 0.25) ** 2));
    const shade = 1 - 0.36 * sleeve ** 2 - 0.03 * wristBlend * (0.3 + 0.7 * c * c) - dorsalTone - groove;
    const warmth = 1 - 0.07 * elbow;
    baseSkinTones[i] = Math.round(255 * Math.max(0, Math.min(1, shade)));
    baseSkinTones[i + 1] = Math.round(255 * Math.max(0, Math.min(1, shade * warmth)));
    baseSkinTones[i + 2] = Math.round(255 * Math.max(0, Math.min(1, shade * (1 - 0.04 * elbow))));
  }
}

const IDENTITY = new Quaternion();
const NEG_Z = new Vector3(0, 0, -1);

/** A single skin surface from the hand boundary through the elbow to the sleeve. */
export function createForearm(material: Material) {
  const geometry = new BufferGeometry();
  const posArr = new Float32Array(RINGS * SIDES * 3);
  const normArr = new Float32Array(RINGS * SIDES * 3);
  const colArr = baseSkinTones.slice();
  const positions = new BufferAttribute(posArr, 3);
  const normals = new BufferAttribute(normArr, 3);
  const colors = new BufferAttribute(colArr, 3, true);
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

  // Reusable per-instance scratch objects to keep forearm updates allocation-free.
  const shaft = new Vector3();
  const tilt = new Quaternion();
  const seam = new Quaternion();
  const axisAtWrist = new Vector3();
  const flex = new Vector3();
  const upper = new Vector3();
  const inward = new Vector3();
  const v0 = new Vector3();
  const v2 = new Vector3();
  const bendAxis = new Vector3();
  const bendStep = new Quaternion();
  const pivot = new Vector3();
  const lowerOffset = new Vector3();
  const upperOffset = new Vector3();
  const wide = new Vector3();
  const tangent = new Vector3();
  const next = new Vector3();
  const deep = new Vector3();
  const centre = new Vector3();
  const transport = new Quaternion();
  const rim = new Vector3();
  const rimRotX = new Float32Array(SIDES);
  const rimRotY = new Float32Array(SIDES);
  const rimRotZ = new Float32Array(SIDES);
  const invOrient = new Quaternion();
  const outSeam = new Quaternion();
  const outDir = new Vector3();
  let cachedValid = false;
  let lastWx = 0,
    lastWy = 0,
    lastWz = 0;
  let lastAx = 0,
    lastAy = 0,
    lastAz = 0;
  let lastEx = 0,
    lastEy = 0,
    lastEz = 0;
  let lastQx = 0,
    lastQy = 0,
    lastQz = 0,
    lastQw = 0;
  let lastSx = SHOULDER.x,
    lastSy = SHOULDER.y,
    lastSz = SHOULDER.z;
  let lastUpper = false;
  let lastProfile = MALE_ARM;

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
      const profile = female ? FEMALE_ARM : MALE_ARM;
      if (
        cachedValid &&
        wrist.x === lastWx &&
        wrist.y === lastWy &&
        wrist.z === lastWz &&
        along.x === lastAx &&
        along.y === lastAy &&
        along.z === lastAz &&
        elbow.x === lastEx &&
        elbow.y === lastEy &&
        elbow.z === lastEz &&
        orientation.x === lastQx &&
        orientation.y === lastQy &&
        orientation.z === lastQz &&
        orientation.w === lastQw &&
        shoulder.x === lastSx &&
        shoulder.y === lastSy &&
        shoulder.z === lastSz &&
        profile === lastProfile &&
        showUpperArm === lastUpper
      ) {
        return outSeam.clone();
      }
      cachedValid = true;
      lastWx = wrist.x;
      lastWy = wrist.y;
      lastWz = wrist.z;
      lastAx = along.x;
      lastAy = along.y;
      lastAz = along.z;
      lastEx = elbow.x;
      lastEy = elbow.y;
      lastEz = elbow.z;
      lastQx = orientation.x;
      lastQy = orientation.y;
      lastQz = orientation.z;
      lastQw = orientation.w;
      lastSx = shoulder.x;
      lastSy = shoulder.y;
      lastSz = shoulder.z;
      lastUpper = showUpperArm;
      lastProfile = profile;

      const { sectionX, sectionZ, normalX, normalY, normalZ, scale } = profile;
      shaft.subVectors(elbow, wrist).normalize();
      // Split the bend between the palm heel and the forearm at their shared rim.
      tilt.setFromUnitVectors(along, shaft).slerp(IDENTITY, 0.48);
      seam.multiplyQuaternions(tilt, orientation);
      axisAtWrist.copy(along).applyQuaternion(tilt);
      flex.subVectors(axisAtWrist, shaft);
      upper.subVectors(shoulder, elbow).normalize();
      v0.copy(elbow).addScaledVector(shaft, -ELBOW_HALF);
      v2.copy(elbow).addScaledVector(upper, ELBOW_HALF);
      const alignment = Math.max(-1, Math.min(1, shaft.dot(upper)));
      const contraction = (1 - alignment) * 0.5;
      inward
        .copy(upper)
        .multiplyScalar(alignment)
        .sub(shaft)
        .multiplyScalar(0.0045 * contraction);
      // Keep the bend radius strictly larger than the compressed inner-crease radius so the crease folds crisply without inverting.
      const curved = showUpperArm && contraction > 1e-8;
      let bendRadius = 0;
      let spread = 0;
      if (curved) {
        bendAxis.crossVectors(shaft, upper).normalize();
        if (!bendAxis.lengthSq()) bendAxis.copy(NEG_Z).applyQuaternion(seam).cross(shaft).normalize();
        bendStep.setFromAxisAngle(bendAxis, Math.acos(alignment) / BEND_SEGMENTS);
        const natural = ELBOW_HALF * Math.sqrt((1 - contraction) / contraction);
        spread = Math.max(0, (ELBOW_RADIUS + 0.0025) * scale - natural);
        bendRadius = natural + (1 - COMPRESSION) * spread;
        lowerOffset.crossVectors(shaft, bendAxis);
        upperOffset.crossVectors(upper, bendAxis);
        pivot.copy(v0).addScaledVector(lowerOffset, -natural);
      }
      const growth = (0.0098 + contraction * 0.0032) * scale;
      const wristToV0 = wrist.distanceTo(v0);

      // Rotate the 32 wrist-rim normals once per frame instead of once per ring.
      for (let s = 0; s < SIDES; s++) {
        rim.set(RIM_NX[s]!, 0, RIM_NZ[s]!).applyQuaternion(seam);
        rimRotX[s] = rim.x;
        rimRotY[s] = rim.y;
        rimRotZ[s] = rim.z;
      }

      wide.copy(NEG_Z).applyQuaternion(seam);
      tangent.copy(axisAtWrist);
      deep.crossVectors(tangent, wide).normalize();

      for (let r = 0; r < RINGS; r++) {
        const section = r - FOREARM_RINGS;
        let radius = 0;
        let compression = 0;
        let slope = 0;
        let radial = 1;
        let upperT = 0;
        if (section < 0) {
          centre.lerpVectors(wrist, v0, SHAFT_T[r]!);
          if (spread && section > -SHAFT_BLEND_RINGS) {
            const t = 1 + section / SHAFT_BLEND_RINGS;
            compression = spread * t * t * (3 - 2 * t);
            centre.addScaledVector(lowerOffset, (1 - COMPRESSION) * compression);
          }
          const fScale = SHAFT_FLEX[r]! * wristToV0;
          if (fScale) centre.addScaledVector(flex, fScale);
          next.lerpVectors(axisAtWrist, shaft, SHAFT_BLEND[r]!).normalize();
        } else if (!showUpperArm) {
          // The signer’s view hides the sleeves, so round off the exposed elbows.
          next.copy(shaft);
          centre.lerpVectors(v0, elbow, CAP_SIN[section]!);
          radius = CAP_RAD[section]! * scale;
          slope = CAP_SIN[section]!;
          radial = CAP_RAD[section]! / ELBOW_RADIUS;
        } else if (section <= BEND_SEGMENTS) {
          if (curved) {
            if (section === 0) next.copy(shaft);
            else if (section === BEND_SEGMENTS) next.copy(upper);
            else next.applyQuaternion(bendStep);
            centre.crossVectors(next, bendAxis).multiplyScalar(bendRadius).add(pivot);
          } else {
            centre.lerpVectors(v0, v2, section / BEND_SEGMENTS);
            next.lerpVectors(shaft, upper, section / BEND_SEGMENTS).normalize();
          }
          radius = ELBOW_RADIUS * scale;
          compression = spread;
        } else {
          upperT = (section - BEND_SEGMENTS) / 7;
          centre.copy(v2).addScaledVector(upper, upperT * 0.125);
          if (spread && section < BEND_SEGMENTS + 4) {
            const fade = 1 - (section - BEND_SEGMENTS) / 4;
            compression = spread * fade * fade * (3 - 2 * fade);
            centre.addScaledVector(upperOffset, (1 - COMPRESSION) * compression);
          }
          // Follow the plane of elbow flexion, independent of forearm roll.
          const arch = 4 * upperT * (1 - upperT);
          centre.addScaledVector(inward, arch * arch);
          next
            .copy(upper)
            .addScaledVector(inward, (8 * arch * (1 - 2 * upperT)) / 0.125)
            .normalize();
          radius = ELBOW_RADIUS * scale + growth * upperT * upperT * (3 - 2 * upperT);
          const derivative = (6 * growth * upperT * (1 - upperT)) / 0.125;
          radial = 1 / Math.sqrt(1 + derivative * derivative);
          slope = -derivative * radial;
        }

        // Parallel transport keeps the cross section from twisting.
        transport.setFromUnitVectors(tangent, next);
        wide.applyQuaternion(transport);
        deep.applyQuaternion(transport);
        tangent.copy(next);

        const shrink = COMPRESSION * compression;
        const rimBlend = r < 5 ? RIM_WEIGHT[r]! : 0;
        const base = r * SIDES * 3;
        const cx = centre.x,
          cy = centre.y,
          cz = centre.z;
        const wx = wide.x,
          wy = wide.y,
          wz = wide.z;
        const dx = deep.x,
          dy = deep.y,
          dz = deep.z;
        // Focused apex Gaussian right at the elbow hinge so the outer silhouette forms a crisp bony corner, not a bloated tube.
        const bendU = section / BEND_SEGMENTS;
        const apex =
          curved && section >= 0 && section <= BEND_SEGMENTS
            ? Math.exp(-(((bendU - 0.5) / 0.25) ** 2)) * Math.sin(bendU * Math.PI)
            : 0;
        const bendPeak = apex * Math.min(1, contraction * 1.65);
        const creaseZone =
          curved && section >= -2 && section <= BEND_SEGMENTS + 2
            ? Math.sin(((section + 2) / (BEND_SEGMENTS + 4)) * Math.PI) ** 2 * Math.min(1, contraction * 1.45)
            : 0;
        const bicepsPeak =
          curved && section > BEND_SEGMENTS ? Math.sin(upperT * Math.PI) * (0.45 + 0.55 * contraction) : 0;
        const directional = curved && (compression > 0 || bendPeak > 0 || creaseZone > 0 || bicepsPeak > 0);
        // next × bendAxis points strictly OUTWARD toward the bony olecranon (same side as lowerOffset = shaft × bendAxis).
        if (directional) outDir.crossVectors(next, bendAxis).normalize();
        const oX = outDir.x,
          oY = outDir.y,
          oZ = outDir.z;
        for (let s = 0; s < SIDES; s++) {
          const c = COS_PHI[s]!;
          const sn = SIN_PHI[s]!;
          const i = r * SIDES + s;
          let x = section < 0 ? sectionX[i]! : radius * c;
          let z = section < 0 ? sectionZ[i]! : radius * sn;
          const idx = base + s * 3;
          let creaseDark = 0;
          if (directional) {
            const rx = wx * c + dx * sn;
            const ry = wy * c + dy * sn;
            const rz = wz * c + dz * sn;
            const alignOut = rx * oX + ry * oY + rz * oZ;
            // Compress ONLY the inner elbow crease (alignOut < 0) linearly so 159° flexion never self-intersects,
            // while preserving full epicondyle width and never flattening the outer bony olecranon (alignOut > 0).
            const innerFactor = alignOut < 0 ? -alignOut : 0;
            const planeCompress = compression > 0 ? shrink * (0.08 + 0.92 * innerFactor) : 0;
            // Real anatomical elbow corner: focused bony olecranon tip in back, slight lateral taper, crisp tucked V-fold in front.
            let sculpt = 0;
            if (bendPeak > 0) {
              const sideTaper = 1 - alignOut * alignOut;
              sculpt -= 0.0018 * scale * bendPeak * sideTaper;
              if (alignOut > 0.25) {
                const ole = (alignOut - 0.25) / 0.75;
                // Focused posterior bony olecranon corner where ulna and triceps meet (never a wide pillow).
                const corner = ole * ole * (0.25 + 0.75 * ole * ole);
                sculpt += 0.0085 * scale * bendPeak * corner;
              } else if (alignOut < -0.1) {
                const inn = (-alignOut - 0.1) / 0.9;
                sculpt -= 0.0036 * scale * bendPeak * inn * inn;
              }
            }
            // Subtle anatomical oval on the upper arm: anterior biceps contour (-alignOut) & slight side taper.
            if (bicepsPeak > 0) {
              const sideSquish = 1 - alignOut * alignOut;
              sculpt += (alignOut < 0 ? 0.0034 * -alignOut : 0.0012 * alignOut) * scale * bicepsPeak;
              sculpt -= 0.0022 * scale * bicepsPeak * sideSquish;
            }
            const delta = sculpt - planeCompress;
            x += delta * c;
            z += delta * sn;

            // Real-time warm fold shadow strictly inside the inner elbow crook (alignOut < 0), subtle highlight on bone.
            if (creaseZone > 0 && alignOut < -0.15) {
              const inn = (-alignOut - 0.15) / 0.85;
              creaseDark = creaseZone * inn * inn * 0.34;
            } else if (bendPeak > 0 && alignOut > 0.65) {
              const bone = (alignOut - 0.65) / 0.35;
              creaseDark = -bendPeak * bone * bone * 0.04;
            }
          } else if (shrink) {
            x -= shrink * c;
            z -= shrink * sn;
          }

          posArr[idx] = cx + wx * x + dx * z;
          posArr[idx + 1] = cy + wy * x + dy * z;
          posArr[idx + 2] = cz + wz * x + dz * z;

          if (creaseDark > 0) {
            colArr[idx] = Math.round(baseSkinTones[idx]! * (1 - creaseDark * 0.76));
            colArr[idx + 1] = Math.round(baseSkinTones[idx + 1]! * (1 - creaseDark * 1.05));
            colArr[idx + 2] = Math.round(baseSkinTones[idx + 2]! * (1 - creaseDark * 1.15));
          } else if (creaseDark < 0) {
            const lift = 1 - creaseDark;
            colArr[idx] = Math.min(255, Math.round(baseSkinTones[idx]! * lift));
            colArr[idx + 1] = Math.min(255, Math.round(baseSkinTones[idx + 1]! * lift));
            colArr[idx + 2] = Math.min(255, Math.round(baseSkinTones[idx + 2]! * lift));
          } else {
            colArr[idx] = baseSkinTones[idx]!;
            colArr[idx + 1] = baseSkinTones[idx + 1]!;
            colArr[idx + 2] = baseSkinTones[idx + 2]!;
          }

          const u = section < 0 ? normalX[i]! : c;
          const v = section < 0 ? normalZ[i]! : sn;
          if (section < 0) slope = normalY[i]!;
          let nx = (wx * u + dx * v) * radial + tangent.x * slope;
          let ny = (wy * u + dy * v) * radial + tangent.y * slope;
          let nz = (wz * u + dz * v) * radial + tangent.z * slope;
          if (rimBlend > 0) {
            nx += (rimRotX[s]! - nx) * rimBlend;
            ny += (rimRotY[s]! - ny) * rimBlend;
            nz += (rimRotZ[s]! - nz) * rimBlend;
            const invN = 1 / Math.hypot(nx, ny, nz);
            nx *= invN;
            ny *= invN;
            nz *= invN;
          }
          normArr[idx] = nx;
          normArr[idx + 1] = ny;
          normArr[idx + 2] = nz;
        }
      }
      // Refit normals across the elbow bend and sculpted upper arm so bony/muscle contours shade crisply.
      if (spread || curved) {
        const startSection = spread ? -SHAFT_BLEND_RINGS : -1;
        const endSection = BEND_SEGMENTS + 6;
        for (let section = startSection; section <= endSection; section++) {
          const base = (FOREARM_RINGS + section) * SIDES;
          for (let s = 0; s < SIDES; s++) {
            const i = base + s;
            wide
              .fromBufferAttribute(positions, base + ((s + 1) % SIDES))
              .sub(rim.fromBufferAttribute(positions, base + ((s + SIDES - 1) % SIDES)));
            tangent.fromBufferAttribute(positions, i + SIDES).sub(rim.fromBufferAttribute(positions, i - SIDES));
            wide
              .cross(tangent)
              .normalize()
              .toArray(normArr, 3 * i);
          }
        }
      }
      positions.needsUpdate = true;
      normals.needsUpdate = true;
      colors.needsUpdate = true;
      return outSeam.multiplyQuaternions(invOrient.copy(orientation).invert(), seam).clone();
    },
  };
}
