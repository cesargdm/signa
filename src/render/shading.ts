import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshPhysicalNodeMaterial,
  type Material,
  type MeshStandardMaterial,
  PhysicalLightingModel,
  RepeatWrapping,
  RGBAFormat,
  Vector3,
  Vector4,
} from "three/webgpu";
import {
  clamp,
  diffuseContribution,
  dot,
  float,
  length,
  materialColor,
  max,
  mix,
  normalView,
  normalViewGeometry,
  normalWorld,
  positionGeometry,
  positionWorld,
  pow,
  smoothstep,
  texture,
  uniformArray,
  uniform,
  uv,
  varying,
  vec3,
  vec4,
} from "three/tsl";

// TSL graphs are assembled dynamically here; the published node types do not follow them through.
type N = any;

/** Capsules that stand in for the arms when shading the body behind them: [from, radius], [to, weight]. */
const OCCLUDERS = 6;

export function createOccluders() {
  const ends = Array.from({ length: OCCLUDERS * 2 }, () => new Vector4(0, -10, 0, 0));
  const data: N = uniformArray(ends, "vec4");
  let node: N = float(1);
  for (let i = 0; i < OCCLUDERS; i++) {
    const a: N = data.element(i * 2);
    const b: N = data.element(i * 2 + 1);
    const axis = b.xyz.sub(a.xyz);
    const t = clamp(dot((positionWorld as N).sub(a.xyz), axis).div(max(dot(axis, axis), 1e-6)), 0, 1);
    const toAxis = a.xyz.add(axis.mul(t)).sub(positionWorld);
    const dist = max(length(toAxis), 1e-4);
    const facing = clamp(dot(normalWorld, toAxis.div(dist)).mul(0.75).add(0.25), 0, 1);
    const cover = clamp(a.w.mul(a.w).div(dist.mul(dist)), 0, 1);
    node = node.mul(float(1).sub(cover.mul(facing).mul(b.w)));
  }
  return {
    node,
    set(i: number, from: Vector3, to: Vector3, radius: number, weight: number) {
      ends[i * 2]!.set(from.x, from.y, from.z, radius);
      ends[i * 2 + 1]!.set(to.x, to.y, to.z, weight);
    },
  };
}
export type Occluders = ReturnType<typeof createOccluders>;

/** Undoes the head's rotation toward the base of whatever hangs from it, keeping that end on the body. */
export function createAnchor() {
  const inverse = new Matrix4();
  const matrix: N = uniform(inverse);
  return {
    inverse,
    hold(from: number, to: number): N {
      const p: N = positionGeometry;
      const fixed = matrix.mul(vec4(p, 1)).xyz;
      return mix(fixed, p, smoothstep(from, to, p.y));
    },
  };
}
export type Anchor = ReturnType<typeof createAnchor>;

/**
 * Light entering skin travels under the surface, red furthest. Each channel therefore wraps a different
 * distance past the terminator, which gives the soft, warm edge between lit and shaded skin.
 */
class SkinLighting extends PhysicalLightingModel {
  constructor(
    private wrap: N,
    private occlusion: N | null,
    private shade: N,
  ) {
    super();
  }
  override direct(input: any, builder: any) {
    const { lightDirection, lightNode, reflectedLight } = input;
    const lambert: N = (normalView as N).dot(lightDirection).clamp();
    const facing: N = (normalViewGeometry as N).dot(lightDirection);
    const unshaded: N = lightNode?.baseColorNode ?? input.lightColor;
    const shadow: N = lightNode?.baseColorNode
      ? mix(float(1), clamp((input.lightColor as N).g.div(max(unshaded.g, 1e-4)), 0, 1), this.shade)
      : float(1);
    let lightColor: N = lightNode?.baseColorNode ? unshaded.mul(shadow) : input.lightColor;
    if (this.occlusion) lightColor = lightColor.mul(mix(float(1), this.occlusion, 0.6));
    // Past the terminator the shadow map only reports the body itself, so let scattered light through.
    const through = mix(float(1), shadow, smoothstep(0.0, 0.35, facing));
    const wrapped = clamp(vec3(facing).add(this.wrap).div(this.wrap.add(1)), 0, 1);
    const scattered = wrapped
      .mul(wrapped)
      .mul(vec3(3).sub(wrapped.mul(2)))
      .mul(0.5)
      .add(wrapped.mul(0.5));
    // Shadows on skin keep a warm fringe.
    const tint = pow(vec3(max(through, 1e-3)), vec3(0.75, 1.0, 1.1));
    const extra = max(scattered.mul(tint).sub(lambert.mul(shadow)), vec3(0));
    let light = extra
      .mul(unshaded)
      .mul(diffuseContribution)
      .mul(1 / Math.PI);
    if (this.occlusion) light = light.mul(this.occlusion);
    reflectedLight.directDiffuse.addAssign(light);
    super.direct({ ...input, lightColor }, builder);
  }
}

class SkinMaterial extends MeshPhysicalNodeMaterial {
  static get type() {
    return "SkinMaterial";
  }
  wrap: N = vec3(0.4, 0.16, 0.1);
  occlusion: N | null = null;
  signature = "";
  shade: N = float(1);
  override setupLightingModel() {
    return new SkinLighting(this.wrap, this.occlusion, this.shade);
  }
  override customProgramCacheKey() {
    return super.customProgramCacheKey() + this.signature;
  }
}

function adopt<T extends MeshPhysicalNodeMaterial>(target: T, source: MeshStandardMaterial) {
  target.name = source.name;
  target.color.copy(source.color);
  target.map = source.map;
  target.normalMap = source.normalMap;
  target.normalScale.copy(source.normalScale);
  target.aoMap = source.aoMap;
  target.vertexColors = source.vertexColors;
  target.side = source.side;
  target.roughness = source.roughness;
  target.metalness = 0;
  return target;
}

export type SkinOptions = {
  /** How far red, green and blue light spread under the surface. Thinner parts spread further. */
  scatter: [number, number, number];
  roughness: number;
  occluders?: Occluders;
  detail?: { map: DataTexture; scale: number; strength: number };
  saturation?: number;
  /** Share of cast shadow the surface receives. */
  shade?: number;
  /** Heights in the mesh between which cast shadows fade in. */
  shadeFrom?: [number, number];
  position?: N;
};

export type Shaded = MeshPhysicalNodeMaterial;
export const asMaterial = (shaded: Shaded) => shaded as unknown as Material;

export function createSkin(source: MeshStandardMaterial, options: SkinOptions): Shaded {
  const skin = adopt(new SkinMaterial(), source);
  skin.roughness = options.roughness;
  skin.specularIntensity = 0.55;
  skin.ior = 1.4;
  skin.wrap = vec3(...options.scatter);
  const shade = options.shade ?? 1;
  skin.shade = options.shadeFrom
    ? (smoothstep(options.shadeFrom[0], options.shadeFrom[1], (varying(positionGeometry) as N).y) as N).mul(shade)
    : float(shade);
  skin.signature = `${options.scatter.join()}|${shade}|${options.shadeFrom}|${options.occluders ? 1 : 0}`;
  if (options.position) skin.positionNode = options.position;
  let color: N = (materialColor as N).rgb;
  if (options.saturation !== undefined) {
    const grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = max(mix(vec3(grey), color, options.saturation), vec3(0));
  }
  if (options.detail) {
    const { map, scale, strength } = options.detail;
    const mottle: N = texture(map, (uv() as N).mul(scale));
    // Blotches of blood flow shift the hue slightly; oilier patches are glossier.
    const blood = mottle.r.sub(0.5).mul(strength);
    color = color.mul(vec3(1).sub(vec3(0.1, 0.6, 0.55).mul(blood)));
    skin.roughnessNode = clamp((float(options.roughness) as N).add(mottle.g.sub(0.5).mul(0.22)), 0.2, 1);
  }
  skin.colorNode = vec4(color, 1);
  if (options.occluders) {
    skin.occlusion = options.occluders.node;
    skin.aoNode = options.occluders.node;
  }
  return skin;
}

/** Matte cloth that the arms shade where they pass in front of it. */
export function createClothMaterial(source: MeshStandardMaterial, occluders: Occluders, tint: Color): Shaded {
  const cloth = adopt(new MeshPhysicalNodeMaterial(), source);
  cloth.roughness = 0.92;
  cloth.specularIntensity = 0.4;
  cloth.sheen = 0.5;
  cloth.sheenRoughness = 0.6;
  cloth.sheenColor = tint;
  cloth.aoNode = occluders.node;
  cloth.colorNode = vec4((materialColor as N).rgb.mul(mix(float(1), occluders.node, 0.7)), 1);
  return cloth;
}

function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => hash((xi + i) % period, (yi + j) % period, seed);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * u;
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * u;
  return top + (bottom - top) * v;
}

/** Tileable low-frequency variation of skin tone (red) and gloss (green). */
export function createSkinVariation() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const fbm = (x: number, y: number, seed: number) => {
    let sum = 0;
    let amp = 0.5;
    for (let o = 0, p = 4; o < 4; o++, p *= 2, amp *= 0.5)
      sum += amp * valueNoise((x / size) * p, (y / size) * p, p, seed + o);
    return Math.min(1, Math.max(0, (sum / 0.9375 - 0.5) * 1.8 + 0.5));
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = fbm(x, y, 11) * 255;
      data[i + 1] = fbm(x, y, 71) * 255;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  const map = new DataTexture(data, size, size, RGBAFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
