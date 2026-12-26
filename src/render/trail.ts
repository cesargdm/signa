import { Vector3 } from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

/** The red movement stroke that sign dictionaries draw, traced by a fingertip. */
export function createTrail() {
  const material = new LineMaterial({ color: 0xd6203c, linewidth: 4, depthTest: false, transparent: true });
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
    add(point: Vector3, width: number, height: number) {
      material.resolution.set(width, height);
      if (points.length && point.distanceTo(new Vector3().fromArray(points, points.length - 3)) < 0.002) return;
      points.push(point.x, point.y, point.z);
      if (points.length < 6) return;
      line.geometry.dispose();
      line.geometry = new LineGeometry().setPositions(points);
      line.visible = true;
    },
  };
}
