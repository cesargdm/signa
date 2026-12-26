import { BufferAttribute, BufferGeometry, Mesh, QuadraticBezierCurve3, Vector3, type Material, type Quaternion } from "three";

const RINGS = 32;
const SIDES = 32;

/**
 * A tube from inside the hand mesh's wrist stub to the elbow. Bending it along a curve,
 * instead of hinging a cylinder, keeps the wrist seamless at any angle.
 */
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
    update(wrist: Vector3, along: Vector3, elbow: Vector3, orientation: Quaternion) {
      const start = wrist.clone().addScaledVector(along, 0.006);
      const curve = new QuadraticBezierCurve3(
        start,
        start.clone().addScaledVector(along, 0.06),
        elbow,
      );
      const wide = new Vector3(0, 0, -1).applyQuaternion(orientation);
      let tangent = along.clone();
      const deep = tangent.clone().cross(wide).normalize();

      for (let r = 0; r < RINGS; r++) {
        // Denser rings near the wrist, where the bend is.
        const t = (r / (RINGS - 1)) ** 2;
        const centre = curve.getPoint(t);
        const next = curve.getTangent(t);
        // Parallel transport keeps the cross section from twisting.
        const axis = tangent.clone().cross(next);
        const angle = tangent.angleTo(next);
        if (axis.lengthSq() > 1e-10) {
          axis.normalize();
          wide.applyAxisAngle(axis, angle);
          deep.applyAxisAngle(axis, angle);
        }
        tangent = next;
        const grow = Math.min(1, t * 2.5);
        const a = 0.0258 + 0.012 * grow;
        const b = 0.0172 + 0.016 * grow;
        for (let s = 0; s < SIDES; s++) {
          const phi = (s / SIDES) * Math.PI * 2;
          const p = centre.clone().addScaledVector(wide, Math.cos(phi) * a).addScaledVector(deep, Math.sin(phi) * b);
          positions.setXYZ(r * SIDES + s, p.x, p.y, p.z);
        }
      }
      positions.setXYZ(RINGS * SIDES, start.x, start.y, start.z);
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
    },
  };
}
