import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3, type Material } from "three";
import { SHOULDER } from "../core/body";

const WRIST_RINGS = 12;
const FOREARM_RINGS = 32;
const RINGS = FOREARM_RINGS + 16;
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
const SHAFT_A = new Float32Array(FOREARM_RINGS);
const SHAFT_B = new Float32Array(FOREARM_RINGS);
const SHAFT_FLEX = new Float32Array(FOREARM_RINGS);
const SHAFT_BLEND = new Float32Array(FOREARM_RINGS);
const RIM_WEIGHT = new Float32Array(5);
for (let r = 0; r < FOREARM_RINGS; r++) {
  const t = r / FOREARM_RINGS;
  const dt = (t - 0.75) / 0.245;
  const bulge = Math.exp(-(dt * dt));
  const u = r < WRIST_RINGS ? r / WRIST_RINGS : 1;
  SHAFT_T[r] = t;
  SHAFT_A[r] = 0.028 + 0.005 * t + 0.008 * bulge - 0.002 * Math.sin(Math.PI * t);
  SHAFT_B[r] = 0.0197 + 0.013 * t + 0.007 * bulge;
  SHAFT_FLEX[r] = t * (1 - u) * (1 - u) * 0.78;
  SHAFT_BLEND[r] = u * (2 - u);
  if (r < 5) RIM_WEIGHT[r] = (1 - r / 5) * (1 - r / 5);
}

const CAP_SIN = new Float32Array(RINGS - FOREARM_RINGS);
const CAP_RAD = new Float32Array(RINGS - FOREARM_RINGS);
const UPPER_RAD = new Float32Array(7);
for (let s = 0; s < CAP_SIN.length; s++) {
  const angle = (s / (CAP_SIN.length - 1)) * (Math.PI * 0.5);
  CAP_SIN[s] = Math.sin(angle);
  CAP_RAD[s] = 0.036 * Math.cos(angle);
}
for (let k = 1; k <= 7; k++) UPPER_RAD[k - 1] = 0.036 + 0.009 * Math.sin((k / 7) * Math.PI * 0.59);

const skinTones = new Uint8Array(RINGS * SIDES * 3);
for (let r = 0; r < RINGS; r++) {
  const sleeve = Math.max(0, (r - RINGS + 6) / 5);
  const elbow = Math.exp(-(((r - FOREARM_RINGS - 4) / 4) ** 2));
  const wrist = Math.sin(Math.min(1, r / WRIST_RINGS) * Math.PI);
  for (let s = 0; s < SIDES; s++) {
    const i = (r * SIDES + s) * 3;
    const shade = 1 - 0.28 * sleeve ** 2 - 0.08 * wrist * COS_PHI[s]! ** 2;
    skinTones[i] = 255 * shade;
    skinTones[i + 1] = 255 * shade * (1 - 0.16 * elbow);
    skinTones[i + 2] = 255 * shade * (1 - 0.08 * elbow);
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
  const v0 = new Vector3();
  const v2 = new Vector3();
  const wide = new Vector3();
  const tangent = new Vector3();
  const next = new Vector3();
  const deep = new Vector3();
  const centre = new Vector3();
  const axis = new Vector3();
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
  let lastUpper = false;

  return {
    mesh,
    /** `along` continues the hand. */
    update(wrist: Vector3, along: Vector3, elbow: Vector3, orientation: Quaternion, showUpperArm: boolean) {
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
      lastUpper = showUpperArm;

      shaft.subVectors(elbow, wrist).normalize();
      // Split the bend between the palm heel and the forearm at their shared rim.
      tilt.setFromUnitVectors(along, shaft).slerp(IDENTITY, 0.48);
      seam.multiplyQuaternions(tilt, orientation);
      axisAtWrist.copy(along).applyQuaternion(tilt);
      flex.subVectors(axisAtWrist, shaft);
      upper.subVectors(SHOULDER, elbow).normalize();
      v0.copy(elbow).addScaledVector(shaft, -0.04);
      v2.copy(elbow).addScaledVector(upper, 0.04);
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
        let a: number;
        let b: number;
        let capTip = false;
        if (section < 0) {
          a = SHAFT_A[r]!;
          b = SHAFT_B[r]!;
          centre.lerpVectors(wrist, v0, SHAFT_T[r]!);
          const fScale = SHAFT_FLEX[r]! * wristToV0;
          if (fScale) centre.addScaledVector(flex, fScale);
          next.lerpVectors(axisAtWrist, shaft, SHAFT_BLEND[r]!).normalize();
        } else if (!showUpperArm) {
          // The signer’s view hides the sleeves, so round off the exposed elbows.
          next.copy(shaft);
          centre.lerpVectors(v0, elbow, CAP_SIN[section]!);
          a = b = CAP_RAD[section]!;
          if (a < 1e-5) capTip = true;
        } else if (section <= 8) {
          const u = section * 0.125;
          const mu = 1 - u;
          centre.set(
            mu * mu * v0.x + 2 * mu * u * elbow.x + u * u * v2.x,
            mu * mu * v0.y + 2 * mu * u * elbow.y + u * u * v2.y,
            mu * mu * v0.z + 2 * mu * u * elbow.z + u * u * v2.z,
          );
          next
            .set(
              2 * mu * (elbow.x - v0.x) + 2 * u * (v2.x - elbow.x),
              2 * mu * (elbow.y - v0.y) + 2 * u * (v2.y - elbow.y),
              2 * mu * (elbow.z - v0.z) + 2 * u * (v2.z - elbow.z),
            )
            .normalize();
          a = b = 0.036;
        } else {
          const k = section - 8;
          centre.copy(v2).addScaledVector(upper, (k / 7) * 0.09);
          next.copy(upper);
          a = b = UPPER_RAD[k - 1]!;
        }

        // Parallel transport keeps the cross section from twisting.
        axis.crossVectors(tangent, next);
        const axLenSq = axis.lengthSq();
        if (axLenSq > 1e-10) {
          const angle = Math.acos(Math.max(-1, Math.min(1, tangent.dot(next))));
          axis.multiplyScalar(1 / Math.sqrt(axLenSq));
          wide.applyAxisAngle(axis, angle);
          deep.applyAxisAngle(axis, angle);
        }
        tangent.copy(next);

        const invA = capTip ? 0 : 1 / a;
        const invB = capTip ? 0 : 1 / b;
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
        const wax = wx * a,
          way = wy * a,
          waz = wz * a;
        const dbx = dx * b,
          dby = dy * b,
          dbz = dz * b;
        const wnx = wx * invA,
          wny = wy * invA,
          wnz = wz * invA;
        const dnx = dx * invB,
          dny = dy * invB,
          dnz = dz * invB;

        for (let s = 0; s < SIDES; s++) {
          const c = COS_PHI[s]!;
          const sn = SIN_PHI[s]!;
          const idx = base + s * 3;
          posArr[idx] = cx + wax * c + dbx * sn;
          posArr[idx + 1] = cy + way * c + dby * sn;
          posArr[idx + 2] = cz + waz * c + dbz * sn;

          if (capTip) {
            normArr[idx] = shaft.x;
            normArr[idx + 1] = shaft.y;
            normArr[idx + 2] = shaft.z;
          } else {
            let nx = wnx * c + dnx * sn;
            let ny = wny * c + dny * sn;
            let nz = wnz * c + dnz * sn;
            let invN = 1 / Math.hypot(nx, ny, nz);
            nx *= invN;
            ny *= invN;
            nz *= invN;
            if (rimBlend > 0) {
              nx += (rimRotX[s]! - nx) * rimBlend;
              ny += (rimRotY[s]! - ny) * rimBlend;
              nz += (rimRotZ[s]! - nz) * rimBlend;
              invN = 1 / Math.hypot(nx, ny, nz);
              nx *= invN;
              ny *= invN;
              nz *= invN;
            }
            normArr[idx] = nx;
            normArr[idx + 1] = ny;
            normArr[idx + 2] = nz;
          }
        }
      }
      positions.needsUpdate = true;
      normals.needsUpdate = true;
      return outSeam.multiplyQuaternions(invOrient.copy(orientation).invert(), seam).clone();
    },
  };
}
