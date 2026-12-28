import { MathUtils, Mesh, type BufferGeometry, type Object3D } from "three";

export function createFigure(scene: Object3D) {
  const male = scene.getObjectByName("Face")!;
  const female = scene.getObjectByName("FemaleFace")!;
  const shortHair = scene.getObjectByName("Hair")!;
  const longHair = scene.getObjectByName("LongHair")!;
  const shirt = scene.getObjectByName("Jersey");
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
      fitShirt();
    },
    scene,
    setFace(face: string) {
      longHair.visible = female.visible = face === "female";
      shortHair.visible = male.visible = !female.visible;
      fitShirt();
    },
  };
}
