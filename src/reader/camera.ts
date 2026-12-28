import { bodyFrameFromPose, handInBodySpace, smoothBodyFrame, type BodyLandmarks, type PosePoint } from "../core/cues";
import type { Point3 } from "./features";

export function createCameraTracker() {
  let body: BodyLandmarks | undefined;
  let lastPose = -Infinity;

  return (time: number, aspect: number, pose: PosePoint[] | undefined, landmarks: Point3[][]) => {
    // A hand crossing the face can hide a pose landmark for a few frames.
    if (time < lastPose || time - lastPose > 250) body = undefined;
    const next = pose && bodyFrameFromPose(pose, aspect);
    if (next) {
      body = smoothBodyFrame(body, next);
      lastPose = time;
    }

    const frame = body;
    const hands = landmarks.flatMap((raw, index) => {
      const points = raw.map(({ x, y, z }) => ({ x, y: y * aspect, z }));
      // A seated signer's lap can stay in view below the lowest dictionary hand positions.
      if (frame && points.every((p) => handInBodySpace(p, frame).by < -1)) return [];
      return [{ index, raw, points }];
    });
    return { body, hands };
  };
}
