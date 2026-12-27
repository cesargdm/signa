import type { Object3D } from "three";

export function createFigure(scene: Object3D) {
  const male = scene.getObjectByName("Face")!;
  const female = scene.getObjectByName("FemaleFace")!;
  const shortHair = scene.getObjectByName("Hair")!;
  const longHair = scene.getObjectByName("LongHair")!;
  return {
    scene,
    setFace(face: string) {
      longHair.visible = female.visible = face === "female";
      shortHair.visible = male.visible = !female.visible;
    },
  };
}
