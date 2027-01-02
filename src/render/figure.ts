import {
  Color,
  Euler,
  MathUtils,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from "three";
import { SHOULDER } from "../core/body";
import { createShirtCloth, type ClothInput } from "./cloth";
import { FEMALE_ARM_SCALE } from "./forearm";
import { enhanceHairMesh } from "./hair";
import { prepareNeck } from "./neck";
import {
  type Anchor,
  asMaterial,
  createAnchor,
  createClothMaterial,
  createSkin,
  type Occluders,
  type SkinOptions,
} from "./shading";

export const SLEEVE_REST = { x: 0.568, y: -0.823 };

export type SkinProfile = {
  /** Linear brightness gain applied identically to forearm & hand so the wrist seam stays invisible. */
  gain: number;
  neckScale: [number, number, number];
};

const SKIN_PROFILES: Record<string, SkinProfile> = {
  "male:lsm": { gain: 1.0, neckScale: [1.0, 1.0, 1.0] },
  "female:lsm": { gain: 1.04, neckScale: [1.05, 1.04, 1.03] },
  "male:asl": { gain: 1.025, neckScale: [1.03, 1.02, 1.01] },
  "female:asl": { gain: 1.08, neckScale: [1.11, 1.09, 1.06] },
};

export function portraitSkin(face: string, language: string): SkinProfile {
  return SKIN_PROFILES[`${face === "female" ? "female" : "male"}:${language === "asl" ? "asl" : "lsm"}`]!;
}

const NECK_PIVOT = new Vector3(0, 0.195, -0.008);
const _pivotRel = new Vector3();
const _pivotRot = new Vector3();
const _euler = new Euler(0, 0, 0, "YXZ");
const _rest = new Matrix4();

function eyelids(mesh: Mesh) {
  const lashUV = mesh.name.startsWith("lash") && mesh.geometry.getAttribute("uv");
  const female = mesh.name === "lash1" || mesh.name === "FemaleFace";
  const upper = female ? 0.30965 : 0.309;
  const tips: { i: number; y: number; z: number; dy: number; rise: number; depth: number }[] = [];
  const lower: typeof tips = [];
  const position = mesh.geometry.getAttribute("position");
  const color = mesh.geometry.getAttribute("color");
  const crease: { i: number; r: number; g: number; b: number; light: number }[] = [];
  const lids: { i: number; y: number; z: number; dy: number; dz: number }[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i));
    const y = position.getY(i);
    const z = position.getZ(i);
    if (z < 0.07 || x < 0.011 || x > 0.049 || y < 0.293 || y > 0.32) continue;
    const corner = (x - 0.029) / 0.016;
    // Both rigs share eye centers at ±29 mm. The upper lid travels farther over the cornea.
    const seam = 0.3026 + 0.0026 * corner * corner;
    const cornea = 0.088 - 0.01 * corner * corner;
    if (lashUV) {
      // The two eyes occupy staggered rows in the lash atlas. Their corners overlap in Y.
      const top = lashUV.getY(i) < (position.getX(i) < 0 ? 0.4 : 0.65);
      const weight = 1 - MathUtils.smoothstep(Math.abs(corner), 0.4, 0.94);
      if (top) {
        const root = upper - 0.006 * corner * corner;
        tips.push({
          i,
          y,
          z,
          dy: (seam - root) * weight,
          rise: (y - root) * weight,
          depth: (z - cornea - 0.0004) * weight,
        });
      } else {
        // The lower lashes fold under the upper row as the margins meet.
        const root = 0.3017 + 0.003 * corner * corner;
        lower.push({ i, y, z, dy: 0.0006 * weight, rise: (y - root) * weight, depth: (z - cornea + 0.0009) * weight });
      }
      continue;
    }
    const weight =
      (1 - MathUtils.smoothstep(Math.abs(corner), 0.8, 1.22)) *
      (1 - MathUtils.smoothstep(Math.abs(y - 0.306), 0.0056, 0.012));
    if (!weight) continue;
    // The fold above the upper rim travels with it instead of collapsing into the seam.
    const rim = Math.min(y, 0.30925);
    // Cover submillimeter gaps between the differently tessellated lid margins.
    const overlap = y < seam ? (female ? 0.00055 : 0.00015) : 0;
    const fold = MathUtils.smoothstep(y + 0.004 * corner * corner, upper + 0.001, upper + 0.006);
    // Fade the baked crease shadow as the fold opens across the closed lid.
    const unfold = 4 * fold * (1 - fold);
    if (color && unfold && z > 0.08) {
      const r = color.getX(i);
      const light = (unfold * weight * Math.max(0, 0.68 - r)) / Math.max(0.1, r);
      if (light) crease.push({ i, r, g: color.getY(i), b: color.getZ(i), light });
    }
    lids.push({ i, y, z, dy: (seam + overlap - rim + 0.0007 * unfold) * weight, dz: Math.max(0, cornea - z) * weight });
  }
  function rotate(row: typeof tips, amount: number, angle: number) {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle) - 1;
    for (const { i, y, z, dy, rise, depth } of row) {
      position.setY(i, y + dy * amount + rise * cos - depth * sin);
      position.setZ(i, z + rise * sin + depth * cos);
    }
  }
  return (amount: number) => {
    for (const { i, y, z, dy, dz } of lids) position.setY(i, y + dy * amount).setZ(i, z + dz * amount);
    if (tips.length) {
      rotate(tips, amount, (amount * Math.PI) / 2);
      rotate(lower, amount, amount * 50 * MathUtils.DEG2RAD);
    }
    if (crease.length) {
      for (const { i, r, g, b, light } of crease) {
        const gain = 1 + amount * light;
        color.setXYZ(i, r * gain, g * gain, b * gain);
      }
      color.needsUpdate = true;
    }
    position.needsUpdate = true;
  };
}

export function createFigure(scene: Object3D, portraitAnisotropy = 1, occluders?: Occluders) {
  const male = scene.getObjectByName("Face")!;
  const female = scene.getObjectByName("FemaleFace")!;
  const maleNeck = scene.getObjectByName("Neck0");
  const femaleNeck = scene.getObjectByName("Neck1");
  const shortHair = scene.getObjectByName("Hair")!;
  const longHair = scene.getObjectByName("LongHair")!;
  const maleEyes = scene.getObjectByName("Eyes0");
  const femaleEyes = scene.getObjectByName("Eyes1");
  const maleBrow = scene.getObjectByName("brow0");
  const femaleBrow = scene.getObjectByName("brow1");
  const shirt = scene.getObjectByName("Jersey");
  const shirtCloth = createShirtCloth();
  const neckAnchor: Anchor = createAnchor();
  const hairAnchor: Anchor = createAnchor();
  let lids: ReturnType<typeof eyelids>[] | undefined;
  let lastBlink = 0;

  function tuneMaterials() {
    for (const eye of [maleEyes, femaleEyes]) {
      if (!(eye instanceof Mesh)) continue;
      const mat = eye.material;
      if (mat instanceof MeshStandardMaterial) mat.roughness = 0.12;
      if (mat instanceof MeshPhysicalMaterial) {
        mat.specularIntensity = 0.6;
        mat.clearcoat = 1.0;
        mat.clearcoatRoughness = 0.04;
      }
    }
    if (shortHair instanceof Mesh) enhanceHairMesh(shortHair, false, asl);
    if (longHair instanceof Mesh) enhanceHairMesh(longHair, true, asl, hairAnchor);
    // The portraits already carry photographed shading, so they take softer light than the limbs.
    const face: SkinOptions = {
      scatter: [0.35, 0.2, 0.15],
      roughness: 0.55,
      saturation: 0.92,
      shade: 0.65,
      shadeFrom: [0.2, 0.27],
      occluders,
    };
    for (const part of [male, female]) {
      if (part instanceof Mesh && part.material instanceof MeshStandardMaterial) {
        part.material = asMaterial(createSkin(part.material, face));
      }
    }
    for (const part of [maleNeck, femaleNeck]) {
      if (part instanceof Mesh && part.material instanceof MeshStandardMaterial) {
        part.geometry = prepareNeck(part.geometry);
        part.material = asMaterial(createSkin(part.material, { ...face, position: neckAnchor.hold(0.165, 0.215) }));
      }
    }
    if (shirt instanceof Mesh && shirt.material instanceof MeshStandardMaterial && occluders) {
      shirt.material = asMaterial(createClothMaterial(shirt.material, occluders, new Color(0x3a4250)));
    }
  }

  function applyHeadTransform(part: Object3D, pitchRad: number, yawRad: number, rollRad: number, baseY: number) {
    _euler.set(pitchRad, yawRad, rollRad, "YXZ");
    part.rotation.copy(_euler);
    if (pitchRad === 0 && rollRad === 0 && yawRad === 0) {
      part.position.set(0, baseY, 0);
      return;
    }
    // Pivot head rotation around the cervical base so nodding/tilting never swings the neck loose.
    _pivotRel.set(NECK_PIVOT.x, NECK_PIVOT.y - baseY, NECK_PIVOT.z);
    _pivotRot.copy(_pivotRel).applyEuler(_euler);
    part.position.set(NECK_PIVOT.x - _pivotRot.x, NECK_PIVOT.y - _pivotRot.y, NECK_PIVOT.z - _pivotRot.z);
  }

  function anchorTo(part: Object3D, baseY: number, anchor: Anchor) {
    part.updateMatrix();
    _rest.makeScale(part.scale.x, part.scale.y, part.scale.z).setPosition(0, baseY, 0);
    anchor.inverse.copy(part.matrix).invert().multiply(_rest);
  }

  let asl = false;
  function animateFace(
    amount: number,
    torsoTurn: number,
    headTurn: number,
    headPitch = 0,
    headRoll = 0,
    browLift = 0,
    gazeX = 0,
    gazeY = 0,
  ) {
    const head = female.visible ? female : male;
    const hair = female.visible ? longHair : shortHair;
    const baseY = female.visible && asl ? 0.305 * (1 - 1.038) : 0;
    const pitchRad = headPitch * MathUtils.DEG2RAD;
    const yawRad = headTurn * MathUtils.DEG2RAD;
    const rollRad = headRoll * MathUtils.DEG2RAD;
    applyHeadTransform(head, pitchRad, yawRad, rollRad, baseY);
    applyHeadTransform(hair, pitchRad, yawRad, rollRad, baseY);
    anchorTo(head, baseY, neckAnchor);
    anchorTo(hair, baseY, hairAnchor);

    const brow = female.visible ? femaleBrow : maleBrow;
    if (brow) {
      // Slide along the slope of the forehead so the brows stay on the skin.
      brow.position.set(0, browLift * 0.0022, -browLift * 0.0004);
    }

    const eyes = female.visible ? femaleEyes : maleEyes;
    // Both eyes share a mesh. Approximate the iris arc over ±3° without rotating one eye into its socket.
    if (eyes) {
      const lookX = -0.014 * (torsoTurn + headTurn) * MathUtils.DEG2RAD + gazeX * 0.0012;
      eyes.position.x = MathUtils.clamp(lookX, -0.0022, 0.0022);
      eyes.position.y = MathUtils.clamp(gazeY * 0.001, -0.0012, 0.0012);
    }
    if (amount === lastBlink) return;
    lastBlink = amount;
    if (!lids) {
      lids = [head, ...head.children.filter((child) => child.name.startsWith("lash"))]
        .filter((part): part is Mesh => part instanceof Mesh)
        .map(eyelids);
    }
    for (const apply of lids) apply(amount);
  }

  function selectPortrait() {
    if (femaleEyes instanceof Mesh) femaleEyes.material.color.setHex(asl ? 0xf0faff : 0xfff6eb);
    const maleSkin = portraitSkin("male", asl ? "asl" : "lsm");
    const femaleSkin = portraitSkin("female", asl ? "asl" : "lsm");
    if (maleNeck instanceof Mesh) maleNeck.material.color?.setRGB(...maleSkin.neckScale);
    if (femaleNeck instanceof Mesh) femaleNeck.material.color?.setRGB(...femaleSkin.neckScale);
    // Keep the eyes at their calibrated height and move the hair with the skull.
    for (const part of [female, longHair]) {
      part.scale.set(asl ? (part === longHair ? -0.946 : 0.946) : 1, asl ? 1.038 : 1, 1);
      part.position.set(0, 0.305 * (1 - part.scale.y), 0);
    }
    for (const head of [male, female]) {
      if (!(head instanceof Mesh) || !head.material.map) continue;
      // The two portraits share one atlas per head in both detail levels.
      head.material.map.anisotropy = portraitAnisotropy;
      head.material.map.repeat.x = 0.5;
      head.material.map.offset.x = asl ? 0.5 : 0;
    }
    tuneMaterials();
  }
  let original: BufferGeometry | undefined;
  let fitted: BufferGeometry | undefined;
  function fitShirt() {
    if (!(shirt instanceof Mesh)) return;
    if (!original) original = shirt.geometry;
    shirtCloth.reset();
    if (!female.visible) {
      shirt.geometry = original;
      return;
    }
    if (!fitted && original) {
      fitted = original.clone();
      const vertices = fitted.getAttribute("position");
      for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i);
        const y = vertices.getY(i);
        const z = vertices.getZ(i);
        const ax = Math.abs(x);
        // Taper across the sleeve's bind axis so the cuff stays centered through elbow flexion.
        const sleeve = (1 - FEMALE_ARM_SCALE) * MathUtils.smoothstep(ax, 0.151, 0.226);
        const offset = (ax + SHOULDER.x) * -SLEEVE_REST.y + (y - SHOULDER.y) * SLEEVE_REST.x;
        const torso = (1 - MathUtils.smoothstep(ax, 0.14, 0.19)) * (1 - MathUtils.smoothstep(y, 0.04, 0.125));
        const waist = Math.exp(-(((y + 0.15) / 0.13) ** 2));
        const chest = Math.exp(-(((y + 0.012) / 0.078) ** 2 + ((ax - 0.073) / 0.081) ** 2));
        // Narrow boxy male shoulders smoothly across a wide falloff to keep low-poly normals crease-free.
        const shoulderBand =
          MathUtils.smoothstep(ax, 0.06, 0.175) *
          (1 - MathUtils.smoothstep(ax, 0.195, 0.27)) *
          MathUtils.smoothstep(y, -0.02, 0.12);
        const trapDrop =
          MathUtils.smoothstep(ax, 0.06, 0.18) *
          (1 - MathUtils.smoothstep(ax, 0.2, 0.28)) *
          MathUtils.smoothstep(y, 0.06, 0.16);
        vertices.setXYZ(
          i,
          x * (1 - torso * waist * 0.12 - shoulderBand * 0.042) + Math.sign(x) * SLEEVE_REST.y * offset * sleeve,
          y - SLEEVE_REST.x * offset * sleeve - trapDrop * 0.0028,
          z - (z - SHOULDER.z) * sleeve + torso * (0.016 * chest * MathUtils.smoothstep(z, 0, 0.07) - z * waist * 0.09),
        );
      }
      // Quantized normals cannot accumulate the small triangle areas.
      fitted.deleteAttribute("normal");
      fitted.computeVertexNormals();
    }
    if (fitted) shirt.geometry = fitted;
  }
  tuneMaterials();
  return {
    animateFace,
    updateCloth(input: ClothInput) {
      if (shirt instanceof Mesh) shirtCloth.update(shirt, input);
    },
    retireShirt(retired: Set<BufferGeometry>) {
      lids = undefined;
      lastBlink = 0;
      shirtCloth.reset();
      if (original) retired.add(original);
      if (fitted) retired.add(fitted);
      original = undefined;
      fitted = undefined;
      selectPortrait();
      fitShirt();
    },
    scene,
    setFace(face: string, language = "lsm") {
      animateFace(0, 0, 0, 0, 0, 0, 0, 0);
      lids = undefined;
      asl = language === "asl";
      selectPortrait();
      longHair.visible = female.visible = face === "female";
      shortHair.visible = male.visible = !female.visible;
      fitShirt();
    },
  };
}
