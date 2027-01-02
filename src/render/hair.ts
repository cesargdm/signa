import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
  Vector3,
  type Texture,
} from "three/webgpu";
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cross,
  dot,
  float,
  max,
  mix,
  modelWorldMatrix,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  smoothstep,
  sqrt,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

function mulberry32(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cachedFiberTex: DataTexture | undefined;

/**
 * Generates a seamless tileable 512x512 multi-scale hair fiber detail texture:
 * - R: crisp individual hair fiber luminance & melanin variation (upgrades 48px GLB scalp texture to sub-mm fibers)
 * - G: cross-fiber cylindrical normal slope (-1..1 mapped to 0..1) for 3D micro-strand lighting relief
 * - B: per-fiber Kajiya-Kay tangent shift for shimmering broken anisotropic sheen ribbons
 * - A: high-frequency wispy alpha modulation to turn blurry hairline/tip fades into sharp individual hair filaments
 */
function getFiberDetailTexture(): DataTexture {
  if (cachedFiberTex) return cachedFiberTex;
  const W = 512;
  const H = 512;
  const lum = new Float32Array(W * H);
  const slope = new Float32Array(W * H);
  const shift = new Float32Array(W * H);
  const alpha = new Float32Array(W * H);
  const weight = new Float32Array(W * H);

  const rand = mulberry32(77351);
  // 260 seamlessly tiled vertical wavy micro-fibers spanning 512px (~2px average spacing = razor-sharp strands).
  const strandCount = 280;
  for (let k = 0; k < strandCount; k++) {
    const baseX = ((k + rand()) / strandCount) * W;
    // Integer cycles in Y so the texture wraps seamlessly vertically AND horizontally.
    const cycles = 1 + Math.floor(rand() * 3);
    const phase = rand() * Math.PI * 2;
    const amp = 1.4 + rand() * 3.8;
    const radius = 0.85 + rand() * 1.45;
    const strandLum = 0.52 + rand() * 0.68;
    const strandShift = 0.1 + rand() * 0.8;
    const strandAlpha = 0.35 + rand() * 0.65;

    for (let y = 0; y < H; y++) {
      const v = y / H;
      const cx = baseX + Math.sin(v * Math.PI * 2 * cycles + phase) * amp;
      const halfSpan = Math.ceil(radius * 2.4);
      for (let dxI = -halfSpan; dxI <= halfSpan; dxI++) {
        const px = Math.floor(cx) + dxI;
        const x = ((px % W) + W) % W;
        const d = (px - cx) / radius;
        const g = Math.exp(-0.5 * d * d);
        if (g < 0.02) continue;
        const idx = y * W + x;
        lum[idx] = lum[idx]! + strandLum * g;
        slope[idx] = slope[idx]! + MathUtils.clamp(d * 0.72, -1, 1) * g;
        shift[idx] = shift[idx]! + strandShift * g;
        alpha[idx] = Math.max(alpha[idx]!, g * strandAlpha);
        weight[idx] = weight[idx]! + g;
      }
    }
  }

  const bytes = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const w = weight[i]!;
    const inv = w > 1e-5 ? 1 / w : 0;
    const l = w > 1e-5 ? MathUtils.clamp(lum[i]! * inv, 0.25, 1.25) : 0.65;
    const sl = w > 1e-5 ? MathUtils.clamp(slope[i]! * inv, -1, 1) : 0;
    const sh = w > 1e-5 ? MathUtils.clamp(shift[i]! * inv, 0, 1) : 0.5;
    const al = MathUtils.clamp(alpha[i]!, 0, 1);
    const idx = i * 4;
    // Normalize luminance around ~0.85 so multiplying into the GLB albedo preserves calibrated brightness while adding crisp fiber detail.
    bytes[idx] = Math.round(MathUtils.clamp((l / 1.25) * 255, 0, 255));
    bytes[idx + 1] = Math.round((sl * 0.5 + 0.5) * 255);
    bytes[idx + 2] = Math.round(sh * 255);
    bytes[idx + 3] = Math.round(al * 255);
  }

  const tex = new DataTexture(bytes, W, H, RGBAFormat, UnsignedByteType);
  tex.colorSpace = NoColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedFiberTex = tex;
  return tex;
}

type HairPalette = {
  baseHex: number;
  specPrimary: number;
  specSecondary: number;
  rimWarm: number;
  primaryGain: number;
  secondaryGain: number;
};

function hairPalette(isLong: boolean, asl: boolean): HairPalette {
  if (asl) {
    return isLong
      ? {
          baseHex: 0xebb88d,
          specPrimary: 0xfff0e2,
          specSecondary: 0xc77d48,
          rimWarm: 0xb06c3e,
          primaryGain: 0.24,
          secondaryGain: 0.36,
        }
      : {
          baseHex: 0xfad8b6,
          specPrimary: 0xffefe0,
          specSecondary: 0xb5774a,
          rimWarm: 0x9c643e,
          primaryGain: 0.22,
          secondaryGain: 0.32,
        };
  }
  return isLong
    ? {
        baseHex: 0xc8b6ac,
        specPrimary: 0xf7ece4,
        specSecondary: 0x8f664f,
        rimWarm: 0x755240,
        primaryGain: 0.24,
        secondaryGain: 0.36,
      }
    : {
        baseHex: 0xcebeb4,
        specPrimary: 0xf5eae2,
        specSecondary: 0x87604a,
        rimWarm: 0x6e4d3c,
        primaryGain: 0.22,
        secondaryGain: 0.32,
      };
}

type HairUniforms = {
  baseColor: { value: Color };
  specPrimary: { value: Color };
  specSecondary: { value: Color };
  rimWarm: { value: Color };
  primaryGain: { value: number };
  secondaryGain: { value: number };
};

/**
 * Builds a cinema-grade TSL Kajiya-Kay / Marschner dual-lobe anisotropic hair shader directly on the
 * GLB artist-authored hair cards, synthesizing crisp sub-mm fibers, 3D fiber cross-normals, and wispy alpha breakup.
 */
function createHairNodeMaterial(opts: {
  baseMap: Texture | null;
  isLong: boolean;
  asl: boolean;
  fringe: boolean;
  alphaCutoff: number;
}): { material: MeshPhysicalNodeMaterial; uniforms: HairUniforms } {
  const pal = hairPalette(opts.isLong, opts.asl);
  const uBase = uniform(new Color(pal.baseHex));
  const uSpec1 = uniform(new Color(pal.specPrimary));
  const uSpec2 = uniform(new Color(pal.specSecondary));
  const uRim = uniform(new Color(pal.rimWarm));
  const uGain1 = uniform(opts.fringe ? pal.primaryGain * 0.22 : pal.primaryGain);
  const uGain2 = uniform(opts.fringe ? pal.secondaryGain * 0.34 : pal.secondaryGain);

  const mat = new MeshPhysicalNodeMaterial();
  mat.side = DoubleSide;
  mat.roughness = opts.fringe ? 0.78 : 0.68;
  mat.metalness = 0;
  // Suppress isotropic GGX glare so Kajiya-Kay dual-lobe anisotropic sheen drives all realistic hair luster.
  mat.specularIntensity = opts.fringe ? 0.02 : 0.05;
  mat.envMapIntensity = opts.fringe ? 0.1 : 0.18;
  mat.sheen = 0;

  const uvNode = uv();
  const baseTex = opts.baseMap ? texture(opts.baseMap, uvNode) : null;
  const fiberTex = getFiberDetailTexture();
  // Align procedural hair fibers strictly parallel to the actual texture strand orientation in each UV atlas region:
  // middle strip (v in 0.14..0.42) has vertical strands; bottom crown/bangs cards (v > 0.44) sweep horizontally.
  const cardRegion = smoothstep(float(0.4), float(0.46), uvNode.y);
  const vertMain = texture(fiberTex, vec2(uvNode.x.mul(5.5), uvNode.y.mul(2.4)));
  const vertFine = texture(fiberTex, vec2(uvNode.x.mul(11.5).add(0.37), uvNode.y.mul(4.2)));
  const horizMain = texture(fiberTex, vec2(uvNode.y.mul(5.8), uvNode.x.mul(2.6)));
  const horizFine = texture(fiberTex, vec2(uvNode.y.mul(12.0).add(0.41), uvNode.x.mul(4.4)));
  const fiberSample = mix(vertMain, horizMain, cardRegion);
  const fineSample = mix(vertFine, horizFine, cardRegion);

  const vCol4 = attribute("color", "vec4");
  const texRgb = baseTex ? baseTex.rgb : vec3(1, 1, 1);
  const rawAlpha = baseTex ? baseTex.a.mul(vCol4.a) : vCol4.a;

  // Blend multi-scale procedural hair fibers into the base albedo so the 48px scalp texture resolves into crisp fine hairs.
  const fiberDetail = mix(float(0.76), float(1.24), fiberSample.r.mul(0.65).add(fineSample.r.mul(0.35)));
  // Keep top baby-wisp band (v < 0.14) faithful to its fine hairline texture while sharpening all cap & lock bands.
  const detailMask = smoothstep(float(0.11), float(0.16), uvNode.y);
  const strandMod = mix(float(1), fiberDetail, detailMask.mul(0.72));

  mat.colorNode = texRgb.mul(vCol4.rgb).mul(uBase).mul(strandMod);

  // Break blurry semi-transparent hairline, temple & ponytail tip fades into crisp individual hair filaments.
  const fiberMask = fiberSample.a.mul(0.65).add(fineSample.a.mul(0.35));
  const edgeZone = float(1).sub(smoothstep(float(0.78), float(0.98), rawAlpha));
  const sharpenedAlpha = clamp(rawAlpha.add(fiberMask.sub(0.46).mul(0.38).mul(edgeZone).mul(detailMask)), 0, 1);
  mat.opacityNode = sharpenedAlpha;

  // World-space anatomical strand tangent (transforms accurately under head motion and ASL -X mirroring).
  const tLocal = attribute("hairTangent", "vec3");
  const T = normalize(modelWorldMatrix.mul(vec4(tLocal, 0)).xyz);
  const Nraw = normalWorld;
  const B = normalize(cross(Nraw, T));
  // Perturb normal slightly sideways across each individual fiber cylinder for micro-strand 3D light relief.
  const fiberSlope = fiberSample.g.sub(0.5).mul(2).mul(0.65).add(fineSample.g.sub(0.5).mul(2).mul(0.35));
  const N = normalize(Nraw.add(B.mul(fiberSlope.mul(0.24).mul(detailMask))));
  const V = normalize(cameraPosition.sub(positionWorld));

  // Per-fiber tangent shift breaks up the specular band into shimmering natural hair strands.
  const shift = fiberSample.b.sub(0.5).mul(0.36).add(fineSample.b.sub(0.5).mul(0.18));

  // Studio lighting: key (-0.84, 0.52, 1.05), portrait front-upper beauty dish, overhead strip, neutral rear rim.
  const Lkey = normalize(vec3(-0.84, 0.52, 1.05));
  const Lfront = normalize(vec3(0.28, 0.72, 0.88));
  const Ltop = normalize(vec3(0.08, 0.96, 0.25));
  const Lrim = normalize(vec3(0.95, 0.65, -1.0));

  const kkLobes = (L: typeof Lkey, weight: number) => {
    const H = normalize(L.add(V));
    // Primary R cuticle lobe (tight, shifted toward root) + Secondary TRT melanin lobe (broader, warm, shifted toward tip).
    const T1 = normalize(T.add(N.mul(float(-0.07).add(shift))));
    const T2 = normalize(T.add(N.mul(float(0.14).add(shift.mul(1.3)))));
    const d1 = dot(T1, H);
    const d2 = dot(T2, H);
    const s1 = sqrt(max(float(0), float(1).sub(d1.mul(d1))));
    const s2 = sqrt(max(float(0), float(1).sub(d2.mul(d2))));
    const lit = smoothstep(float(-0.2), float(0.45), dot(N, L)).mul(weight);
    const primary = pow(s1, float(88)).mul(uGain1).mul(uSpec1);
    const secondary = pow(s2, float(19)).mul(uGain2).mul(uSpec2);
    return primary.add(secondary).mul(lit);
  };

  // Subtle warm backlit transmission on outer silhouette edges so dark hair never reads as a flat cutout.
  const fresnel = pow(clamp(float(1).sub(abs(dot(N, V))), 0, 1), float(3.4));
  const backGlow = uRim
    .mul(fresnel)
    .mul(opts.fringe ? 0.03 : 0.09)
    .mul(smoothstep(float(-0.15), float(0.55), N.y.add(0.4)));

  // Modulate sheen by combined texture + fiber luminance so grooves stay deep and raised strands catch the gleam.
  const strandLuma = clamp(dot(texRgb, vec3(0.3, 0.59, 0.11)).mul(strandMod), 0.25, 1.28);
  const hairSheen = kkLobes(Lkey, 0.95)
    .add(kkLobes(Lfront, 0.58))
    .add(kkLobes(Ltop, 0.65))
    .add(kkLobes(Lrim, 0.34))
    .add(backGlow)
    .mul(strandLuma);

  mat.emissiveNode = hairSheen;

  if (opts.fringe) {
    mat.transparent = true;
    mat.alphaTest = 0;
    mat.depthWrite = false;
    mat.depthTest = true;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -0.25;
    mat.polygonOffsetUnits = -0.25;
  } else {
    mat.transparent = false;
    mat.alphaTest = opts.alphaCutoff;
    mat.depthWrite = true;
    mat.depthTest = true;
    mat.polygonOffset = false;
  }

  // Keep map reference on core material so scene.ts refine() disposes GLB maps cleanly.
  if (!opts.fringe && opts.baseMap) {
    mat.map = opts.baseMap;
  }
  mat.userData.hairNodeMat = true;

  const uniforms: HairUniforms = {
    baseColor: uBase,
    specPrimary: uSpec1,
    specSecondary: uSpec2,
    rimWarm: uRim,
    primaryGain: uGain1,
    secondaryGain: uGain2,
  };
  mat.userData.hairUniforms = uniforms;
  return { material: mat, uniforms };
}

function updateHairUniforms(uniforms: HairUniforms, isLong: boolean, asl: boolean, fringe: boolean) {
  const pal = hairPalette(isLong, asl);
  uniforms.baseColor.value.setHex(pal.baseHex);
  uniforms.specPrimary.value.setHex(pal.specPrimary);
  uniforms.specSecondary.value.setHex(pal.specSecondary);
  uniforms.rimWarm.value.setHex(pal.rimWarm);
  uniforms.primaryGain.value = fringe ? pal.primaryGain * 0.22 : pal.primaryGain;
  uniforms.secondaryGain.value = fringe ? pal.secondaryGain * 0.34 : pal.secondaryGain;
}

type SkullSampler = (x: number, y: number, z: number) => number;
const HEAD_CY = 0.312;
const HEAD_CZ = -0.006;

/** Fast polar-grid skull radius sampler built directly from Face / FemaleFace geometry. */
function buildSkullSampler(faceMesh: Mesh | undefined): SkullSampler {
  const AZ = 48;
  const EL = 24;
  const grid = new Float32Array(AZ * EL);
  for (let ie = 0; ie < EL; ie++) {
    const phi = -0.75 + (ie / (EL - 1)) * (Math.PI * 0.5 + 0.75);
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    for (let ia = 0; ia < AZ; ia++) {
      const th = (ia / AZ) * Math.PI * 2 - Math.PI;
      grid[ie * AZ + ia] = 1 / Math.hypot((Math.sin(th) * cp) / 0.068, sp / 0.084, (Math.cos(th) * cp) / 0.095);
    }
  }
  const pos = faceMesh?.geometry.getAttribute("position");
  if (pos) {
    const measured = new Float32Array(AZ * EL);
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i);
      const dy = pos.getY(i) - HEAD_CY;
      const dz = pos.getZ(i) - HEAD_CZ;
      const r = Math.hypot(dx, dy, dz);
      if (r < 0.04) continue;
      const th = Math.atan2(dx, dz);
      const phi = Math.asin(MathUtils.clamp(dy / r, -1, 1));
      const ia = Math.floor((((th + Math.PI) / (Math.PI * 2)) * AZ + AZ) % AZ);
      const ie = MathUtils.clamp(Math.round(((phi + 0.75) / (Math.PI * 0.5 + 0.75)) * (EL - 1)), 0, EL - 1);
      const idx = ie * AZ + ia;
      if (r > measured[idx]!) measured[idx] = r;
    }
    for (let i = 0; i < grid.length; i++) {
      if (measured[i]! > 0.04) grid[i] = measured[i]!;
    }
  }
  const smooth = new Float32Array(grid.length);
  for (let ie = 0; ie < EL; ie++) {
    for (let ia = 0; ia < AZ; ia++) {
      const c = grid[ie * AZ + ia]!;
      const l = grid[ie * AZ + ((ia + AZ - 1) % AZ)]!;
      const r = grid[ie * AZ + ((ia + 1) % AZ)]!;
      const d = grid[Math.max(0, ie - 1) * AZ + ia]!;
      const u = grid[Math.min(EL - 1, ie + 1) * AZ + ia]!;
      smooth[ie * AZ + ia] = c * 0.4 + (l + r + d + u) * 0.15;
    }
  }
  return (x, y, z) => {
    const dx = x;
    const dy = y - HEAD_CY;
    const dz = z - HEAD_CZ;
    const len = Math.hypot(dx, dy, dz) || 1;
    const th = Math.atan2(dx, dz);
    const phi = Math.asin(MathUtils.clamp(dy / len, -1, 1));
    const fu = (((th + Math.PI) / (Math.PI * 2)) * AZ + AZ) % AZ;
    const fv = MathUtils.clamp(((phi + 0.75) / (Math.PI * 0.5 + 0.75)) * (EL - 1), 0, EL - 1);
    const u0 = Math.floor(fu) % AZ;
    const u1 = (u0 + 1) % AZ;
    const v0 = Math.floor(fv);
    const v1 = Math.min(EL - 1, v0 + 1);
    const tu = fu - Math.floor(fu);
    const tv = fv - v0;
    const r00 = smooth[v0 * AZ + u0]!;
    const r10 = smooth[v0 * AZ + u1]!;
    const r01 = smooth[v1 * AZ + u0]!;
    const r11 = smooth[v1 * AZ + u1]!;
    return (r00 * (1 - tu) + r10 * tu) * (1 - tv) + (r01 * (1 - tu) + r11 * tu) * tv;
  };
}

const preparedGeometries = new WeakSet<BufferGeometry>();

/** Refines the GLB hair geometry: closes hovering temple overhang, rounds crown dome, and computes exact flow tangents. */
function prepareHairGeometry(mesh: Mesh, skullR: SkullSampler, isLong: boolean) {
  const geom = mesh.geometry;
  if (preparedGeometries.has(geom)) return;
  preparedGeometries.add(geom);

  const pos = geom.getAttribute("position");
  const norm = geom.getAttribute("normal");
  const col = geom.getAttribute("color");
  const idx = geom.getIndex();
  if (!pos || !idx) return;

  const n = pos.count;
  const curX = new Float32Array(n);
  const curY = new Float32Array(n);
  const curZ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    curX[i] = pos.getX(i);
    curY[i] = pos.getY(i);
    curZ[i] = pos.getZ(i);
  }

  // Group co-located UV-seam vertices so 2-pass crown smoothing stays seamless.
  const keyToRep = new Map<string, number>();
  const rep = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(curX[i]! * 2000)},${Math.round(curY[i]! * 2000)},${Math.round(curZ[i]! * 2000)}`;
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
    accX[ra] = accX[ra]! + curX[rb]!;
    accY[ra] = accY[ra]! + curY[rb]!;
    accZ[ra] = accZ[ra]! + curZ[rb]!;
    deg[ra] = deg[ra]! + 1;
    accX[rb] = accX[rb]! + curX[ra]!;
    accY[rb] = accY[rb]! + curY[ra]!;
    accZ[rb] = accZ[rb]! + curZ[ra]!;
    deg[rb] = deg[rb]! + 1;
  };

  // 4 gentle tangential smoothing passes across the crown & upper sides to remove angular low-poly silhouette facets.
  for (let pass = 0; pass < 4; pass++) {
    accX.fill(0);
    accY.fill(0);
    accZ.fill(0);
    deg.fill(0);
    for (let t = 0; t < idx.count; t += 3) {
      addEdge(idx.getX(t), idx.getX(t + 1));
      addEdge(idx.getX(t + 1), idx.getX(t + 2));
      addEdge(idx.getX(t + 2), idx.getX(t));
    }
    for (let i = 0; i < n; i++) {
      const x = curX[i]!;
      const y = curY[i]!;
      const z = curZ[i]!;
      const alpha = col && col.itemSize === 4 ? col.getW(i) : 1;
      if (y <= 0.335 || z >= 0.068 || alpha <= 0.88) continue;
      const r = rep[i]!;
      const d = deg[r]!;
      if (d <= 2) continue;
      const w = 0.25 * MathUtils.smoothstep(y, 0.335, 0.382);
      const nx = x + (accX[r]! / d - x) * w;
      const ny = y + (accY[r]! / d - y) * w;
      const nz = z + (accZ[r]! / d - z) * w;
      const rOld = Math.hypot(x, y - 0.325, z + 0.005);
      const rNew = Math.hypot(nx, ny - 0.325, nz + 0.005);
      const push = rNew > 1e-5 && rNew < rOld ? rOld / rNew : 1;
      curX[i] = nx * push;
      curY[i] = 0.325 + (ny - 0.325) * push;
      curZ[i] = -0.005 + (nz + 0.005) * push;
    }
  }

  const tangents = new Float32Array(n * 3);
  const _n = new Vector3();
  const _flow = new Vector3();
  let colDirty = false;

  for (let i = 0; i < n; i++) {
    let x = curX[i]!;
    let y = curY[i]!;
    let z = curZ[i]!;

    // 1. Seat hovering front-temple overhang (z > 0.022) tightly against the skull and drape over the outer temple seam.
    // Leaves z <= 0.02 untouched so side scalp coverage stays 100% intact.
    if (z > 0.022 && y > 0.292 && y < 0.378 && Math.abs(x) > 0.046) {
      const dx = x;
      const dy = y - HEAD_CY;
      const dz = z - HEAD_CZ;
      const curR = Math.hypot(dx, dy, dz);
      const targetR = skullR(x, y, z) + (isLong ? 0.0036 : 0.0028);
      const mask =
        MathUtils.smoothstep(z, 0.022, 0.045) *
        MathUtils.smoothstep(y, 0.292, 0.314) *
        (1 - MathUtils.smoothstep(y, 0.358, 0.38));
      if (curR > targetR) {
        const pull = (curR - targetR) * (isLong ? 0.82 : 0.76) * mask;
        const s = (curR - pull) / curR;
        x = dx * s;
        y = HEAD_CY + dy * s;
        z = HEAD_CZ + dz * s;
      }
      // Tuck the outer temple hairline slightly lower & inward to cover the exposed portrait photo seam beside the brow.
      const cornerMask =
        MathUtils.smoothstep(z, 0.032, 0.056) *
        MathUtils.smoothstep(Math.abs(x), 0.046, 0.056) *
        (1 - MathUtils.smoothstep(Math.abs(x), 0.064, 0.072)) *
        MathUtils.smoothstep(y, 0.318, 0.336) *
        (1 - MathUtils.smoothstep(y, 0.352, 0.368));
      if (cornerMask > 0) {
        y -= 0.0042 * cornerMask;
        x -= Math.sign(x) * 0.0024 * cornerMask;
      }
    }

    // 2. Gently slim LongHair's bulky forehead bangs protrusion so it sits naturally on the brow.
    if (isLong && z > 0.055 && y > 0.338 && y < 0.405) {
      const dx = x;
      const dy = y - HEAD_CY;
      const dz = z - HEAD_CZ;
      const curR = Math.hypot(dx, dy, dz);
      const targetR = skullR(x, y, z) + 0.0075;
      if (curR > targetR) {
        const mask = MathUtils.smoothstep(z, 0.055, 0.078) * MathUtils.smoothstep(y, 0.338, 0.362);
        const s = (curR - (curR - targetR) * 0.38 * mask) / curR;
        x = dx * s;
        y = HEAD_CY + dy * s;
        z = HEAD_CZ + dz * s;
      }
    }

    // 3. Soften LongHair's stiff outward A-frame flare behind the neck into a natural flowing cascade.
    if (isLong && y < 0.27) {
      const drop = MathUtils.smoothstep(0.27 - y, 0, 0.22);
      const midFlare = Math.sin(Math.min(1, (0.27 - y) / 0.34) * Math.PI);
      x *= 1 - 0.14 * drop - 0.04 * midFlare;
      x += Math.sign(x || 1) * Math.sin(y * 18.5 + z * 9.0) * 0.0024 * drop;
      z -= 0.0025 * drop;
    }

    pos.setXYZ(i, x, y, z);

    // 4. Compute smooth surface-projected anatomical hair-flow tangent for Kajiya-Kay anisotropic sheen bands.
    if (norm) _n.set(norm.getX(i), norm.getY(i), norm.getZ(i)).normalize();
    else _n.set(x, y - HEAD_CY, z - HEAD_CZ).normalize();

    if (y > 0.358) {
      const wx = isLong ? 0 : -0.022;
      const wz = isLong ? 0.01 : -0.032;
      _flow.set(x - wx, -0.34, z - wz);
      if (!isLong && z > 0.02) _flow.x += 0.038;
    } else {
      _flow.set(Math.sign(x || 1) * 0.06, -1.0, z > 0.03 ? -0.14 : -0.04);
    }
    _flow.addScaledVector(_n, -_flow.dot(_n));
    if (_flow.lengthSq() < 1e-6) _flow.set(0, -1, 0);
    _flow.normalize();
    tangents[i * 3] = _flow.x;
    tangents[i * 3 + 1] = _flow.y;
    tangents[i * 3 + 2] = _flow.z;

    // 5. Lift crushed-black vertex colors on LongHair lower strands & blend weak temple veil alpha cleanly.
    if (col) {
      let cr = col.getX(i);
      let cg = col.getY(i);
      let cb = col.getZ(i);
      let ca = col.itemSize === 4 ? col.getW(i) : 1;
      let changed = false;

      if (isLong && y < 0.26) {
        const lower = MathUtils.smoothstep(0.26 - y, 0, 0.16);
        const lift = 1 + 0.44 * lower;
        const floor = 0.032 * lower;
        cr = Math.min(1, cr * lift + floor);
        cg = Math.min(1, cg * lift + floor * 0.86);
        cb = Math.min(1, cb * lift + floor * 0.74);
        changed = true;
      }

      // Close thin ghostly semi-transparent temple patches into rich feathered hairline coverage.
      if (z > 0.026 && y > 0.312 && y < 0.365 && Math.abs(x) > 0.054 && ca > 0.12 && ca < 0.75) {
        ca = Math.min(1, ca * 1.28);
        cr *= 0.86;
        cg *= 0.82;
        cb *= 0.78;
        changed = true;
      }

      if (changed) {
        if (col.itemSize === 4) col.setXYZW(i, cr, cg, cb, ca);
        else col.setXYZ(i, cr, cg, cb);
        colDirty = true;
      }
    }
  }

  geom.setAttribute("hairTangent", new BufferAttribute(tangents, 3));
  pos.needsUpdate = true;
  if (col && colDirty) col.needsUpdate = true;
}

/** Upgrades a hair mesh with skull-fitted refinement, high-res procedural micro-fibers, and TSL Kajiya-Kay shading. */
export function enhanceHairMesh(mesh: Mesh, faceMesh: Mesh | undefined, isLong: boolean, asl: boolean) {
  const skullR = buildSkullSampler(faceMesh);
  prepareHairGeometry(mesh, skullR, isLong);

  const curMat = mesh.material;
  if (Array.isArray(curMat)) return;

  // 1. Core pass: depth-writing solid interior + fiber-sharpened cutout + real soft hair shadows.
  let baseMat: MeshPhysicalNodeMaterial;
  if (curMat.userData.hairNodeMat === true && curMat instanceof MeshPhysicalNodeMaterial) {
    baseMat = curMat;
    updateHairUniforms(baseMat.userData.hairUniforms as HairUniforms, isLong, asl, false);
  } else {
    const origMap = curMat instanceof MeshStandardMaterial ? curMat.map : null;
    const created = createHairNodeMaterial({
      baseMap: origMap,
      isLong,
      asl,
      fringe: false,
      alphaCutoff: 0.64,
    });
    baseMat = created.material;
    mesh.material = baseMat;
    curMat.dispose();
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  // 2. Soft feathered wisp overlay pass: renders fine translucent hairline & tip fibers cleanly depth-tested against core.
  let capFringe = mesh.children.find(
    (child): child is Mesh => child instanceof Mesh && child.userData.hairRole === "capFringe",
  );
  if (!capFringe) {
    const created = createHairNodeMaterial({
      baseMap: baseMat.map,
      isLong,
      asl,
      fringe: true,
      alphaCutoff: 0,
    });
    capFringe = new Mesh(mesh.geometry, created.material);
    capFringe.userData.hairRole = "capFringe";
    capFringe.castShadow = false;
    capFringe.receiveShadow = true;
    capFringe.renderOrder = 2;
    mesh.add(capFringe);
  } else if (capFringe.geometry !== mesh.geometry) {
    capFringe.geometry = mesh.geometry;
    const oldMat = capFringe.material;
    const created = createHairNodeMaterial({
      baseMap: baseMat.map,
      isLong,
      asl,
      fringe: true,
      alphaCutoff: 0,
    });
    capFringe.material = created.material;
    if (!Array.isArray(oldMat)) oldMat.dispose();
  } else if (!Array.isArray(capFringe.material) && capFringe.material.userData.hairUniforms) {
    updateHairUniforms(capFringe.material.userData.hairUniforms as HairUniforms, isLong, asl, true);
  }
}
