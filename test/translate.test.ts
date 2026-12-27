import { expect, test } from "bun:test";
import { MeshBasicMaterial, Raycaster, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FOREARM_LENGTH, SHOULDER, solveElbow, UPPER_ARM } from "../src/core/body";
import { duration, signStates, timeline } from "../src/core/timeline";
import { FOREARM, poseHand, thumbTarget, type Skeleton } from "../src/core/rig";
import { translate } from "../src/core/translate";
import { createForearm } from "../src/render/forearm";
import { sampleFigure } from "../src/render/figure";
import { languages } from "../src/languages";

async function model(path: string) {
  const data = await Bun.file(path).arrayBuffer();
  return (await new GLTFLoader().parseAsync(data, "")).scene;
}

async function handAsset(path: string) {
  const mesh = (await model(path)).getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(`No hand mesh in ${path}`);
  return mesh.skeleton;
}

const hand = await handAsset("src/render/right.glb");
const bind = Object.fromEntries(
  hand.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
) as Skeleton;

test("the detailed hand retains the WebXR joint order, axes and inverse bind matrices", async () => {
  const original = await handAsset("node_modules/@webxr-input-profiles/assets/dist/profiles/generic-hand/right.glb");
  const joints = (rig: typeof hand) => rig.bones.map(({ name, matrix }) => [name, matrix.elements]);
  expect(hand.bones).toHaveLength(25);
  expect(joints(hand)).toEqual(joints(original));
  expect(hand.boneInverses).toEqual(original.boneInverses);
  const preview = await handAsset("src/render/right-lite.glb");
  expect(joints(preview)).toEqual(joints(hand));
  expect(preview.boneInverses).toEqual(hand.boneInverses);
});

const spelled = (text: string) =>
  translate(text, languages.lsm).map((t) => (t.kind === "sign" ? t.sign.gloss : t.kind === "pause" ? " " : "?"));

test("text keeps ñ, drops accents, prefers word signs", () => {
  expect(spelled("Ñandú, José 10 dos")).toEqual([..."ÑANDU JOSE 10 2"].flatMap((c, i, all) => (c === "1" ? ["10"] : c === "0" && all[i - 1] === "1" ? [] : [c])));
  expect(spelled("n\u0303u")).toEqual(["Ñ", "U"]);
  expect(spelled("a1β")).toEqual(["A", "1", "?"]);
});

test("every language covers its alphabet", () => {
  expect(Object.keys(languages.lsm.letters).sort().join("")).toBe([..."abcdefghijklmnñopqrstuvwxyz"].sort().join(""));
  expect(Object.keys(languages.asl.letters).sort().join("")).toBe("abcdefghijklmnopqrstuvwxyz");
});

test("both arms can reach every frame of every sign", () => {
  const misses: string[] = [];
  for (const language of Object.values(languages)) {
    for (const [key, sign] of Object.entries({ ...language.letters, ...language.words })) {
      for (const { hand, other } of signStates(bind, sign)) {
        for (const { position } of [hand, other]) {
          const reach = position.distanceTo(SHOULDER);
          if (reach > UPPER_ARM + FOREARM_LENGTH || reach < 0.09) misses.push(`${language.id} ${key} ${reach.toFixed(2)}m`);
        }
      }
    }
  }
  expect(misses).toEqual([]);
});

test("the thumb reaches its target in every handshape", () => {
  const misses: string[] = [];
  for (const language of Object.values(languages)) {
    for (const [key, sign] of Object.entries({ ...language.letters, ...language.words })) {
      for (const { shape } of sign.frames) {
        const pose = poseHand(bind, shape);
        const cm = pose["thumb-tip"].position.distanceTo(thumbTarget(pose, shape)) * 100;
        if (cm > 1.5) misses.push(`${language.id} ${key} ${cm.toFixed(1)}cm`);
      }
    }
  }
  expect(misses).toEqual([]);
});

test("PAPÁ to CAMA clears the face without shifting the contact poses", async () => {
  const steps = timeline(bind, translate("papá cama", languages.lsm));
  const last = steps.at(-1)!;
  const start = duration(steps.slice(0, -1));
  const at = (t: number) => sampleFigure(steps, start + t * last.travel)!.state.hand;
  const { joints, position, rotation } = at(0.5);
  const tip = joints["index-finger-tip"].position.clone().sub(joints.wrist.position).applyQuaternion(rotation).add(position);
  const signer = await model("src/render/signer.glb");
  const ray = new Raycaster(new Vector3(tip.x, tip.y, 1), new Vector3(0, 0, -1));
  for (const name of ["Face", "FemaleFace"]) {
    const surface = ray.intersectObject(signer.getObjectByName(name)!)[0]!;
    expect(tip.z - surface.point.z).toBeGreaterThan(0.01);
  }
  expect(at(0).position).toEqual(steps.at(-2)!.state.hand.position);
  expect(at(1).position).toEqual(last.state.hand.position);
});

test("the wrist roll in LSM 10 keeps the elbow steady and the forearm straight", () => {
  const steps = timeline(bind, translate("10", languages.lsm));
  const arm = createForearm(new MeshBasicMaterial());
  const vertices = arm.mesh.geometry.getAttribute("position");
  const point = new Vector3();
  let first: Vector3 | undefined;
  let radius = 0;
  const start = duration(steps.slice(0, 1));
  for (let i = 0; i <= 12; i++) {
    const time = start + steps[1]!.travel * i / 12;
    const { position, rotation } = sampleFigure(steps, time)!.state.hand;
    const along = FOREARM.clone().applyQuaternion(rotation);
    const elbow = solveElbow(position, along);
    first ??= elbow;
    expect(elbow.distanceTo(first)).toBeLessThan(0.01);

    arm.update(position, along, elbow, rotation, false);
    const axis = elbow.clone().sub(position).normalize();
    for (let j = 0; j < vertices.count; j++) {
      point.fromBufferAttribute(vertices, j).sub(position);
      const distance = point.dot(axis);
      if (distance > 0.06 && distance < 0.17) radius = Math.max(radius, point.cross(axis).length());
    }
  }
  expect(radius).toBeLessThan(0.042);
});

test("the wrist stays in front of the chin during PÁJARO without mutating the timeline", async () => {
  const steps = timeline(bind, translate("pájaro", languages.lsm));
  const original = steps[0]!.state.hand.position.clone();
  const { position, rotation } = sampleFigure(steps, 0)!.state.hand;
  const ray = new Raycaster(new Vector3(position.x, position.y, 1), new Vector3(0, 0, -1));
  const face = (await model("src/render/signer.glb")).getObjectByName("Face")!;
  expect(position.z - ray.intersectObject(face)[0]!.point.z).toBeGreaterThan(0.018);
  expect(rotation.angleTo(steps[0]!.state.hand.rotation)).toBeLessThan(1e-6);
  expect(steps[0]!.state.hand.position).toEqual(original);
});

test("TORO keeps its mirrored hands together through the turn", () => {
  const steps = timeline(bind, translate("toro", languages.lsm));
  let time = duration(steps.slice(0, 1));
  for (const step of steps.slice(1)) {
    const { hand, other } = sampleFigure(steps, time + step.travel / 2)!.state;
    expect(hand.position).toEqual(other.position);
    time += step.travel + step.hold;
  }
});
