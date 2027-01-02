import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardMaterial,
  PhysicalLightingModel,
  RepeatWrapping,
  RGBAFormat,
  type Texture,
  Vector3,
} from "three/webgpu";
import {
  abs,
  acos,
  atan,
  attribute,
  clamp,
  diffuseContribution,
  dot,
  float,
  max,
  mix,
  normalView,
  normalViewGeometry,
  normalize,
  positionGeometry,
  positionViewDirection,
  pow,
  smoothstep,
  sqrt,
  step,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from "three/tsl";

import { type Anchor, asMaterial } from "./shading";

type N = any;

function mulberry32(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Width in metres covered by one repeat of the strand texture. */
const TILE = 0.06;
let strands: DataTexture | undefined;

/**
 * Tileable strands running down the texture, gathered into locks.
 * R: brightness, G: offset of the highlight, B: where each strand ends, A: height of the lock.
 */
function strandTexture() {
  if (strands) return strands;
  const W = 512;
  const H = 256;
  const rand = mulberry32(77351);
  const count = 160;
  const locks = 10;
  const lockTone = Array.from({ length: locks }, () => rand());
  const lockShift = Array.from({ length: locks }, () => rand());
  const lockEnd = Array.from({ length: locks }, () => rand());
  const fibers = Array.from({ length: count }, (_, i) => {
    const lock = Math.floor((i / count) * locks);
    return {
      tone: 0.5 * lockTone[lock]! + 0.5 * rand(),
      shift: 0.6 * lockShift[lock]! + 0.4 * rand(),
      end: 0.55 * lockEnd[lock]! + 0.45 * rand(),
      phase: rand() * Math.PI * 2,
      cycles: 1 + Math.floor(rand() * 2),
    };
  });
  const wave = Array.from({ length: locks }, () => ({ phase: rand() * Math.PI * 2, amp: 4 + rand() * 8 }));
  const bytes = new Uint8Array(W * H * 4);
  const sample = (x: number, key: "tone" | "shift" | "end") => {
    const f = (x / W) * count;
    const i = Math.floor(f);
    const t = f - i;
    const a = fibers[((i % count) + count) % count]![key];
    const b = fibers[(((i + 1) % count) + count) % count]![key];
    return a + (b - a) * t * t * (3 - 2 * t);
  };
  for (let y = 0; y < H; y++) {
    const v = (y / H) * Math.PI * 2;
    for (let x = 0; x < W; x++) {
      const l = (x / W) * locks;
      const li = Math.floor(l) % locks;
      const lt = l - Math.floor(l);
      const w0 = wave[li]!;
      const w1 = wave[(li + 1) % locks]!;
      const drift = (1 - lt) * Math.sin(v + w0.phase) * w0.amp + lt * Math.sin(v + w1.phase) * w1.amp;
      const sx = x + drift;
      const fiber = fibers[((Math.round((sx / W) * count) % count) + count) % count]!;
      const along = 0.5 + 0.5 * Math.sin(v * fiber.cycles + fiber.phase);
      const i = (y * W + x) * 4;
      bytes[i] = 255 * MathUtils.clamp(sample(sx, "tone") * (0.8 + 0.4 * along), 0, 1);
      bytes[i + 1] = 255 * sample(sx, "shift");
      bytes[i + 2] = 255 * sample(sx, "end");
      bytes[i + 3] = 255 * Math.sin(Math.PI * lt) ** 0.7;
    }
  }
  strands = new DataTexture(bytes, W, H, RGBAFormat);
  strands.wrapS = strands.wrapT = RepeatWrapping;
  strands.magFilter = LinearFilter;
  strands.minFilter = LinearMipmapLinearFilter;
  strands.generateMipmaps = true;
  strands.anisotropy = 4;
  strands.needsUpdate = true;
  return strands;
}

function hairPalette(isLong: boolean, asl: boolean) {
  if (asl) return isLong ? { base: 0xf2c49c, glint: 0xc98a55 } : { base: 0xf6d6b8, glint: 0xb07a50 };
  return isLong ? { base: 0xc4b6ae, glint: 0x8a5c44 } : { base: 0xcfc2ba, glint: 0x80583f };
}

type HairUniforms = { baseColor: { value: Color }; glint: { value: Color } };

/** Kajiya-Kay style shading: a white highlight off the cuticle and a broader tinted one from inside the fibre. */
class HairLighting extends PhysicalLightingModel {
  constructor(private hair: { tangent: N; shift: N; glint: N; mask: N }) {
    super();
  }
  override direct({ lightDirection, lightColor: shaded, lightNode, reflectedLight }: any) {
    const { tangent, shift, glint, mask } = this.hair;
    // Overlapping cards shadow each other in hard patches, so only part of that shadow is kept.
    const lightColor: N = lightNode?.baseColorNode ? mix(lightNode.baseColorNode, shaded, 0.35) : shaded;
    const n: N = normalView;
    const facing = dot(n, lightDirection);
    // Light diffuses through a mass of hair, so the falloff is broad.
    const diffuse = clamp(facing.mul(0.6).add(0.4), 0, 1);
    reflectedLight.directDiffuse.addAssign(
      diffuse
        .mul(diffuse)
        .mul(lightColor)
        .mul(diffuseContribution)
        .mul(1 / Math.PI),
    );

    const h = normalize((lightDirection as N).add(positionViewDirection));
    const lobe = (offset: N, exponent: number) => {
      const t = normalize(tangent.add(n.mul(offset)));
      const d = dot(t, h);
      return pow(sqrt(max(float(1).sub(d.mul(d)), 0)), float(exponent));
    };
    const visible = smoothstep(-0.1, 0.5, facing);
    const primary = lobe(shift.sub(0.08), 140).mul(0.016).mul(mask);
    const secondary = lobe(shift.add(0.12), 28).mul(0.09).mul(mask);
    reflectedLight.directSpecular.addAssign(
      vec3(1, 0.95, 0.9)
        .mul(primary)
        .add((glint as N).mul(secondary))
        .mul(lightColor)
        .mul(visible),
    );
  }
}

class HairMaterial extends MeshPhysicalNodeMaterial {
  static get type() {
    return "HairMaterial";
  }
  hair!: ConstructorParameters<typeof HairLighting>[0];
  override setupLightingModel() {
    return new HairLighting(this.hair);
  }
}

const CORE_CUTOFF = 0.8;

function createHairMaterial(baseMap: Texture | null, isLong: boolean, asl: boolean, fringe: boolean, anchor?: Anchor) {
  const palette = hairPalette(isLong, asl);
  const baseColor: N = uniform(new Color(palette.base));
  const glint: N = uniform(new Color(palette.glint));
  const mat = new HairMaterial();
  mat.side = DoubleSide;
  mat.roughness = 0.6;
  mat.metalness = 0;
  mat.specularIntensity = 0.25;

  const coords: N = uv();
  const base: N = baseMap ? texture(baseMap, coords) : null;
  const texRgb: N = base ? base.rgb : vec3(0.3);
  const tint: N = attribute("color", "vec4");
  const flow = strandCoords(isLong);
  const detail: N = texture(strandTexture(), flow);
  const fine: N = texture(strandTexture(), vec2(flow.x.mul(2).add(0.31), flow.y.mul(1.7)));

  const tone = mix(float(0.75), float(1.25), detail.r).mul(mix(float(0.88), float(1.06), detail.a));
  const grain = mix(float(0.9), float(1.1), fine.r);
  mat.colorNode = texRgb.mul(tint.rgb).mul(baseColor).mul(tone).mul(grain);
  // Hair cards are lit as one volume, whichever side faces the camera.
  mat.normalNode = normalViewGeometry;
  if (anchor) mat.positionNode = anchor.hold(0.02, 0.24);

  const raw: N = base ? base.a.mul(tint.a) : tint.a;
  // Thinning hair breaks into separate strands.
  const ends = detail.b.mul(0.7).add(fine.b.mul(0.3));
  const broken = clamp(raw.mul(1.6).sub(ends.mul(0.6)), 0, 1);
  const coverage = mix(raw, broken, 0.5);

  const tangent = normalize(varying((transformNormalToView as N)(attribute("hairTangent", "vec3"))));
  mat.hair = {
    tangent,
    shift: detail.g.sub(0.5).mul(0.22).add(fine.g.sub(0.5).mul(0.1)),
    glint,
    mask: mix(float(0.45), float(1.45), detail.r),
  };

  if (fringe) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.opacityNode = clamp(coverage.mul(1.2), 0, 1);
  } else {
    mat.alphaTest = CORE_CUTOFF;
    mat.opacityNode = coverage;
    mat.map = baseMap;
  }
  mat.userData.hairNodeMat = true;
  mat.userData.hairUniforms = { baseColor, glint } satisfies HairUniforms;
  return mat;
}

function updateHairUniforms(uniforms: HairUniforms, isLong: boolean, asl: boolean) {
  const palette = hairPalette(isLong, asl);
  uniforms.baseColor.value.setHex(palette.base);
  uniforms.glint.value.setHex(palette.glint);
}

const prepared = new WeakSet<BufferGeometry>();

const CENTER = new Vector3(0, 0.31, -0.008);
// Short hair grows out from a whorl at the back of the crown.
const WHORL = new Vector3(0, 0.97, -0.24).normalize();
const WHORL_X = new Vector3(1, 0, 0);
const WHORL_Y = new Vector3().crossVectors(WHORL, WHORL_X);
const AROUND = 8;

const v3 = (v: Vector3): N => vec3(v.x, v.y, v.z);

/** Strand coordinates from the position on the head, continuous across overlapping cards. */
function strandCoords(isLong: boolean): N {
  const p: N = positionGeometry;
  const rel: N = varying(p.sub(v3(CENTER)));
  if (isLong) {
    const ax = abs(rel.x);
    const drop = max(rel.y.negate(), 0);
    const along = atan(ax, max(rel.y, 0)).mul(0.1).add(drop);
    const across = rel.z
      .mul(0.9)
      .add(ax.mul(smoothstep(0, 0.15, drop)).mul(0.7))
      .add(step(0, rel.x).mul(0.37));
    return vec2(across.div(TILE), along.div(TILE * 3));
  }
  const d = normalize(rel);
  const turn = acos(clamp(dot(d, v3(WHORL)), -1, 1));
  const around = atan(dot(d, v3(WHORL_X)), dot(d, v3(WHORL_Y))).div(Math.PI * 2);
  // A slight twist keeps the fringe from falling in straight, parallel lines.
  return vec2(around.mul(AROUND).add(turn.mul(0.35)), turn.mul(0.1 / (TILE * 3)));
}

/** Gives every layer of hair the same outward normal and direction of growth. */
function prepareHairGeometry(geometry: BufferGeometry, isLong: boolean) {
  if (prepared.has(geometry)) return;
  prepared.add(geometry);
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  const col = geometry.getAttribute("color");
  if (!pos || !nor) return;
  const n = pos.count;
  const tangents = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const colors = new Float32Array(n * 4);
  const normal = new Vector3();
  const volume = new Vector3();
  const dir = new Vector3();
  const hang = new Vector3();
  const rel = new Vector3();

  for (let i = 0; i < n; i++) {
    rel.fromBufferAttribute(pos, i).sub(CENTER);
    const y = rel.y + CENTER.y;
    const hanging = isLong ? MathUtils.smoothstep(-rel.y + 0.01, 0, 0.1) : 0;
    volume.set(rel.x, rel.y * 0.9, rel.z * 0.8).normalize();
    hang.set(rel.x * 1.5, 0.015, -0.08).normalize();
    volume.lerp(hang, hanging).normalize();
    normal.fromBufferAttribute(nor, i).normalize();
    if (normal.dot(volume) < 0) normal.negate();
    normal
      .lerp(volume, 0.7)
      .normalize()
      .toArray(normals, i * 3);

    if (isLong) {
      // From the centre parting over the sides and down the back.
      const turn = Math.atan2(Math.abs(rel.x), Math.max(rel.y, 0));
      dir.set((rel.x < 0 ? -1 : 1) * (Math.cos(turn) + 0.15) * (1 - hanging), -Math.sin(turn) - hanging, -0.12);
    } else {
      rel.normalize();
      dir.copy(WHORL).negate();
    }
    dir.addScaledVector(normal, -dir.dot(normal));
    if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1).addScaledVector(normal, -normal.z);
    dir.normalize().toArray(tangents, i * 3);

    let r = col ? col.getX(i) : 1;
    let g = col ? col.getY(i) : 1;
    let b = col ? col.getZ(i) : 1;
    if (isLong) {
      // Lift the darkest lengths behind the shoulders.
      const lower = MathUtils.smoothstep(0.26 - y, 0, 0.16);
      const lift = 1 + 0.35 * lower;
      r = r * lift + 0.02 * lower;
      g = g * lift + 0.017 * lower;
      b = b * lift + 0.015 * lower;
    }
    colors[i * 4] = r;
    colors[i * 4 + 1] = g;
    colors[i * 4 + 2] = b;
    colors[i * 4 + 3] = col && col.itemSize === 4 ? col.getW(i) : 1;
  }
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("hairTangent", new BufferAttribute(tangents, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 4));
}

/** Shades hair in two passes: a solid core that writes depth and casts shadows, then its soft edges. */
export function enhanceHairMesh(mesh: Mesh, isLong: boolean, asl: boolean, anchor?: Anchor) {
  prepareHairGeometry(mesh.geometry, isLong);
  const current = mesh.material;
  if (Array.isArray(current)) return;
  let core: HairMaterial;
  if (current instanceof HairMaterial) {
    core = current;
    updateHairUniforms(core.userData.hairUniforms, isLong, asl);
  } else {
    core = createHairMaterial(current instanceof MeshStandardMaterial ? current.map : null, isLong, asl, false, anchor);
    mesh.material = asMaterial(core);
    current.dispose();
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  let fringe = mesh.children.find(
    (child): child is Mesh => child instanceof Mesh && child.userData.hairRole === "capFringe",
  );
  if (!fringe) {
    fringe = new Mesh(mesh.geometry, asMaterial(createHairMaterial(core.map, isLong, asl, true, anchor)));
    fringe.userData.hairRole = "capFringe";
    fringe.castShadow = false;
    fringe.receiveShadow = true;
    fringe.renderOrder = 2;
    mesh.add(fringe);
  } else if (fringe.geometry !== mesh.geometry) {
    fringe.geometry = mesh.geometry;
    (fringe.material as HairMaterial).dispose();
    fringe.material = asMaterial(createHairMaterial(core.map, isLong, asl, true, anchor));
  } else updateHairUniforms((fringe.material as HairMaterial).userData.hairUniforms, isLong, asl);
}
