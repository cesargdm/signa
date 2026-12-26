import { BufferAttribute, BufferGeometry, Mesh, QuadraticBezierCurve3, Vector3, type Material, type Quaternion } from "three";
import { SHOULDER } from "../core/body";

const FOREARM_RINGS = 32;
const RINGS = FOREARM_RINGS + 16;
const SIDES = 32;

/** A single skin surface from inside the wrist through the elbow to the sleeve. */
export function createForearm(material: Material) {
  const geometry = new BufferGeometry();
  const positions = new BufferAttribute(new Float32Array((RINGS * SIDES + 1) * 3), 3);
  geometry.setAttribute("position", positions);
  const index: number[] = [];
  for (let r = 0; r < RINGS - 1; r++) {
    for (let s = 0; s < SIDES; s++) {
      const a = r * SIDES + s;
      const b = r * SIDES + ((s + 1) % SIDES);
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
  // Closes the wrist end, inside the hand.
  for (let s = 0; s < SIDES; s++) index.push(RINGS * SIDES, (s + 1) % SIDES, s);
  geometry.setIndex(index);

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;

  return {
    mesh,
    /** `along` continues the hand. */
    update(wrist: Vector3, along: Vector3, elbow: Vector3, orientation: Quaternion, showUpperArm: boolean) {
      const start = wrist.clone().addScaledVector(along, 0.001);
      const curve = new QuadraticBezierCurve3(
        start,
        start.clone().addScaledVector(along, 0.06),
        elbow,
      );
      const upper = SHOULDER.clone().sub(elbow).normalize();
      const bend = new QuadraticBezierCurve3(
        curve.getPoint(0.9),
        elbow,
        elbow.clone().addScaledVector(upper, 0.04),
      );
      const wide = new Vector3(0, 0, -1).applyQuaternion(orientation);
      let tangent = along.clone();
      const deep = tangent.clone().cross(wide).normalize();

      const p = new Vector3();
      for (let r = 0; r < RINGS; r++) {
        const section = r - FOREARM_RINGS;
        const t = Math.min(1, (r / FOREARM_RINGS) ** 2);
        const bulge = Math.exp(-Math.pow((t - 0.8) / 0.23, 2));
        let a = 0.0265 + 0.006 * t + 0.007 * bulge;
        let b = 0.0183 + 0.014 * t + 0.006 * bulge;
        let centre: Vector3;
        let next: Vector3;
        if (section < 0) {
          centre = curve.getPoint(0.9 * t);
          next = curve.getTangent(0.9 * t);
        } else if (!showUpperArm) {
          // The signer’s view hides the sleeves, so round off the exposed elbows.
          const angle = (section / (RINGS - FOREARM_RINGS - 1)) * Math.PI / 2;
          next = curve.getTangent(0.9);
          centre = bend.v0.clone().lerp(elbow, Math.sin(angle));
          a = b = 0.036 * Math.cos(angle);
        } else if (section <= 8) {
          centre = bend.getPoint(section / 8);
          next = bend.getTangent(section / 8);
          a = b = 0.036;
        } else {
          const u = (section - 8) / 7;
          centre = bend.v2.clone().addScaledVector(upper, u * 0.09);
          next = upper;
          a = b = 0.036 + 0.008 * Math.sin(u * Math.PI * 0.65);
        }
        // Parallel transport keeps the cross section from twisting.
        const axis = tangent.clone().cross(next);
        const angle = tangent.angleTo(next);
        if (axis.lengthSq() > 1e-10) {
          axis.normalize();
          wide.applyAxisAngle(axis, angle);
          deep.applyAxisAngle(axis, angle);
        }
        tangent = next;
        for (let s = 0; s < SIDES; s++) {
          const phi = (s / SIDES) * Math.PI * 2;
          p.copy(centre).addScaledVector(wide, Math.cos(phi) * a).addScaledVector(deep, Math.sin(phi) * b);
          positions.setXYZ(r * SIDES + s, p.x, p.y, p.z);
        }
      }
      positions.setXYZ(RINGS * SIDES, start.x, start.y, start.z);
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
    },
  };
}
