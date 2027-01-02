import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3, type Material } from "three";
import { FOREARM_LENGTH, SHOULDER } from "../core/body";

// Let soft tissue compress through part of the bend instead of displacing the whole arm.
const COMPRESSION = 0.31;
const WRIST_RINGS = 10;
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
  const dt = (t - 0.75) / 0.245;
  const bulge = r === 0 ? 0 : Math.exp(-(dt * dt));
  const u = r < WRIST_RINGS ? r / WRIST_RINGS : 1;
  SHAFT_T[r] = t;
  const taper = Math.sin(Math.PI * t);
  const tendons = Math.sin(Math.PI * Math.min(1, t / 0.45)) ** 2;
  const wrist = Math.sin(Math.PI * Math.min(1, r / 8)) ** 2;
  const elbowBlend = Math.max(0, 4 * t - 3) ** 2;
  // Natural anatomical forearm profile: elliptical wrist tapering smoothly into the upper-third flexor belly.
  const a = 0.028 + 0.0045 * t + 0.0068 * bulge - 0.0012 * taper;
  const b = 0.0197 + 0.012 * t + 0.0065 * bulge;
  for (let s = 0; s < SIDES; s++) {
    const c = COS_PHI[s]!;
    const sn = SIN_PHI[s]!;
    const ridge = Math.exp(-(((c - 0.2 + 0.28 * t) / 0.22) ** 2));
    const styloid = c > 0 ? 0.0015 * (1 - r / 8) : 0.0016 * (1 - sn);
    const relief =
      wrist * (styloid * c ** 6 - 0.0007 * sn ** 2 + 0.0006 * ridge) +
      taper * (0.0011 * c - 0.0015 * sn * c + 0.0014 * (4 * c ** 3 - 3 * c)) +
      tendons * (0.001 * ridge - 0.0005 * sn ** 2);
    SECTION_X[r * SIDES + s] = c * ((a + relief) * (1 - elbowBlend) + 0.0355 * elbowBlend);
    SECTION_Z[r * SIDES + s] = sn * ((b + relief) * (1 - elbowBlend) + 0.0355 * elbowBlend);
  }
  // Keep wrist bend localized near the carpal joint so the rigid radius/ulna shaft never curves like a banana.
  const wu = Math.min(1, r / 7);
  SHAFT_FLEX[r] = t * (1 - wu) * (1 - wu) * 0.42;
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
    const length = ((hi - lo) * (FOREARM_LENGTH - 0.04)) / FOREARM_RINGS;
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
  CAP_RAD[s] = 0.036 * Math.cos(angle);
}

const skinTones = new Uint8Array(RINGS * SIDES * 3);
const armUVs = new Float32Array(RINGS * SIDES * 2);
for (let r = 0; r < RINGS; r++) {
  const sleeve = Math.max(0, (r - RINGS + 6) / 5);
  const elbow = Math.exp(-(((r - FOREARM_RINGS - BEND_SEGMENTS / 2) / 3.8) ** 2));
  const wristBlend = Math.min(1, r / 7);
  const forearmShade = Math.sin(Math.min(1, r / FOREARM_RINGS) * Math.PI);
  for (let s = 0; s < SIDES; s++) {
    const uvIdx = (r * SIDES + s) * 2;
    armUVs[uvIdx] = (s / SIDES) * 2.5;
    armUVs[uvIdx + 1] = (r / RINGS) * 4.0;
    const i = (r * SIDES + s) * 3;
    const c = COS_PHI[s]!;
    const sn = SIN_PHI[s]!;
    // Smooth anatomical shading: seamless wrist rim (1.0 at r=0), warm inner elbow crease, soft sleeve AO.
    const medialShadow = 0.03 * forearmShade * (0.5 - 0.5 * sn);
    const shade = 1 - 0.34 * sleeve ** 2 - 0.045 * wristBlend * (0.4 + 0.6 * c * c) - medialShadow;
    const warmth = 1 - 0.12 * elbow;
    skinTones[i] = Math.round(255 * Math.max(0, Math.min(1, shade)));
    skinTones[i + 1] = Math.round(255 * Math.max(0, Math.min(1, shade * warmth)));
    skinTones[i + 2] = Math.round(255 * Math.max(0, Math.min(1, shade * (1 - 0.06 * elbow))));
  }
}

const IDENTITY = new Quaternion();
const NEG_Z = new Vector3(0, 0, -1);

/** A single skin surface from the hand boundary through the elbow to the sleeve. */
export function createForearm(material: Material) {
  const geometry = new BufferGeometry();
  const posArr = new Float32Array(RINGS * SIDES * 3);
  const normArr = new Float32Array(RINGS * SIDES * 3);
  const positions = new BufferAttribute(posArr, 3);
  const normals = new BufferAttribute(normArr, 3);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("normal", normals);
  geometry.setAttribute("uv", new BufferAttribute(armUVs, 2));
  geometry.setAttribute("color", new BufferAttribute(skinTones, 3, true));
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
  const outDir = new Vector3();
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
      v0.copy(elbow).addScaledVector(shaft, -0.04);
      v2.copy(elbow).addScaledVector(upper, 0.04);
      const alignment = Math.max(-1, Math.min(1, shaft.dot(upper)));
      const contraction = (1 - alignment) * 0.5;
      inward
        .copy(upper)
        .multiplyScalar(alignment)
        .sub(shaft)
        .multiplyScalar(0.0042 * contraction);
      // Keep the bend radius larger than the skin radius so the inner crease never turns inside out.
      const curved = showUpperArm && contraction > 1e-8;
      let bendRadius = 0;
      let spread = 0;
      if (curved) {
        bendAxis.crossVectors(shaft, upper).normalize();
        if (!bendAxis.lengthSq()) bendAxis.copy(NEG_Z).applyQuaternion(seam).cross(shaft).normalize();
        bendStep.setFromAxisAngle(bendAxis, Math.acos(alignment) / BEND_SEGMENTS);
        const natural = 0.04 * Math.sqrt((1 - contraction) / contraction);
        // Keep bendRadius strictly larger than inner-crease radius (0.0355 * scale) even at 159° flexion.
        spread = Math.max(0, 0.0368 * scale - natural);
        bendRadius = natural + (1 - COMPRESSION) * spread;
        lowerOffset.crossVectors(shaft, bendAxis);
        upperOffset.crossVectors(upper, bendAxis);
        pivot.copy(v0).addScaledVector(lowerOffset, -natural);
      }
      const growth = (0.0052 + contraction * 0.0022) * scale;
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
        if (section < 0) {
          centre.lerpVectors(wrist, v0, SHAFT_T[r]!);
          if (spread && section > -12) {
            const t = 1 + section / 12;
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
          radial = CAP_RAD[section]! / 0.036;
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
          radius = 0.0355 * scale;
          compression = spread;
        } else {
          const t = (section - BEND_SEGMENTS) / 7;
          centre.copy(v2).addScaledVector(upper, t * 0.105);
          if (spread && section < BEND_SEGMENTS + 4) {
            const fade = 1 - (section - BEND_SEGMENTS) / 4;
            compression = spread * fade * fade * (3 - 2 * fade);
            centre.addScaledVector(upperOffset, (1 - COMPRESSION) * compression);
          }
          // Follow the plane of elbow flexion, independent of forearm roll.
          const arch = 4 * t * (1 - t);
          centre.addScaledVector(inward, arch * arch);
          next
            .copy(upper)
            .addScaledVector(inward, (8 * arch * (1 - 2 * t)) / 0.105)
            .normalize();
          radius = 0.0355 * scale + growth * t * t * (3 - 2 * t);
          const derivative = (6 * growth * t * (1 - t)) / 0.105;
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
        const bendPeak =
          curved && section >= 0 && section <= BEND_SEGMENTS
            ? Math.sin((section / BEND_SEGMENTS) * Math.PI) ** 2 * Math.min(1, contraction * 1.35)
            : 0;
        // Directional bend plane: compress soft tissue ONLY along the inner crease, preserving medial-lateral elbow width.
        const directionalCompress = curved && compression > 0;
        if (bendPeak > 0 || directionalCompress) outDir.crossVectors(bendAxis, next).normalize();
        const oX = outDir.x,
          oY = outDir.y,
          oZ = outDir.z;
        for (let s = 0; s < SIDES; s++) {
          const c = COS_PHI[s]!;
          const sn = SIN_PHI[s]!;
          const i = r * SIDES + s;
          let x = section < 0 ? sectionX[i]! : radius * c;
          let z = section < 0 ? sectionZ[i]! : radius * sn;
          if (directionalCompress || bendPeak > 0) {
            const rx = wx * c + dx * sn;
            const ry = wy * c + dy * sn;
            const rz = wz * c + dz * sn;
            const alignOut = rx * oX + ry * oY + rz * oZ;
            // Compress primarily on the inner bend crease (alignOut < 0) so the elbow never pinches skinny sideways.
            const planeCompress = directionalCompress ? shrink * (0.28 + 0.72 * alignOut * alignOut) : 0;
            const olecranon =
              bendPeak > 0
                ? alignOut > 0
                  ? 0.0022 * scale * bendPeak * alignOut * alignOut * alignOut
                  : -0.0024 * scale * bendPeak * alignOut * alignOut
                : 0;
            const delta = olecranon - planeCompress;
            x += delta * c;
            z += delta * sn;
          } else if (shrink) {
            x -= shrink * c;
            z -= shrink * sn;
          }
          const idx = base + s * 3;
          posArr[idx] = cx + wx * x + dx * z;
          posArr[idx + 1] = cy + wy * x + dy * z;
          posArr[idx + 2] = cz + wz * x + dz * z;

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
      // Refit normals across the elbow bend and any displaced rings so sculpted contours shade cleanly.
      if (spread || curved) {
        const startSection = spread ? -12 : -1;
        const endSection = spread ? BEND_SEGMENTS + 4 : BEND_SEGMENTS + 1;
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
      return outSeam.multiplyQuaternions(invOrient.copy(orientation).invert(), seam).clone();
    },
  };
}
