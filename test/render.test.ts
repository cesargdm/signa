import { describe, expect, test } from "bun:test";
import {
  PerspectiveCamera,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  Raycaster,
  SkinnedMesh,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FOREARM_LENGTH, PLACES, SHOULDER, solveElbow, UPPER_ARM } from "../src/core/body";
import { FOREARM, orient, poseHand, type Skeleton } from "../src/core/rig";
import { duration, signStates } from "../src/core/timeline";
import { translate } from "../src/core/translate";
import type { FingerName, JointName } from "../src/core/types";
import { languages } from "../src/languages";
import { on, word } from "../src/languages/build";
import { shapes } from "../src/languages/shapes";
import { fitPose, flexFingers } from "../src/core/contacts";
import { clearBody, moveBetween } from "../src/core/biomechanics";
import { figureTimeline, sampleFigure } from "../src/core/motion";
import { clearance } from "../src/core/surface";
import { createShirtCloth } from "../src/render/cloth";
import { phraseAspect } from "../src/render/framing";
import { createFigure } from "../src/render/figure";
import { createForearm, easeWristWeights } from "../src/render/forearm";
import { canUpgrade, renderProfile } from "../src/render/models";
import { createTrail } from "../src/render/trail";

async function loadBind(): Promise<Skeleton> {
  const data = await Bun.file("src/render/right.glb").arrayBuffer();
  const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
  return Object.fromEntries(
    mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
  ) as Skeleton;
}

const bind = await loadBind();

describe("core/contacts: fitPose and flexFingers", () => {
  test("fitPose preserves the world position of body-contact joints when a corrective fires", () => {
    const sign = word("R_CHIN", on("chin", "index-finger-tip", shapes.r, "front", "up", [0, 0, 2]));
    const raw = signStates(bind, sign)[0]!;
    const fitted = fitPose(raw, sign.frames[0].at?.touch, sign.frames[0].other?.at?.touch);
    const worldTouch = (st: typeof raw.hand) =>
      st.joints["index-finger-tip"].position
        .clone()
        .sub(st.joints.wrist.position)
        .applyQuaternion(st.rotation)
        .add(st.position);
    expect(worldTouch(fitted.hand).distanceTo(worldTouch(raw.hand))).toBeLessThan(1e-5);
  });

  test("flexFingers preserves exact phalanx bone lengths across full interpolation range", () => {
    const from = poseHand(bind, shapes.flat);
    const to = poseHand(bind, shapes.fist);
    const fingers: FingerName[] = ["index", "middle", "ring", "pinky"];
    const parts = ["phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"] as const;

    for (const t of [0, 0.2, 0.5, 0.8, 1]) {
      const blended = Object.fromEntries(
        Object.entries(from).map(([k, v]) => [
          k,
          {
            position: v.position.clone().lerp(to[k as JointName].position, t),
            quaternion: v.quaternion.clone().slerp(to[k as JointName].quaternion, t),
          },
        ]),
      ) as Skeleton;
      flexFingers(blended, from, to, t);
      for (const f of fingers) {
        for (let i = 1; i < parts.length; i++) {
          const a = `${f}-finger-${parts[i - 1]}` as JointName;
          const b = `${f}-finger-${parts[i]}` as JointName;
          const expected = bind[b].position.distanceTo(bind[a].position);
          expect(blended[b].position.distanceTo(blended[a].position)).toBeCloseTo(expected, 5);
        }
      }
    }
  });

  test("flexFingers lifts the index finger away when transitioning from tucked LSM T", () => {
    const from = poseHand(bind, languages.lsm.letters.t!.frames[0].shape);
    const to = poseHand(bind, shapes.spread);
    const blended = Object.fromEntries(
      Object.entries(from).map(([k, v]) => [
        k,
        {
          position: v.position.clone().lerp(to[k as JointName].position, 0.5),
          quaternion: v.quaternion.clone().slerp(to[k as JointName].quaternion, 0.5),
        },
      ]),
    ) as Skeleton;
    flexFingers(blended, from, to, 0.5);
    expect(Number.isFinite(blended["index-finger-tip"].position.x)).toBe(true);
    expect(Number.isFinite(blended["thumb-tip"].position.z)).toBe(true);
  });
});

describe("figure selection and motion", () => {
  test("hair faces outward at the crown, covers the scalp and clears the shirt on both detail levels", async () => {
    for (const model of ["signer", "signer-lite"]) {
      const { scene } = await new GLTFLoader().parseAsync(
        await Bun.file("src/render/" + model + ".glb").arrayBuffer(),
        "",
      );
      scene.updateMatrixWorld(true);
      const hair = scene.getObjectByName("Hair")!;
      for (const z of [-0.015, 0.01, 0.015]) {
        const ray = new Raycaster(new Vector3(-0.015, 0.5, z), new Vector3(0, -1, 0));
        expect(ray.intersectObject(hair, false)[0]!.face!.normal.y).toBeGreaterThan(0);
      }
      const face = scene.getObjectByName("Face")!;
      for (const side of [-1, 1]) {
        for (const y of [0.322, 0.333, 0.345]) {
          for (const z of [-0.02, 0, 0.015]) {
            const ray = new Raycaster(new Vector3(side * 0.2, y, z), new Vector3(-side, 0, 0));
            expect(ray.intersectObject(hair, false)[0]!.distance).toBeLessThan(
              ray.intersectObject(face, false)[0]!.distance,
            );
          }
        }
      }
      const figure = createFigure(scene);
      const shirt = scene.getObjectByName("Jersey")!;
      const longHair = scene.getObjectByName("LongHair") as Mesh;
      const position = longHair.geometry.getAttribute("position");
      const ray = new Raycaster(new Vector3(), new Vector3(0, 0, 1));
      for (const language of ["lsm", "asl"]) {
        figure.setFace("female", language);
        scene.updateMatrixWorld(true);
        for (let i = 0; i < position.count; i++) {
          const origin = ray.ray.origin.fromBufferAttribute(position, i).applyMatrix4(longHair.matrixWorld);
          if (origin.y > 0.18) continue;
          ray.far = 0.3 + origin.z;
          origin.z = -0.3;
          expect(ray.intersectObject(shirt, false)).toHaveLength(0);
        }
      }
    }
  });

  test("createFigure toggles male/female face and hair visibility exclusively", () => {
    const scene = new Group();
    for (const name of ["Face", "FemaleFace", "Hair", "LongHair"]) {
      const node = new Object3D();
      node.name = name;
      scene.add(node);
    }
    const fig = createFigure(scene);
    fig.setFace("female");
    expect(scene.getObjectByName("FemaleFace")!.visible).toBe(true);
    expect(scene.getObjectByName("LongHair")!.visible).toBe(true);
    expect(scene.getObjectByName("Face")!.visible).toBe(false);
    expect(scene.getObjectByName("Hair")!.visible).toBe(false);

    fig.setFace("male");
    expect(scene.getObjectByName("Face")!.visible).toBe(true);
    expect(scene.getObjectByName("Hair")!.visible).toBe(true);
    expect(scene.getObjectByName("FemaleFace")!.visible).toBe(false);
    expect(scene.getObjectByName("LongHair")!.visible).toBe(false);
  });

  test("clearBody pushes an intersecting hand strictly forward (+z) and leaves clear poses unchanged", () => {
    const clearSign = word("CLEAR", { shape: shapes.flat, palm: "front", fingers: "up", offset: [0, 0, 10] });
    const clearState = signStates(bind, clearSign)[0]!;
    expect(clearBody(clearState).hand.position).toEqual(clearState.hand.position);

    const insideHead = word("IN", on("mouth", "wrist", shapes.fist, "self", "up", [0, 3, -6]));
    const penetrating = signStates(bind, insideHead)[0]!;
    const cleared = clearBody(penetrating);
    expect(cleared.hand.position.z).toBeGreaterThan(penetrating.hand.position.z + 0.03);
    // Applying clearBody a second time is idempotent (already outside the body).
    expect(clearBody(cleared).hand.position.z).toBeCloseTo(cleared.hand.position.z, 5);
  });

  test("thumb joints bend locally and wrist rolls stay continuous through signing transitions", () => {
    for (const sign of [languages.lsm.words.zorro!, languages.lsm.words.febrero!, languages.asl.words.noise!]) {
      const steps = figureTimeline(bind, [{ kind: "sign", sign, text: sign.gloss }]);
      for (let i = 1; i < steps.length; i++) {
        const from = steps[i - 1]!.state;
        const to = steps[i]!.state;
        let previous = from.hand;
        for (let j = 1; j <= 12; j++) {
          const hand = j === 12 ? to.hand : moveBetween(from, to, j / 12, false).hand;
          expect(hand.rotation.length()).toBeCloseTo(1, 6);
          expect(hand.rotation.angleTo(previous.rotation)).toBeLessThan(Math.PI / 3);
          const joints = hand.joints;
          const distal = joints["thumb-phalanx-distal"].position;
          const incoming = distal.clone().sub(joints["thumb-phalanx-proximal"].position);
          const outgoing = joints["thumb-tip"].position.clone().sub(distal);
          expect(incoming.angleTo(outgoing)).toBeLessThan(Math.PI / 2);
          previous = hand;
        }
      }
    }
  });

  test("limits wrist flexion and side bend independently through downward letters and transitions", () => {
    const steps = figureTimeline(bind, translate("m ñ q", languages.lsm));
    const total = duration(steps);
    for (let i = 0; i <= 80; i++) {
      const state = sampleFigure(steps, (total * i) / 80)!.state;
      for (const { position, rotation, elbow } of [state.hand, state.other]) {
        const local = elbow.clone().sub(position).normalize().applyQuaternion(rotation.clone().invert());
        const flex = (Math.atan2(local.x, local.y) * 180) / Math.PI;
        const side = (Math.asin(local.z) * 180) / Math.PI;
        expect(flex).toBeWithin(-80.001, 70.001);
        expect(side).toBeWithin(-22.001, 35.001);
      }
    }
  });

  test("mirrored hands meet without crossing during LIBRO", () => {
    const steps = figureTimeline(bind, translate("libro", languages.lsm));
    for (let i = 0; i <= 20; i++) {
      const { hand } = sampleFigure(steps, (duration(steps) * i) / 20)!.state;
      const edge = Math.max(
        ...Object.values(hand.joints).map(
          ({ position }) =>
            position.clone().sub(hand.joints.wrist.position).applyQuaternion(hand.rotation).add(hand.position).x,
        ),
      );
      expect(edge).toBeWithin(-0.018, -0.005);
    }
  });

  test("an impossible reach moves the wrist instead of stretching or collapsing the arm", () => {
    const raw = signStates(bind, word("REACH", { shape: shapes.flat, palm: "front", fingers: "up" }))[0]!;
    for (const position of [SHOULDER, new Vector3(-1, 1, 1)]) {
      const solved = clearBody({ ...raw, hand: { ...raw.hand, position } }).hand;
      expect(solved.elbow.distanceTo(SHOULDER)).toBeCloseTo(UPPER_ARM, 5);
      expect(solved.elbow.distanceTo(solved.position)).toBeCloseTo(FOREARM_LENGTH, 5);
      expect(solved.position.distanceTo(SHOULDER)).toBeGreaterThan(0.1);
    }
  });

  test("blinks stay between words and switching faces resets gaze and eyelids", async () => {
    const steps = figureTimeline(bind, translate("hola mundo casa agua escuela libro gracias", languages.lsm));
    const index = steps.findIndex(
      (step, i) => step.startsSign && sampleFigure(steps, duration(steps.slice(0, i)) + 90)!.blink === 1,
    );
    expect(index).toBeGreaterThan(0);
    expect(steps[index]!.word).not.toBe(steps[index - 1]!.word);
    const start = duration(steps.slice(0, index));
    expect(sampleFigure(steps, start)!.blink).toBe(0);
    const closed = sampleFigure(steps, start + 90)!.blink;
    expect(closed).toBe(1);
    // At 30 fps and 1.5× speed a frame spans 50 ms of the signing timeline.
    for (const offset of [0, 20, 35]) {
      const samples = [0, 50, 100, 150, 200].map((t) => sampleFigure(steps, start + offset + t)!.blink);
      expect(Math.max(...samples)).toBe(1);
    }
    expect(sampleFigure(steps, start + steps[index]!.travel)!.blink).toBe(0);
    for (const model of ["signer", "signer-lite"]) {
      const scene = (
        await new GLTFLoader().parseAsync(await Bun.file("src/render/" + model + ".glb").arrayBuffer(), "")
      ).scene;
      const figure = createFigure(scene);
      for (const [face, name] of [
        ["male", "Face"],
        ["female", "FemaleFace"],
      ] as const) {
        figure.setFace(face);
        const head = scene.getObjectByName(name) as Mesh;
        const position = head.geometry.getAttribute("position");
        const colors = head.geometry.getAttribute("color").array;
        const restingColors = colors.slice();
        const open = Array.from({ length: position.count }, (_, i) => position.getY(i));
        const eyes = scene.getObjectByName(face === "male" ? "Eyes0" : "Eyes1")!;
        figure.animateFace(0, 3, -1);
        const hair = scene.getObjectByName(face === "male" ? "Hair" : "LongHair")!;
        expect(head.rotation.y).toBeLessThan(0);
        expect(hair.rotation.y).toBe(head.rotation.y);
        expect(eyes.position.x).toBeLessThan(0);
        const lashes = (scene.getObjectByName(face === "male" ? "lash0" : "lash1") as Mesh).geometry.getAttribute(
          "position",
        );
        const indices = Array.from({ length: lashes.count }, (_, i) => i);
        const tip = indices.reduce((a, b) => (lashes.getZ(a) > lashes.getZ(b) ? a : b));
        const openTip = lashes.getY(tip);
        const openDepth = lashes.getZ(tip);
        const fold = open.findIndex(
          (y, i) => Math.abs(position.getX(i) - 0.029) < 0.004 && y > 0.3095 && y < 0.3116 && position.getZ(i) > 0.086,
        );
        const rows = [true, false].map((upper) => {
          const center = indices.filter(
            (i) => Math.abs(lashes.getX(i) - 0.029) < 0.001 && lashes.getY(i) > 0.306 === upper,
          );
          center.sort((a, b) => lashes.getZ(a) - lashes.getZ(b));
          const length = () =>
            new Vector3()
              .fromBufferAttribute(lashes, center[0]!)
              .distanceTo(new Vector3().fromBufferAttribute(lashes, center.at(-1)!));
          return { length, rest: length(), root: center[0]! };
        });
        for (const amount of [0.5, 0.8, closed]) {
          figure.animateFace(amount, -3, 0);
          expect(lashes.getY(rows[0]!.root)).toBeGreaterThan(lashes.getY(rows[1]!.root));
          for (const row of rows) expect(Math.abs(row.length() - row.rest)).toBeLessThan(0.0001);
        }
        scene.updateMatrixWorld(true);
        const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
        for (const [x, y] of [
          [0.031, 0.30275],
          [0.0285, 0.303],
          [-0.0275, 0.303],
        ] as const) {
          ray.ray.origin.set(x, y, 0.15);
          expect(ray.intersectObjects([head, eyes], false)[0]?.object.name).toBe(name);
        }
        expect(colors).not.toEqual(restingColors);
        expect(position.getY(fold)).toBeGreaterThan(0.3028);
        expect(lashes.getY(tip)).toBeLessThan(0.302);
        expect(lashes.getZ(tip)).toBeLessThan(openDepth - 0.001);
        expect(eyes.position.x).toBeGreaterThan(0);
        expect(open.some((y, i) => y - position.getY(i) > 0.005)).toBe(true);
        figure.setFace(face === "male" ? "female" : "male");
        expect(colors).toEqual(restingColors);
        expect(lashes.getY(tip)).toBe(openTip);
        expect(lashes.getZ(tip)).toBe(openDepth);
        expect(eyes.position.x).toBeCloseTo(0, 7);
        expect(open.every((y, i) => y === position.getY(i))).toBe(true);
      }
    }
  });

  test("sampleFigure handles empty steps and preserves immutability across transitions", () => {
    expect(sampleFigure([], 0)).toBeUndefined();
    const steps = figureTimeline(bind, translate("hola mundo", languages.lsm));
    const snapshot = steps.map((s) => s.state.hand.position.clone());
    const total = duration(steps);
    for (let i = 0; i <= 10; i++) {
      const s = sampleFigure(steps, (total * i) / 10);
      expect(s).toBeDefined();
      expect(Number.isFinite(s!.state.hand.position.z)).toBe(true);
    }
    steps.forEach((s, i) => expect(s.state.hand.position).toEqual(snapshot[i]!));
  });
});

describe("render/forearm: createForearm mesh generation", () => {
  test("deep flexion keeps the outer elbow rounded without stretching a single segment across the joint", () => {
    const arm = createForearm(new MeshBasicMaterial());
    const elbow = SHOULDER.clone().add(new Vector3(0, -UPPER_ARM, 0));
    const positions = arm.mesh.geometry.getAttribute("position");
    const point = (i: number) => new Vector3().fromBufferAttribute(positions, i);
    const normals = arm.mesh.geometry.getAttribute("normal");
    const indices = arm.mesh.geometry.getIndex()!;
    for (const female of [false, true]) {
      for (const degrees of [0, 45, 90, 120, 135, 150, 159]) {
        const angle = (degrees * Math.PI) / 180;
        const along = new Vector3(0, Math.cos(angle), -Math.sin(angle));
        const wrist = elbow.clone().addScaledVector(along, -FOREARM_LENGTH);
        arm.update(wrist, along, elbow, new Quaternion().setFromUnitVectors(FOREARM, along), true, female);
        let longest = 0;
        for (let i = 30 * 32 * 6; i < 40 * 32 * 6; i += 3) {
          const a = indices.getX(i);
          const ab = point(indices.getX(i + 1)).sub(point(a));
          const ac = point(indices.getX(i + 2)).sub(point(a));
          expect(ab.cross(ac).dot(new Vector3().fromBufferAttribute(normals, a))).toBeGreaterThan(0);
        }
        for (let i = 30 * 32; i < 40 * 32; i++) {
          longest = Math.max(longest, point(i).distanceTo(point(i + 32)));
        }
        expect(longest).toBeLessThan(0.022);
        const middle = point(44 * 32).lerp(point(44 * 32 + 16), 0.5);
        // The biceps swells toward the crook until the forearm presses it flat.
        if (degrees && degrees <= 120) expect(middle.z).toBeGreaterThan(elbow.z);
        if (degrees > 120) {
          // Past that, the skin of each side stays on its own side of the fold.
          const towardForearm = new Vector3(0, -1, 0).sub(along).normalize();
          const inner = point(46 * 32).z > point(46 * 32 + 16).z ? 0 : 16;
          for (let r = 26; r < 35; r++) {
            expect(
              point(r * 32 + inner)
                .sub(elbow)
                .dot(towardForearm),
            ).toBeGreaterThan(-1e-4);
          }
          for (let r = 36; r < 45; r++) {
            expect(
              point(r * 32 + inner)
                .sub(elbow)
                .dot(towardForearm),
            ).toBeLessThan(1e-4);
          }
        }
        expect(middle.x).toBeCloseTo(elbow.x, 5);
        const cuff = point(47 * 32).lerp(point(47 * 32 + 16), 0.5);
        expect(cuff.z).toBeCloseTo(elbow.z, 5);
      }
    }
  });

  test("switching profiles at a held pose refits the arm without opening the wrist seam", () => {
    const arm = createForearm(new MeshBasicMaterial());
    const rotation = orient("front", "up");
    const along = FOREARM.clone().applyQuaternion(rotation);
    const wrist = PLACES.space.clone();
    const elbow = solveElbow(wrist, along);
    const pos = arm.mesh.geometry.getAttribute("position");
    const point = (i: number) => new Vector3().fromBufferAttribute(pos, i);
    const width = () => point(24 * 32).distanceTo(point(24 * 32 + 16));
    const pose = (female: boolean) => arm.update(wrist, along, elbow, rotation, true, female);
    const seam = pose(false);
    const original = width();
    const rim = Array.from({ length: 32 }, (_, i) => point(i));
    expect(pose(true).angleTo(seam)).toBeLessThan(1e-7);
    expect(width()).toBeLessThan(original);
    expect(rim.map((_, i) => point(i))).toEqual(rim);
    pose(false);
    expect(width()).toBe(original);
  });

  test("produces finite vertices and unit normals for both upper-arm and rounded-elbow modes", () => {
    const arm = createForearm(new MeshBasicMaterial());
    const orientation = orient("front", "up");
    const wrist = PLACES.space.clone();
    const along = FOREARM.clone().applyQuaternion(orientation);
    const elbow = solveElbow(wrist, along);

    for (const showUpperArm of [true, false]) {
      const seam = arm.update(wrist, along, elbow, orientation, showUpperArm);
      expect(seam.length()).toBeCloseTo(1, 5);
      // Repeated identical update hits the cache and returns the same seam quaternion.
      const repeated = arm.update(wrist, along, elbow, orientation, showUpperArm);
      expect(repeated.angleTo(seam)).toBeLessThan(1e-7);
      const pos = arm.mesh.geometry.getAttribute("position");
      const norm = arm.mesh.geometry.getAttribute("normal");
      expect(pos.count).toBe(48 * 32);
      const sample = 18 * 32 + 7;
      const tangent = new Vector3()
        .fromBufferAttribute(pos, sample + 32)
        .sub(new Vector3().fromBufferAttribute(pos, sample - 32))
        .normalize();
      const normal = new Vector3().fromBufferAttribute(norm, sample);
      expect(Math.abs(tangent.dot(normal))).toBeLessThan(0.001);
      for (let i = 0; i < pos.count; i += 17) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
        const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
        expect(nLen).toBeCloseTo(1, 3);
      }
    }
  });
});

describe("render/trail: fingertip stroke line", () => {
  test("stays hidden until two distinct points arrive, deduplicates tiny moves, and clears", () => {
    const trail = createTrail();
    expect(trail.line.visible).toBe(false);
    trail.add(new Vector3(0, 0, 0));
    expect(trail.line.visible).toBe(false);
    // Closer than 2mm threshold -> ignored.
    trail.add(new Vector3(0.0005, 0, 0));
    expect(trail.line.visible).toBe(false);
    trail.add(new Vector3(0.05, 0.02, 0));
    expect(trail.line.visible).toBe(true);
    trail.clear();
    expect(trail.line.visible).toBe(false);
  });
});

describe("render/models: adaptive upgrade policy", () => {
  test("software graphics, limited memory or few cores keep the lightweight profile", () => {
    const fast = { hardwareConcurrency: 12, deviceMemory: 8 };
    expect(renderProfile(fast).lite).toBe(false);
    expect(renderProfile({}).lite).toBe(false);
    for (const profile of [
      renderProfile(fast, true),
      renderProfile({ ...fast, deviceMemory: 2 }),
      renderProfile({ hardwareConcurrency: 4 }),
    ]) {
      expect(profile.lite).toBe(true);
      expect(profile.maxPixelRatio).toBeLessThan(renderProfile(fast).maxPixelRatio);
      expect(profile.shadowSize).toBeLessThan(renderProfile(fast).shadowSize);
    }
  });

  test("respects saveData, slow effective types, downlink floor, and preview timing fallback", () => {
    expect(canUpgrade({ saveData: true, effectiveType: "4g", downlink: 50 }, 10)).toBe(false);
    expect(canUpgrade({ effectiveType: "slow-2g", downlink: 10 }, 10)).toBe(false);
    expect(canUpgrade({ effectiveType: "2g", downlink: 10 }, 10)).toBe(false);
    expect(canUpgrade({ effectiveType: "3g", downlink: 10 }, 10)).toBe(false);
    expect(canUpgrade({ effectiveType: "4g", downlink: 2.99 }, 4000)).toBe(false);
    expect(canUpgrade({ effectiveType: "4g", downlink: 1.45 }, 1200)).toBe(true);
    expect(canUpgrade({ effectiveType: "4g", downlink: 3 }, 9000)).toBe(true);
    expect(canUpgrade(undefined, 3799)).toBe(true);
    expect(canUpgrade(undefined, 3800)).toBe(false);
  });
});

test("a narrow profile view leaves room for a fully extended hand", () => {
  const sign = word("REACH", { shape: shapes.flat, palm: "down", fingers: "front", offset: [0, 0, 40] });
  const steps = figureTimeline(bind, [{ kind: "sign", sign, text: "reach" }]);
  const camera = new PerspectiveCamera(26, 375 / 932);
  const target = new Vector3(0, 0.08, 0.165);
  camera.position.set(-1, 0.05, 0).setLength(1.75).add(target);
  camera.lookAt(target);
  camera.zoom = camera.aspect / Math.max(0.85, phraseAspect(camera, steps, bind.wrist.position));
  camera.updateProjectionMatrix();
  const reach = steps.map(
    ({ state: { hand, view }, torsoTurn }) =>
      hand.joints["index-finger-tip"].position
        .clone()
        .sub(bind.wrist.position)
        .applyQuaternion(hand.rotation)
        .add(hand.position)
        .applyAxisAngle(new Vector3(0, 1, 0), ((view + torsoTurn) * Math.PI) / 180)
        .project(camera).x,
  );
  expect(Math.max(...reach)).toBeGreaterThan(0.8);
  expect(Math.max(...reach)).toBeLessThan(0.97);
});

test("the shoulders turn between signs without rocking on repeated strokes", () => {
  const steps = figureTimeline(bind, translate("casa distraído", languages.lsm));
  const next = steps.findIndex((step, i) => i > 0 && step.startsSign);
  expect(next).toBeGreaterThan(0);
  const start = duration(steps.slice(0, next));
  const reach = steps[next]!;
  expect(sampleFigure(steps, start)!.torsoTurn).toBe(0);
  expect(reach.torsoTurn).toBeGreaterThan(0);
  const between = sampleFigure(steps, start + reach.travel / 2)!.torsoTurn;
  expect(between).toBeGreaterThan(0);
  expect(between).toBeLessThan(reach.torsoTurn);
  for (const step of steps.slice(next)) expect(step.torsoTurn).toBe(reach.torsoTurn);
  expect(reach.headTurn).toBe(0);
  expect(figureTimeline(bind, translate("cuello", languages.lsm))[0]!.headTurn).toBe(0);
  const pointing = figureTimeline(bind, translate("yo", languages.lsm))[0]!;
  expect(pointing.headTurn).toBeLessThan(0);
  expect(pointing.torsoTurn + pointing.headTurn).toBeGreaterThan(0);
  const spelling = figureTimeline(bind, translate("xyz", languages.lsm));
  expect(new Set(spelling.map((step) => step.torsoTurn)).size).toBe(1);
});

test("expressive body dynamics vary by sign posture/type, stay bounded, and lock head pitch/roll near the face", async () => {
  const thanks = figureTimeline(bind, translate("gracias", languages.lsm));
  const what = figureTimeline(bind, translate("qué", languages.lsm));
  const neck = figureTimeline(bind, translate("cuello", languages.lsm));

  // Affirmative chest sign lifts brows and nods; WH-question furrows brows and tilts head.
  expect(thanks[0]!.browLift).toBeGreaterThan(0);
  expect(Math.max(...thanks.map((s) => s.headPitch ?? 0))).toBeGreaterThan(1);
  expect(what[0]!.browLift).toBeLessThan(0);
  expect(Math.abs(what[0]!.headRoll ?? 0)).toBeGreaterThan(0.5);

  // Near-face signs keep head pitch/roll/turn locked at 0 so hand-to-face contacts never drift.
  for (const s of neck) {
    expect(s.headTurn).toBe(0);
    expect(s.headPitch).toBe(0);
    expect(s.headRoll).toBe(0);
  }

  // Neck-pivoted head rotation keeps the cervical base fixed and resets cleanly on face switch.
  const { scene } = await new GLTFLoader().parseAsync(await Bun.file("src/render/signer.glb").arrayBuffer(), "");
  const fig = createFigure(scene);
  fig.setFace("male", "lsm");
  const head = scene.getObjectByName("Face")!;
  const brow = scene.getObjectByName("brow0")!;
  const pivot = new Vector3(0, 0.195, -0.008);
  fig.animateFace(0, 2, -3, 5, 4, 0.8, 0.3, 0.2);
  scene.updateMatrixWorld(true);
  expect(pivot.clone().applyMatrix4(head.matrixWorld).distanceTo(pivot)).toBeLessThan(1e-5);
  expect(brow.position.y).toBeGreaterThan(0);
  fig.setFace("female", "asl");
  expect(head.rotation.x).toBe(0);
  expect(head.rotation.z).toBe(0);
  expect(brow.position.y).toBe(0);
});

test("shirt cloth solver lifts hem on arm raise, welds seam normals, and keeps upper back clear for hair", async () => {
  const { scene } = await new GLTFLoader().parseAsync(await Bun.file("src/render/signer.glb").arrayBuffer(), "");
  const shirt = scene.getObjectByName("Jersey") as Mesh;
  const cloth = createShirtCloth();
  const restPos = shirt.geometry.getAttribute("position");
  const rightHemIdx = Array.from({ length: restPos.count }, (_, i) => i).find(
    (i) => restPos.getX(i) < -0.1 && restPos.getY(i) < -0.3 && restPos.getZ(i) > 0,
  )!;
  const upperBackIdx = Array.from({ length: restPos.count }, (_, i) => i).find(
    (i) => Math.abs(restPos.getX(i)) < 0.05 && restPos.getY(i) > 0.06 && restPos.getZ(i) < -0.09,
  )!;
  const restHemY = restPos.getY(rightHemIdx);
  const restBackZ = restPos.getZ(upperBackIdx);

  cloth.update(shirt, {
    raiseR: 1,
    raiseL: 0,
    protractR: 0.6,
    protractL: 0,
    torsoTurn: 3,
    torsoPitch: 2,
    torsoRoll: -2,
    breath: 0.8,
    dt: 0,
  });

  const pos = shirt.geometry.getAttribute("position");
  const norm = shirt.geometry.getAttribute("normal");
  expect(pos.getY(rightHemIdx)).toBeGreaterThan(restHemY + 0.005);
  expect(pos.getZ(upperBackIdx)).toBeCloseTo(restBackZ, 5);
  for (let i = 0; i < norm.count; i += 19) {
    const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    expect(len).toBeCloseTo(1, 3);
  }
});

test("hair enhancement builds unit flow tangents, two-pass sorting, and portrait uniform switching without leaks", async () => {
  const { scene } = await new GLTFLoader().parseAsync(await Bun.file("src/render/signer.glb").arrayBuffer(), "");
  const fig = createFigure(scene);
  for (const name of ["Hair", "LongHair"]) {
    const mesh = scene.getObjectByName(name) as Mesh;
    const tan = mesh.geometry.getAttribute("hairTangent");
    expect(tan).toBeDefined();
    expect(tan.count).toBe(mesh.geometry.getAttribute("position").count);
    for (let i = 0; i < tan.count; i += 23) {
      expect(Math.hypot(tan.getX(i), tan.getY(i), tan.getZ(i))).toBeCloseTo(1, 4);
    }
    expect(mesh.castShadow).toBe(true);
    const coreMat = mesh.material as { transparent: boolean; alphaTest: number; userData: Record<string, unknown> };
    expect(coreMat.userData.hairNodeMat).toBe(true);
    expect(coreMat.transparent).toBe(false);
    expect(coreMat.alphaTest).toBeGreaterThan(0.5);
    const fringe = mesh.children.find((c): c is Mesh => c instanceof Mesh && c.userData.hairRole === "capFringe");
    expect(fringe).toBeDefined();
    expect(fringe!.castShadow).toBe(false);
    expect((fringe!.material as { transparent: boolean }).transparent).toBe(true);
  }
  const hair = scene.getObjectByName("LongHair") as Mesh;
  const matBefore = hair.material;
  if (Array.isArray(matBefore)) throw new Error("unexpected material array");
  const lsmHex = (
    matBefore.userData.hairUniforms as { baseColor: { value: { getHex(): number } } }
  ).baseColor.value.getHex();
  fig.setFace("female", "asl");
  expect(hair.material).toBe(matBefore);
  const aslHex = (
    matBefore.userData.hairUniforms as { baseColor: { value: { getHex(): number } } }
  ).baseColor.value.getHex();
  expect(aslHex).not.toBe(lsmHex);
});

describe("core/biomechanics: natural arm posture", () => {
  const play = (text: string, language = languages.lsm) => figureTimeline(bind, translate(text, language));

  test("raised hands keep the elbow close to the body", () => {
    for (const [step] of [play("hola"), play("agua"), play("hello", languages.asl)]) {
      expect(step!.state.hand.elbow.x).toBeGreaterThan(SHOULDER.x - 0.15);
    }
  });

  test("turning the wrist in place leaves the elbow steady", () => {
    const sign = word("TURN", { shape: shapes.flat, palm: "front", fingers: "up" });
    sign.frames.push({ shape: shapes.flat, palm: "in", fingers: "up" });
    const [a, b] = figureTimeline(bind, [{ kind: "sign", sign, text: "turn" }]);
    expect(a!.state.hand.elbow.distanceTo(b!.state.hand.elbow)).toBeLessThan(0.005);
  });

  test("the collision surface follows the figure and keeps neck signs near the neck", async () => {
    const { scene } = await new GLTFLoader().parseAsync(await Bun.file("src/render/signer.glb").arrayBuffer(), "");
    scene.updateMatrixWorld(true);
    const parts = ["Face", "Neck0", "Jersey"].map((name) => scene.getObjectByName(name)!);
    const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
    for (const [x, y] of [
      [0, 0.28],
      [-0.04, 0.3],
      [0, 0],
      [-0.1, -0.1],
      [-0.06, -0.24],
    ] as const) {
      ray.ray.origin.set(x, y, 0.5);
      const hit = ray.intersectObjects(parts, false)[0]!;
      expect(Math.abs(clearance(x, y, 0, 0) - hit.point.z)).toBeLessThan(0.015);
    }
    expect(play("distraído")[0]!.state.hand.position.z).toBeLessThan(0.2);
  });

  test("longer reaches between signs take longer, and the trunk settles after the hand", () => {
    const near = play("a b");
    const far = play("hola casa");
    const travel = (steps: typeof near) => steps.find((s, i) => i > 0 && s.startsSign)!.travel;
    expect(travel(far)).toBeGreaterThan(travel(near));

    const steps = play("casa yo");
    const index = steps.findIndex((s, i) => i > 0 && s.startsSign);
    const step = steps[index]!;
    const arrival = duration(steps.slice(0, index)) + step.travel;
    expect(sampleFigure(steps, arrival)!.state).toBe(step.state);
    expect(sampleFigure(steps, arrival)!.torsoTurn).toBeLessThan(step.torsoTurn);
    expect(sampleFigure(steps, arrival + step.hold)!.torsoTurn).toBe(step.torsoTurn);
  });

  test("the wrist bends smoothly past the seam", async () => {
    const { scene } = await new GLTFLoader().parseAsync(await Bun.file("src/render/right.glb").arrayBuffer(), "");
    const hand = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    easeWristWeights(hand);
    const bone = hand.skeleton.bones.findIndex((b) => b.name === "wrist");
    const position = hand.geometry.getAttribute("position");
    const joints = hand.geometry.getAttribute("skinIndex");
    const weights = hand.geometry.getAttribute("skinWeight");
    for (let i = 0; i < position.count; i++) {
      const depth = bind.wrist.position.y - position.getY(i);
      if (depth > 0.04) continue;
      let total = 0;
      let pull = 0;
      for (let k = 0; k < 4; k++) {
        total += weights.getComponent(i, k);
        if (joints.getComponent(i, k) === bone) pull += weights.getComponent(i, k);
      }
      expect(Math.abs(total - 1)).toBeLessThan(0.02);
      if (depth < 0.01) expect(pull).toBeGreaterThan(0.8);
    }
  });
});
