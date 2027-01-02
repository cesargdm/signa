import {
  Color,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type Material,
} from "three";

const preparedGeometries = new WeakSet<BufferGeometry>();

function prepareHairGeometry(mesh: Mesh, isLong: boolean) {
  const geom = mesh.geometry;
  if (preparedGeometries.has(geom)) return;
  preparedGeometries.add(geom);

  const pos = geom.getAttribute("position");
  const col = geom.getAttribute("color");
  const idx = geom.getIndex();
  if (!pos || !idx) return;

  const n = pos.count;
  const origX = new Float32Array(n);
  const origY = new Float32Array(n);
  const origZ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    origX[i] = pos.getX(i);
    origY[i] = pos.getY(i);
    origZ[i] = pos.getZ(i);
  }

  // Group co-located UV-seam vertices so crown smoothing never opens seams.
  const keyToRep = new Map<string, number>();
  const rep = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(origX[i]! * 2000)},${Math.round(origY[i]! * 2000)},${Math.round(origZ[i]! * 2000)}`;
    let r = keyToRep.get(k);
    if (r === undefined) {
      r = i;
      keyToRep.set(k, r);
    }
    rep[i] = r;
  }

  const accX = new Float32Array(n);
  const accY = new Float32Array(n);
  const accZ = new Float32Array(n);
  const deg = new Float32Array(n);
  const addEdge = (a: number, b: number) => {
    const ra = rep[a]!;
    const rb = rep[b]!;
    if (ra === rb) return;
    accX[ra] = accX[ra]! + origX[rb]!;
    accY[ra] = accY[ra]! + origY[rb]!;
    accZ[ra] = accZ[ra]! + origZ[rb]!;
    deg[ra] = deg[ra]! + 1;
    accX[rb] = accX[rb]! + origX[ra]!;
    accY[rb] = accY[rb]! + origY[ra]!;
    accZ[rb] = accZ[rb]! + origZ[ra]!;
    deg[rb] = deg[rb]! + 1;
  };
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t);
    const b = idx.getX(t + 1);
    const c = idx.getX(t + 2);
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  const headCenterY = 0.325;
  const headCenterZ = -0.005;
  let moved = false;
  let colDirty = false;
  for (let i = 0; i < n; i++) {
    let x = origX[i]!;
    let y = origY[i]!;
    let z = origZ[i]!;
    const alpha = col && col.itemSize === 4 ? col.getW(i) : 1;

    // 1. Gently round angular crown silhouette facets while strictly keeping outward radial distance from scalp.
    if (y > 0.365 && z < 0.068 && alpha > 0.92) {
      const r = rep[i]!;
      const d = deg[r]!;
      if (d > 2) {
        const avgX = accX[r]! / d;
        const avgY = accY[r]! / d;
        const avgZ = accZ[r]! / d;
        const w = 0.22 * MathUtils.smoothstep(y, 0.365, 0.395);
        const nx = x + (avgX - x) * w;
        const ny = y + (avgY - y) * w;
        const nz = z + (avgZ - z) * w;
        const rOld = Math.hypot(x, y - headCenterY, z - headCenterZ);
        const rNew = Math.hypot(nx, ny - headCenterY, nz - headCenterZ);
        const push = rNew > 1e-5 && rNew < rOld ? rOld / rNew : 1;
        x = nx * push;
        y = headCenterY + (ny - headCenterY) * push;
        z = headCenterZ + (nz - headCenterZ) * push;
        moved = true;
      }
    }

    // 2. Seat hovering front-temple hair cards (z > 0.024) smoothly closer to the skull to close the temple gap.
    if (z > 0.024 && y > 0.302 && y < 0.372 && Math.abs(x) > 0.06) {
      const templeMask =
        MathUtils.smoothstep(z, 0.024, 0.048) *
        MathUtils.smoothstep(y, 0.302, 0.324) *
        (1 - MathUtils.smoothstep(y, 0.352, 0.374));
      const excess = Math.abs(x) - 0.06;
      x -= Math.sign(x) * excess * (isLong ? 0.36 : 0.3) * templeMask;
      moved = true;
    }

    // 3. Soften LongHair's stiff outward A-frame flare behind the neck into a natural cascading drape.
    if (isLong && y < 0.27) {
      const drop = MathUtils.smoothstep(0.27 - y, 0, 0.22);
      const midFlare = Math.sin(Math.min(1, (0.27 - y) / 0.34) * Math.PI);
      x *= 1 - 0.13 * drop - 0.04 * midFlare;
      const wave = Math.sin(y * 18.5 + z * 9.0) * 0.0022 * drop;
      x += Math.sign(x || 1) * wave;
      z -= 0.002 * drop;
      moved = true;
    }

    if (moved) pos.setXYZ(i, x, y, z);

    // 4. Lift crushed-black luminance on LongHair lower strands & add subtle root AO on hovering temple edges.
    if (col) {
      let cr = col.getX(i);
      let cg = col.getY(i);
      let cb = col.getZ(i);
      const ca = col.itemSize === 4 ? col.getW(i) : 1;
      let changed = false;

      if (isLong && y < 0.26) {
        const lower = MathUtils.smoothstep(0.26 - y, 0, 0.16);
        const lift = 1 + 0.42 * lower;
        const floor = 0.03 * lower;
        cr = Math.min(1, cr * lift + floor);
        cg = Math.min(1, cg * lift + floor * 0.86);
        cb = Math.min(1, cb * lift + floor * 0.74);
        changed = true;
      }

      if (z > 0.025 && y > 0.305 && y < 0.368 && Math.abs(x) > 0.052 && ca < 0.65) {
        // Soften bright pale edge shading on semi-transparent temple cards so they blend warmly into skin.
        cr *= 0.82;
        cg *= 0.78;
        cb *= 0.72;
        changed = true;
      }

      if (changed) {
        if (col.itemSize === 4) col.setXYZW(i, cr, cg, cb, ca);
        else col.setXYZ(i, cr, cg, cb);
        colDirty = true;
      }
    }
  }

  // Keep the smoothly authored GLB normals intact (recomputing flat per-card normals creates harsh polygon glints).
  if (moved) pos.needsUpdate = true;
  if (col && colDirty) col.needsUpdate = true;
}

function tuneHairMaterial(mat: Material, isLong: boolean, asl: boolean, fringe: boolean) {
  if (!(mat instanceof MeshStandardMaterial)) return;
  const baseHex = isLong ? (asl ? 0xf4c295 : 0xc2b2a8) : asl ? 0xffdfb9 : 0xc9bab0;
  mat.color.setHex(baseHex);
  mat.roughness = fringe ? 0.66 : isLong ? 0.54 : 0.55;
  mat.metalness = 0;
  // Match skin's studio environment balance so hair sits naturally in the same lighting without harsh rim glare.
  mat.envMapIntensity = fringe ? 0.12 : 0.24;

  // Use the embedded hair strand texture as fine micro-bump relief so individual strands catch soft directional light.
  if (mat.map) {
    mat.bumpMap = mat.map;
    mat.bumpScale = isLong ? 0.0036 : 0.0032;
  }

  if (mat instanceof MeshPhysicalMaterial) {
    // Soft silky cuticle luster on the core; suppress specular on overlapping fringe cards to eliminate white edge halos.
    mat.specularIntensity = fringe ? 0.04 : isLong ? 0.22 : 0.18;
    mat.specularColor = new Color(asl ? 0xdca97d : 0x876c5b);
    mat.sheen = fringe ? 0 : 0.06;
    mat.sheenRoughness = 0.72;
    mat.sheenColor = new Color(asl ? 0xa36840 : 0x423228);
  }

  if (fringe) {
    // Soft feathered hairline & wisp pass: depth-tested against core so back cards never bleed through front locks.
    mat.transparent = true;
    mat.alphaTest = 0;
    mat.depthWrite = false;
    mat.depthTest = true;
    mat.opacity = 1;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -0.25;
    mat.polygonOffsetUnits = -0.25;
  } else {
    // Depth-writing solid hair core: casts real soft shadows onto forehead & neck while keeping hairline wisps soft.
    mat.transparent = false;
    mat.alphaTest = 0.74;
    mat.depthWrite = true;
    mat.depthTest = true;
    mat.opacity = 1;
    mat.polygonOffset = false;
  }
  mat.needsUpdate = true;
}

/** Enhances a hair mesh with geometry refinement, strand bump relief, natural cuticle sheen, and two-pass sorting. */
export function enhanceHairMesh(mesh: Mesh, isLong: boolean, asl: boolean) {
  prepareHairGeometry(mesh, isLong);
  const coreMat = mesh.material;
  if (Array.isArray(coreMat)) return;

  tuneHairMaterial(coreMat, isLong, asl, false);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  let fringe = mesh.children.find(
    (child): child is Mesh => child instanceof Mesh && child.userData.hairFringe === true,
  );
  if (!fringe) {
    const fringeMat = coreMat.clone();
    tuneHairMaterial(fringeMat, isLong, asl, true);
    fringe = new Mesh(mesh.geometry, fringeMat);
    fringe.userData.hairFringe = true;
    fringe.castShadow = false;
    fringe.receiveShadow = true;
    fringe.renderOrder = 2;
    mesh.add(fringe);
  } else {
    if (fringe.geometry !== mesh.geometry) {
      fringe.geometry = mesh.geometry;
      const oldMat = fringe.material;
      const nextMat = coreMat.clone();
      tuneHairMaterial(nextMat, isLong, asl, true);
      fringe.material = nextMat;
      if (!Array.isArray(oldMat)) oldMat.dispose();
    } else if (!Array.isArray(fringe.material)) {
      tuneHairMaterial(fringe.material, isLong, asl, true);
    }
  }
}
