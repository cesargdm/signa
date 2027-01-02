import {
  BufferAttribute,
  DataTexture,
  LinearFilter,
  MathUtils,
  Mesh,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
} from "three";

function hash2(x: number, y: number, period: number) {
  const xi = ((x % period) + period) % period;
  const yi = ((y % period) + period) % period;
  let n = (xi * 374761393 + yi * 668265263) ^ 0x5bf03635;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Seamless jersey cotton knit roughness map (composes cleanly with Jersey's baked normalMap in WebGPU). */
export function createCottonRoughnessTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Fine vertical jersey knit wales + subtle horizontal course interlock + micro slub.
      const wale = Math.sin((x / size) * Math.PI * 2 * 36);
      const course = Math.sin((y / size) * Math.PI * 2 * 28 + (x & 1) * 0.9);
      const slub = (hash2(x >> 2, y >> 1, size >> 2) - 0.5) * 0.35;
      const grain = (hash2(x, y, size) - 0.5) * 0.25;
      // High roughness range (218..252 -> ~0.85..0.99) for authentic matte cotton knit micro-variation.
      const r = MathUtils.clamp(Math.round(236 + wale * 9 + course * 6 + (slub + grain) * 16), 214, 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = r;
      data[idx + 3] = 255;
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Seamless 45-degree diagonal denim twill bump texture for full-body jeans. */
export function createDenimBumpTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const twill = Math.sin(((x + y) / size) * Math.PI * 2 * 28);
      const cross = Math.sin(((x - y) / size) * Math.PI * 2 * 14) * 0.35;
      const slub = (hash2(x >> 1, y >> 3, size >> 1) - 0.5) * 0.45;
      const h = MathUtils.clamp(Math.round(128 + twill * 34 + cross * 14 + slub * 36), 0, 255);
      const idx = (y * size + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = h;
      data[idx + 3] = 255;
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export type ClothInput = {
  raiseR: number;
  raiseL: number;
  protractR: number;
  protractL: number;
  torsoTurn: number;
  torsoPitch: number;
  torsoRoll: number;
  breath: number;
  dt: number;
};

type SpringState = { value: number; vel: number };

function stepSpring(s: SpringState, target: number, dt: number, stiffness: number, damping: number) {
  if (dt <= 0) {
    s.value = target;
    s.vel = 0;
    return target;
  }
  const h = Math.min(dt, 0.04);
  const acc = (target - s.value) * stiffness - s.vel * damping;
  s.vel += acc * h;
  s.value += s.vel * h;
  return s.value;
}

/**
 * Real-time spring-damped vertex cloth solver for the t-shirt mesh (`Jersey`):
 * - Arm-raise diagonal hem pull & chest stretch
 * - Radiating dynamic tension folds across chest and side seams
 * - Underarm (axilla) volume preservation to prevent dark skinning pinches
 * - Gravity drape along sleeve undersides
 * - Critically-damped secondary hem inertia trailing torso yaw/roll/pitch
 * Keeps the upper back clear so LongHair never intersects the shirt.
 */
export function createShirtCloth() {
  let sourceGeo: BufferGeometry | undefined;
  let workingGeo: BufferGeometry | undefined;
  let restPos: Float32Array = new Float32Array(0);
  let restNorm: Float32Array = new Float32Array(0);
  let hemW: Float32Array = new Float32Array(0);
  let pullR: Float32Array = new Float32Array(0);
  let pullL: Float32Array = new Float32Array(0);
  let axillaR: Float32Array = new Float32Array(0);
  let axillaL: Float32Array = new Float32Array(0);
  let sleeveDrapeR: Float32Array = new Float32Array(0);
  let sleeveDrapeL: Float32Array = new Float32Array(0);
  let foldR: Float32Array = new Float32Array(0);
  let foldL: Float32Array = new Float32Array(0);
  let chestW: Float32Array = new Float32Array(0);
  let seamGroups: number[][] = [];

  const sYaw: SpringState = { value: 0, vel: 0 };
  const sRoll: SpringState = { value: 0, vel: 0 };
  const sPitch: SpringState = { value: 0, vel: 0 };
  const sRaiseR: SpringState = { value: 0, vel: 0 };
  const sRaiseL: SpringState = { value: 0, vel: 0 };

  let lastSig = "";

  // Scratch vectors for fast per-frame vertex normal recomputation.
  const pA = new Vector3();
  const pB = new Vector3();
  const pC = new Vector3();
  const cb = new Vector3();
  const ab = new Vector3();

  function bindGeometry(shirt: Mesh) {
    const base = shirt.geometry;
    if (base === workingGeo) return;
    if (workingGeo) workingGeo.dispose();
    sourceGeo = base;
    workingGeo = base.clone();
    // Ensure smooth, non-quantized float positions and normals for subtle millimeter cloth displacement.
    const posAttr = workingGeo.getAttribute("position");
    const count = posAttr.count;
    const posFloat = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      posFloat[i * 3] = posAttr.getX(i);
      posFloat[i * 3 + 1] = posAttr.getY(i);
      posFloat[i * 3 + 2] = posAttr.getZ(i);
    }
    workingGeo.setAttribute("position", new BufferAttribute(posFloat, 3));
    const normFloat = new Float32Array(count * 3);
    workingGeo.setAttribute("normal", new BufferAttribute(normFloat, 3));

    // Weld UV-seam split vertices sharing identical positions so cloth normals never crease or crack across seams.
    const posMap = new Map<string, number[]>();
    for (let i = 0; i < count; i++) {
      const key = `${Math.round(posFloat[i * 3]! * 1e4)},${Math.round(posFloat[i * 3 + 1]! * 1e4)},${Math.round(posFloat[i * 3 + 2]! * 1e4)}`;
      let list = posMap.get(key);
      if (!list) {
        list = [];
        posMap.set(key, list);
      }
      list.push(i);
    }
    seamGroups = [];
    for (const list of posMap.values()) {
      if (list.length > 1) seamGroups.push(list);
    }

    restPos = posFloat.slice();
    restNorm = new Float32Array(count * 3);
    const baseIdx = workingGeo.getIndex();
    if (baseIdx) {
      recomputeNormals(restPos, normFloat, baseIdx.array);
      restNorm.set(normFloat);
    }
    hemW = new Float32Array(count);
    pullR = new Float32Array(count);
    pullL = new Float32Array(count);
    axillaR = new Float32Array(count);
    axillaL = new Float32Array(count);
    sleeveDrapeR = new Float32Array(count);
    sleeveDrapeL = new Float32Array(count);
    foldR = new Float32Array(count);
    foldL = new Float32Array(count);
    chestW = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const x = restPos[i * 3]!;
      const y = restPos[i * 3 + 1]!;
      const z = restPos[i * 3 + 2]!;
      const ax = Math.abs(x);
      // Keep the upper back (behind the shoulders/neck) strictly untouched so LongHair stays clear.
      const backSafety = 1 - MathUtils.smoothstep(-z, 0.035, 0.085) * MathUtils.smoothstep(y, -0.18, 0.08);
      // Collar stays anchored smoothly around the neck.
      const collarAnchor = 1 - MathUtils.smoothstep(y, 0.08, 0.145) * (1 - MathUtils.smoothstep(ax, 0.06, 0.13));

      // Loose lower hem weight (peaks at y = -0.348, fades out above mid-torso).
      hemW[i] = MathUtils.smoothstep(-y, 0.06, 0.34) * (1 - MathUtils.smoothstep(ax, 0.16, 0.23)) * backSafety;

      // Diagonal fabric pull field from each shoulder/armpit down the matching side seam and across chest.
      const rightSide = MathUtils.smoothstep(-x, -0.06, 0.17);
      const leftSide = MathUtils.smoothstep(x, -0.06, 0.17);
      const torsoBand = (1 - MathUtils.smoothstep(ax, 0.175, 0.235)) * (1 - MathUtils.smoothstep(y, 0.09, 0.155));
      const vertPull = 0.35 + 0.65 * MathUtils.smoothstep(-y, -0.04, 0.32);
      pullR[i] = rightSide * torsoBand * vertPull * collarAnchor * backSafety;
      pullL[i] = leftSide * torsoBand * vertPull * collarAnchor * backSafety;

      // Underarm gusset volume preservation where sleeve and torso skinning meet.
      const armpitY = Math.exp(-(((y - 0.025) / 0.055) ** 2));
      const armpitX = Math.exp(-(((ax - 0.168) / 0.036) ** 2));
      const frontAxilla = MathUtils.smoothstep(z, -0.05, 0.03);
      axillaR[i] = x < 0 ? armpitY * armpitX * frontAxilla : 0;
      axillaL[i] = x > 0 ? armpitY * armpitX * frontAxilla : 0;

      // Sleeve underside gravity drape (lower half of sleeve cylinder outside shoulder).
      const sleeveOut = MathUtils.smoothstep(ax, 0.175, 0.255);
      const underSleeve = MathUtils.smoothstep(-y, -0.08, 0.05);
      sleeveDrapeR[i] = x < 0 ? sleeveOut * underSleeve * backSafety : 0;
      sleeveDrapeL[i] = x > 0 ? sleeveOut * underSleeve * backSafety : 0;

      // Radiating tension wrinkle phase from each shoulder joint across front chest & side.
      const frontMask = MathUtils.smoothstep(z, -0.01, 0.055) * torsoBand * collarAnchor;
      const angR = Math.atan2(y - 0.09, x + 0.17);
      const angL = Math.atan2(y - 0.09, 0.17 - x);
      const distR = Math.hypot(x + 0.17, y - 0.09);
      const distL = Math.hypot(0.17 - x, y - 0.09);
      const envR = MathUtils.smoothstep(distR, 0.03, 0.11) * (1 - MathUtils.smoothstep(distR, 0.22, 0.36));
      const envL = MathUtils.smoothstep(distL, 0.03, 0.11) * (1 - MathUtils.smoothstep(distL, 0.22, 0.36));
      foldR[i] = frontMask * envR * Math.sin(angR * 9.5 + distR * 12);
      foldL[i] = frontMask * envL * Math.sin(angL * 9.5 + distL * 12);

      // Front chest breathing fabric expansion.
      chestW[i] =
        MathUtils.smoothstep(z, 0.01, 0.075) *
        (1 - MathUtils.smoothstep(ax, 0.11, 0.19)) *
        Math.exp(-(((y + 0.03) / 0.13) ** 2)) *
        collarAnchor;
    }

    shirt.geometry = workingGeo;
    lastSig = "";
  }

  function recomputeNormals(pos: Float32Array, norm: Float32Array, index: ArrayLike<number>) {
    norm.fill(0);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]! * 3;
      const b = index[i + 1]! * 3;
      const c = index[i + 2]! * 3;
      pA.set(pos[a]!, pos[a + 1]!, pos[a + 2]!);
      pB.set(pos[b]!, pos[b + 1]!, pos[b + 2]!);
      pC.set(pos[c]!, pos[c + 1]!, pos[c + 2]!);
      cb.subVectors(pC, pB);
      ab.subVectors(pA, pB);
      cb.cross(ab);
      norm[a] = norm[a]! + cb.x;
      norm[a + 1] = norm[a + 1]! + cb.y;
      norm[a + 2] = norm[a + 2]! + cb.z;
      norm[b] = norm[b]! + cb.x;
      norm[b + 1] = norm[b + 1]! + cb.y;
      norm[b + 2] = norm[b + 2]! + cb.z;
      norm[c] = norm[c]! + cb.x;
      norm[c + 1] = norm[c + 1]! + cb.y;
      norm[c + 2] = norm[c + 2]! + cb.z;
    }
    // Average accumulated face normals across welded UV-seam split vertices before normalizing.
    for (let g = 0; g < seamGroups.length; g++) {
      const group = seamGroups[g]!;
      let sx = 0,
        sy = 0,
        sz = 0;
      for (let k = 0; k < group.length; k++) {
        const idx3 = group[k]! * 3;
        sx += norm[idx3]!;
        sy += norm[idx3 + 1]!;
        sz += norm[idx3 + 2]!;
      }
      for (let k = 0; k < group.length; k++) {
        const idx3 = group[k]! * 3;
        norm[idx3] = sx;
        norm[idx3 + 1] = sy;
        norm[idx3 + 2] = sz;
      }
    }
    for (let i = 0; i < norm.length; i += 3) {
      const x = norm[i]!;
      const y = norm[i + 1]!;
      const z = norm[i + 2]!;
      const len = Math.hypot(x, y, z);
      if (len > 1e-8) {
        const inv = 1 / len;
        norm[i] = x * inv;
        norm[i + 1] = y * inv;
        norm[i + 2] = z * inv;
      } else {
        norm[i] = restNorm[i]!;
        norm[i + 1] = restNorm[i + 1]!;
        norm[i + 2] = restNorm[i + 2]!;
      }
    }
  }

  return {
    /** Re-binds after fitShirt() or refine() swaps the underlying Jersey geometry. */
    sync(shirt: Mesh) {
      if (shirt.geometry !== workingGeo) bindGeometry(shirt);
    },
    reset() {
      if (workingGeo) {
        workingGeo.dispose();
        workingGeo = undefined;
      }
      sourceGeo = undefined;
      sYaw.value = sYaw.vel = 0;
      sRoll.value = sRoll.vel = 0;
      sPitch.value = sPitch.vel = 0;
      sRaiseR.value = sRaiseR.vel = 0;
      sRaiseL.value = sRaiseL.vel = 0;
      lastSig = "";
    },
    update(shirt: Mesh, input: ClothInput) {
      if (shirt.geometry !== workingGeo) bindGeometry(shirt);
      if (!workingGeo) return;

      const rRaise = stepSpring(sRaiseR, input.raiseR, input.dt, 95, 16);
      const lRaise = stepSpring(sRaiseL, input.raiseL, input.dt, 95, 16);
      const lagYaw = stepSpring(sYaw, input.torsoTurn, input.dt, 48, 10.5) - input.torsoTurn;
      const lagRoll = stepSpring(sRoll, input.torsoRoll, input.dt, 48, 10.5) - input.torsoRoll;
      const lagPitch = stepSpring(sPitch, input.torsoPitch, input.dt, 52, 11) - input.torsoPitch;

      const sig = `${Math.round(rRaise * 400)},${Math.round(lRaise * 400)},${Math.round(input.protractR * 200)},${Math.round(input.protractL * 200)},${Math.round(lagYaw * 120)},${Math.round(lagRoll * 120)},${Math.round(lagPitch * 120)},${Math.round(input.breath * 200)}`;
      if (sig === lastSig) return;
      lastSig = sig;

      const posAttr = workingGeo.getAttribute("position") as BufferAttribute;
      const normAttr = workingGeo.getAttribute("normal") as BufferAttribute;
      const pos = posAttr.array as Float32Array;
      const norm = normAttr.array as Float32Array;
      const count = posAttr.count;

      const hemSwayX = MathUtils.clamp(lagYaw * 0.0022 - lagRoll * 0.0028, -0.014, 0.014);
      const hemSwayZ = MathUtils.clamp(lagPitch * 0.0022 + (input.breath - 0.5) * 0.003, -0.01, 0.01);
      const breathOut = input.breath * 0.0042;
      const breathUp = input.breath * 0.0022;

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const rx = restPos[i3]!;
        const ry = restPos[i3 + 1]!;
        const rz = restPos[i3 + 2]!;
        const nx = restNorm[i3]!;
        const ny = restNorm[i3 + 1]!;
        const nz = restNorm[i3 + 2]!;

        const pR = pullR[i]! * rRaise;
        const pL = pullL[i]! * lRaise;
        const aR = axillaR[i]! * (rRaise * 0.8 + input.protractR * 0.35);
        const aL = axillaL[i]! * (lRaise * 0.8 + input.protractL * 0.35);
        const dR = sleeveDrapeR[i]! * rRaise;
        const dL = sleeveDrapeL[i]! * lRaise;
        const hw = hemW[i]!;
        const cw = chestW[i]!;

        // 1. Diagonal shirt lift & side stretch when arms raise.
        let dx = -0.0055 * pR + 0.0055 * pL;
        let dy = 0.0155 * pR + 0.0155 * pL;
        let dz = 0.0025 * (pR + pL);

        // 2. Dynamic radiating tension folds across front chest & side ribcage.
        const fold = (foldR[i]! * rRaise + foldL[i]! * lRaise) * 0.0022;
        dx += nx * fold;
        dy += ny * fold;
        dz += nz * fold;

        // 3. Underarm gusset volume preservation (eliminates dark inward skinning pinch).
        dx += -0.0045 * aR + 0.0045 * aL + nx * 0.0035 * (aR + aL);
        dy += 0.004 * (aR + aL);
        dz += 0.0055 * (aR + aL);

        // 4. Sleeve underside gravity drape when arm lifts.
        dy -= 0.0065 * (dR + dL);

        // 5. Critically-damped hem inertia + ribcage breathing expansion.
        dx += hw * hemSwayX;
        dy += cw * breathUp - hw * Math.abs(hemSwayX) * 0.25;
        dz += hw * hemSwayZ + cw * breathOut;

        pos[i3] = rx + dx;
        pos[i3 + 1] = ry + dy;
        pos[i3 + 2] = rz + dz;
      }

      const idx = workingGeo.getIndex();
      if (idx) recomputeNormals(pos, norm, idx.array);
      posAttr.needsUpdate = true;
      normAttr.needsUpdate = true;
    },
    get sourceGeometry() {
      return sourceGeo;
    },
  };
}
