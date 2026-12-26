import {
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { SHOULDER } from "../core/body";

/** Head and torso, plain and dark below the neck so the hands stand out. */
export function createFigure(skin: MeshStandardMaterial, shirt: MeshStandardMaterial) {
  const dark = new MeshStandardMaterial({ color: 0x2a1d18, roughness: 0.8 });
  const lip = new MeshStandardMaterial({ color: 0x9c5650, roughness: 0.6 });
  const figure = new Group();
  const add = (mesh: Mesh, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    figure.add(mesh);
    return mesh;
  };

  const profile = [[0, -0.5], [0.14, -0.5], [0.135, -0.3], [0.16, -0.05], [0.19, 0.07], [0.185, 0.125], [0.12, 0.165], [0.05, 0.18]];
  add(new Mesh(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 48), shirt), 0, 0, -0.01, 1, 1, 0.55);
  add(new Mesh(new CapsuleGeometry(0.043, 0.07), skin), 0, 0.19, -0.005);
  const ball = new SphereGeometry(1, 48, 32);
  add(new Mesh(ball, skin), 0, 0.29, 0, 0.082, 0.108, 0.095);
  add(new Mesh(new SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.5), dark), 0, 0.318, -0.012, 0.09, 0.09, 0.103).rotation.x = -0.35;
  add(new Mesh(ball, skin), 0, 0.279, 0.092, 0.011, 0.022, 0.014);
  for (const side of [-1, 1]) {
    add(new Mesh(ball, skin), side * 0.082, 0.288, -0.005, 0.012, 0.022, 0.012);
    add(new Mesh(ball, dark), side * 0.029, 0.303, 0.089, 0.008, 0.006, 0.004);
    add(new Mesh(new CapsuleGeometry(0.0028, 0.024), dark), side * 0.031, 0.322, 0.09).rotation.z = Math.PI / 2;
  }
  add(new Mesh(new TorusGeometry(0.02, 0.0035, 8, 24, Math.PI), lip), 0, 0.256, 0.089, 1, 0.35, 1).rotation.z = Math.PI;
  return figure;
}

/** Sleeve from a shoulder to a posed elbow, in right-side coordinates. */
export function createUpperArm(skin: MeshStandardMaterial, shirt: MeshStandardMaterial) {
  const sleeve = new Mesh(new CylinderGeometry(0.0405, 0.043, 1, 32), shirt);
  const shoulder = new Mesh(new SphereGeometry(0.043, 24, 16), shirt);
  const joint = new Mesh(new SphereGeometry(0.038, 24, 16), skin);
  shoulder.position.copy(SHOULDER);
  const group = new Group();
  group.add(sleeve, shoulder, joint);
  const up = new Vector3(0, 1, 0);

  return {
    group,
    clothes: [sleeve, shoulder],
    update(elbow: Vector3) {
      const bone = elbow.clone().sub(SHOULDER);
      const length = bone.length();
      sleeve.scale.set(1, length, 1);
      sleeve.position.copy(SHOULDER).addScaledVector(bone, 0.5);
      sleeve.quaternion.setFromUnitVectors(up, bone.normalize());
      joint.position.copy(elbow);
    },
  };
}
