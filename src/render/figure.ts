import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { SHOULDER } from "../core/body";
import { sample, type Step } from "../core/timeline";
import figureUrl from "./signer.glb" with { type: "file" };

export async function createFigure(loader: GLTFLoader) {
  const { scene } = await loader.loadAsync(figureUrl);
  const sleeve = scene.getObjectByName("Sleeve")!;
  sleeve.removeFromParent();
  sleeve.position.copy(SHOULDER);
  const male = scene.getObjectByName("Face")!;
  const female = scene.getObjectByName("FemaleFace")!;
  return {
    scene,
    sleeve,
    setFace(face: string) {
      female.visible = face === "female";
      male.visible = !female.visible;
    },
  };
}

/** Straight interpolation can take a fingertip through the cheek between two signs. */
export function sampleFigure(steps: Step[], time: number) {
  const current = sample(steps, time);
  if (!current) return;
  let previous: Step | undefined;
  for (const step of steps) {
    if (time < step.travel + step.hold) {
      if (
        previous && previous.label !== step.label && time > 0 && time < step.travel &&
        Math.max(previous.state.focus.y, step.state.focus.y) > 0.19
      ) {
        current.state.hand.position.z += 0.062 * Math.sin(Math.PI * time / step.travel);
      }
      break;
    }
    time -= step.travel + step.hold;
    previous = step;
  }
  return current;
}
