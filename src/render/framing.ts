import { Matrix4, MathUtils, type PerspectiveCamera, Vector3 } from "three";
import type { MotionStep } from "../core/motion";
import { JOINT_NAMES } from "../core/rig";

// One width for the phrase avoids zooming in and out as the hands move.
export function phraseAspect(camera: PerspectiveCamera, steps: readonly MotionStep[], wrist: Vector3) {
  camera.updateMatrixWorld();
  const point = new Vector3();
  const toCamera = new Matrix4();
  let slope = 0;
  for (const { state, torsoTurn } of steps) {
    const yaw = (state.view + torsoTurn) * MathUtils.DEG2RAD;
    toCamera.makeRotationY(yaw).premultiply(camera.matrixWorldInverse);
    for (const side of [1, -1]) {
      const arm = side === 1 ? state.hand : state.other;
      for (const key of JOINT_NAMES) {
        point.subVectors(arm.joints[key].position, wrist).applyQuaternion(arm.rotation).add(arm.position);
        point.x *= side;
        point.applyMatrix4(toCamera);
        slope = Math.max(slope, (Math.abs(point.x) + 0.025) / -point.z);
      }
    }
  }
  return slope / Math.tan((camera.fov * MathUtils.DEG2RAD) / 2);
}
