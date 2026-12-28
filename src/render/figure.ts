import { MathUtils, Mesh, type BufferGeometry, type Object3D } from "three";

export function createFigure(scene: Object3D) {
  const male = scene.getObjectByName("Face")!;
  const female = scene.getObjectByName("FemaleFace")!;
  const shortHair = scene.getObjectByName("Hair")!;
  const longHair = scene.getObjectByName("LongHair")!;
  const eyes = scene.getObjectByName("Eyes1");
  const shirt = scene.getObjectByName("Jersey");
  let asl = false;
  function selectPortrait() {
    if (shortHair instanceof Mesh) shortHair.material.color.setHex(asl ? 0xffdfc4 : 0xc5bdb9);
    if (longHair instanceof Mesh) longHair.material.color.setHex(asl ? 0xf9c59a : 0xafa9a7);
    if (eyes instanceof Mesh) eyes.material.color.setHex(asl ? 0xf0faff : 0xfff6eb);
    // Keep the eyes at their calibrated height and move the hair with the skull.
    for (const part of [female, longHair]) {
      part.scale.set(asl ? (part === longHair ? -0.946 : 0.946) : 1, asl ? 1.038 : 1, 1);
      part.position.y = 0.305 * (1 - part.scale.y);
    }
    for (const head of [male, female]) {
      if (!(head instanceof Mesh) || !head.material.map) continue;
      // The two portraits share one atlas per head in both detail levels.
      head.material.map.repeat.x = 0.5;
      head.material.map.offset.x = asl ? 0.5 : 0;
    }
  }
  let original: BufferGeometry | undefined;
  let fitted: BufferGeometry | undefined;
  function fitShirt() {
    if (!(shirt instanceof Mesh)) return;
    if (shirt.geometry !== original && shirt.geometry !== fitted) {
      original = shirt.geometry;
      fitted = undefined;
    }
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
        // Keep the collar and sleeve weights fixed around the calibrated shoulders.
        const torso = (1 - MathUtils.smoothstep(Math.abs(x), 0.14, 0.19)) * (1 - MathUtils.smoothstep(y, 0.04, 0.125));
        const waist = Math.exp(-(((y + 0.15) / 0.13) ** 2));
        const chest = Math.exp(-(((y + 0.012) / 0.078) ** 2 + ((Math.abs(x) - 0.073) / 0.081) ** 2));
        vertices.setXYZ(
          i,
          x * (1 - torso * waist * 0.12),
          y,
          z + torso * (0.016 * chest * MathUtils.smoothstep(z, 0, 0.07) - z * waist * 0.09),
        );
      }
      // Quantized normals cannot accumulate the small triangle areas.
      fitted.deleteAttribute("normal");
      fitted.computeVertexNormals();
    }
    shirt.geometry = fitted;
  }
  return {
    retireShirt(retired: Set<BufferGeometry>) {
      if (original) retired.add(original);
      if (fitted) retired.add(fitted);
      selectPortrait();
      fitShirt();
    },
    scene,
    setFace(face: string, language = "lsm") {
      asl = language === "asl";
      selectPortrait();
      longHair.visible = female.visible = face === "female";
      shortHair.visible = male.visible = !female.visible;
      fitShirt();
    },
  };
}
