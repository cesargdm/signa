import { MathUtils, type PerspectiveCamera, Vector3 } from "three";
import type { SolvedPose } from "../core/biomechanics";
import { JOINT_NAMES } from "../core/rig";

// One width for the phrase avoids zooming in and out as the hands move.
export function phraseAspect(camera: PerspectiveCamera, steps: readonly { state: SolvedPose }[], wrist: Vector3) {
  camera.updateMatrixWorld();
  const point = new Vector3();
  const up = new Vector3(0, 1, 0);
  let slope = 0;
  for (const { state } of steps) {
    for (const side of [1, -1]) {
      const arm = side === 1 ? state.hand : state.other;
      for (const key of JOINT_NAMES) {
        point.subVectors(arm.joints[key].position, wrist).applyQuaternion(arm.rotation).add(arm.position);
        point.x *= side;
        if (state.view) point.applyAxisAngle(up, state.view * MathUtils.DEG2RAD);
        point.applyMatrix4(camera.matrixWorldInverse);
        slope = Math.max(slope, (Math.abs(point.x) + 0.025) / -point.z);
      }
    }
  }
  return slope / Math.tan((camera.fov * MathUtils.DEG2RAD) / 2);
}
