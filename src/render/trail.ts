import { Line2NodeMaterial, Vector3 } from "three/webgpu";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { Line2 } from "three/addons/lines/webgpu/Line2.js";

/** The red movement stroke that sign dictionaries draw, traced by a fingertip. */
export function createTrail() {
  const material = new Line2NodeMaterial({ color: 0xd6203c, linewidth: 4, depthTest: false, transparent: true });
  const line = new Line2(new LineGeometry(), material);
  line.renderOrder = 1;
  line.visible = false;
  let points: number[] = [];

  return {
    line,
    clear() {
      points = [];
      line.visible = false;
    },
    add(point: Vector3) {
      if (points.length && point.distanceTo(new Vector3().fromArray(points, points.length - 3)) < 0.002) return;
      points.push(point.x, point.y, point.z);
      if (points.length < 6) return;
      line.geometry.dispose();
      line.geometry = new LineGeometry().setPositions(points);
      line.visible = true;
    },
  };
}
