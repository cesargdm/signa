import { describe, expect, test } from "bun:test";
import { Matrix4, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FOREARM_LENGTH, PLACES, REST, SHOULDER, solveElbow, UPPER_ARM } from "../src/core/body";
import { aim, FOREARM, orient, poseHand, thumbTarget, type Skeleton } from "../src/core/rig";
import { figureTimeline, sampleFigure } from "../src/core/motion";
import { duration, sample, signStates, timeline } from "../src/core/timeline";
import { normalize, translate } from "../src/core/translate";
import type { Direction, FingerName, JointName } from "../src/core/types";
import { languages } from "../src/languages";
import { both, drawn, moving, on, still, trace, word } from "../src/languages/build";
import { handshapes, type ShapeId } from "../src/languages/handshapes";
import { decodeSign, unpackSpecs, type LocId, type MovId, type SymId } from "../src/languages/phonology";
import { bend, shapes, straight, thumb } from "../src/languages/shapes";

async function loadBind(): Promise<Skeleton> {
  const data = await Bun.file("src/render/right.glb").arrayBuffer();
  const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
  return Object.fromEntries(
    mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
  ) as Skeleton;
}

const bind = await loadBind();

describe("rig: aim, orient, poseHand, thumbTarget", () => {
  const cardinals: [Direction, [number, number, number]][] = [
    ["up", [0, 1, 0]],
    ["down", [0, -1, 0]],
    ["front", [0, 0, 1]],
    ["self", [0, 0, -1]],
    ["in", [1, 0, 0]],
    ["out", [-1, 0, 0]],
  ];

  test.each(cardinals)("aim(%s) returns the exact unit cardinal axis", (dir, expected) => {
    const v = aim(dir);
    expect(v.length()).toBeCloseTo(1, 6);
    expect([v.x, v.y, v.z]).toEqual(expected);
  });

  test("aim blends diagonal directions to a normalized bisector", () => {
    const diag = aim(["up", "front"]);
    expect(diag.length()).toBeCloseTo(1, 6);
    expect(diag.y).toBeCloseTo(Math.SQRT1_2, 6);
    expect(diag.z).toBeCloseTo(Math.SQRT1_2, 6);
    expect(diag.x).toBeCloseTo(0, 6);
  });

  test("orient produces a proper right-handed rotation aligning fingers and palm", () => {
    const pairs: [Direction, Direction][] = [
      ["front", "up"],
      ["self", "up"],
      ["in", "front"],
      ["down", "front"],
      ["up", "in"],
      ["out", "down"],
    ];
    for (const [p, f] of pairs) {
      const q = orient(p, f);
      expect(q.length()).toBeCloseTo(1, 6);
      const m = new Matrix4().makeRotationFromQuaternion(q);
      expect(m.determinant()).toBeCloseTo(1, 6);
      // Bind fingers point along (0,-1,0) and bind palm along (-1,0,0).
      const actualF = new Vector3(0, -1, 0).applyQuaternion(q);
      const actualP = new Vector3(-1, 0, 0).applyQuaternion(q);
      expect(actualF.distanceTo(aim(f))).toBeLessThan(1e-5);
      expect(actualP.distanceTo(aim(p))).toBeLessThan(1e-5);
    }
  });

  test("orient orthogonalizes non-perpendicular palm and finger aims", () => {
    const q = orient(["front", "up"], "up");
    const actualF = new Vector3(0, -1, 0).applyQuaternion(q);
    const actualP = new Vector3(-1, 0, 0).applyQuaternion(q);
    expect(actualF.dot(actualP)).toBeCloseTo(0, 5);
    expect(actualF.distanceTo(aim("up"))).toBeLessThan(1e-5);
    expect(actualP.z).toBeGreaterThan(0.99);
  });

  test("poseHand preserves every bone segment length without mutating bind", () => {
    const bindSnapshot = bind["index-finger-tip"].position.clone();
    const fingers: FingerName[] = ["index", "middle", "ring", "pinky"];
    const parts = ["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"] as const;
    const thumbChain: JointName[] = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"];

    for (const sh of Object.values(shapes)) {
      const posed = poseHand(bind, sh);
      for (const f of fingers) {
        for (let i = 1; i < parts.length; i++) {
          const parent = `${f}-finger-${parts[i - 1]}` as JointName;
          const child = `${f}-finger-${parts[i]}` as JointName;
          const origLen = bind[child].position.distanceTo(bind[parent].position);
          const newLen = posed[child].position.distanceTo(posed[parent].position);
          expect(newLen).toBeCloseTo(origLen, 5);
        }
      }
      for (let i = 1; i < thumbChain.length; i++) {
        const origLen = bind[thumbChain[i]!].position.distanceTo(bind[thumbChain[i - 1]!].position);
        const newLen = posed[thumbChain[i]!].position.distanceTo(posed[thumbChain[i - 1]!].position);
        expect(newLen).toBeCloseTo(origLen, 5);
      }
    }
    expect(bind["index-finger-tip"].position).toEqual(bindSnapshot);
  });

  test("finger flexion curls fingertips monotonically toward the palm normal", () => {
    const open = poseHand(bind, { ...shapes.flat, index: straight() });
    const half = poseHand(bind, { ...shapes.flat, index: bend(45, 45, 30) });
    const closed = poseHand(bind, { ...shapes.flat, index: bend(85, 100, 65) });
    // Palm normal is -x in bind coordinates; curling moves tip toward -x and raises y toward wrist.
    expect(half["index-finger-tip"].position.x).toBeLessThan(open["index-finger-tip"].position.x);
    expect(closed["index-finger-tip"].position.y).toBeGreaterThan(half["index-finger-tip"].position.y);
  });

  test("closed knuckles limit lateral spread and finger joints stop at full flexion", () => {
    const forced = poseHand(bind, { ...shapes.flat, index: bend(150, 160, 140, 60) });
    const limit = poseHand(bind, { ...shapes.flat, index: bend(95, 110, 80, 5) });
    expect(forced["index-finger-tip"].position.distanceTo(limit["index-finger-tip"].position)).toBeLessThan(1e-6);
  });

  test("flat fingers stay ordered within one fingertip width of each other", () => {
    const pose = poseHand(bind, shapes.flat);
    const tips = (["index", "middle", "ring", "pinky"] as const).map((name) => pose[`${name}-finger-tip`].position.z);
    for (let i = 1; i < tips.length; i++) {
      const spacing = tips[i]! - tips[i - 1]!;
      expect(spacing).toBeGreaterThan(0.012);
      expect(spacing).toBeLessThan(0.017);
    }
  });

  test("positive spread leans a finger toward the thumb side (-z in bind coords)", () => {
    const neutral = poseHand(bind, { ...shapes.flat, index: straight(0) });
    const spreadOut = poseHand(bind, { ...shapes.flat, index: straight(15) });
    expect(spreadOut["index-finger-tip"].position.z).toBeLessThan(neutral["index-finger-tip"].position.z);
  });

  test.each(Object.entries(handshapes) as [ShapeId, (typeof handshapes)[ShapeId]][])(
    "handshape %s reaches its thumb target within 1.5cm",
    (_id, sh) => {
      const posed = poseHand(bind, sh);
      const cm = posed["thumb-tip"].position.distanceTo(thumbTarget(posed, sh)) * 100;
      expect(cm).toBeLessThanOrEqual(1.5);
    },
  );
});

describe("body: solveElbow two-bone IK", () => {
  test("satisfies upper arm and forearm bone lengths across reachable workspace", () => {
    const samples = [
      PLACES.space,
      PLACES.chest,
      PLACES.chin,
      PLACES.mouth,
      PLACES.cheek,
      PLACES.temple,
      PLACES.rest,
      new Vector3(-0.05, 0.0, 0.25),
      new Vector3(-0.25, 0.15, 0.2),
    ];
    for (const wrist of samples) {
      for (const along of [new Vector3(0, -1, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1), new Vector3(-1, 0, 0)]) {
        const elbow = solveElbow(wrist, along);
        expect(Number.isFinite(elbow.x) && Number.isFinite(elbow.y) && Number.isFinite(elbow.z)).toBe(true);
        expect(elbow.distanceTo(SHOULDER)).toBeCloseTo(UPPER_ARM, 4);
        const dist = wrist.distanceTo(SHOULDER);
        if (dist < UPPER_ARM + FOREARM_LENGTH - 0.001) {
          expect(elbow.distanceTo(wrist)).toBeCloseTo(FOREARM_LENGTH, 4);
        }
      }
    }
  });

  test("clamps gracefully without NaN when wrist exceeds maximum arm reach", () => {
    const far = SHOULDER.clone().add(new Vector3(0, 0, UPPER_ARM + FOREARM_LENGTH + 0.5));
    const elbow = solveElbow(far, new Vector3(0, 0, -1));
    expect(Number.isFinite(elbow.x) && Number.isFinite(elbow.y) && Number.isFinite(elbow.z)).toBe(true);
    expect(elbow.distanceTo(SHOULDER)).toBeCloseTo(UPPER_ARM, 3);
  });

  test("pointing fingers downward raises the elbow slightly while keeping it relaxed below the shoulder", () => {
    const wrist = PLACES.space.clone();
    const elbowUp = solveElbow(wrist, new Vector3(0, -1, 0));
    const elbowDown = solveElbow(wrist, new Vector3(0, 1, 0));
    expect(elbowDown.y).toBeGreaterThan(elbowUp.y);
    expect(elbowDown.y).toBeLessThan(SHOULDER.y - 0.05);
  });
});

describe("timeline: stepping, shifting, blending, duration", () => {
  test("repeated identical letters shift outward by 3.5cm per repeat and reset after pause", () => {
    const steps = timeline(bind, translate("aaa a", languages.lsm));
    expect(steps).toHaveLength(4);
    expect(steps[0]!.state.hand.position.x - steps[1]!.state.hand.position.x).toBeCloseTo(0.035, 5);
    expect(steps[1]!.state.hand.position.x - steps[2]!.state.hand.position.x).toBeCloseTo(0.035, 5);
    // After the word pause, shift resets back to the first A's x coordinate.
    expect(steps[3]!.state.hand.position.x).toBeCloseTo(steps[0]!.state.hand.position.x, 5);
    // Pause adds 400ms to the preceding step's hold.
    expect(steps[2]!.hold).toBe(550 + 400);
  });

  test("sample handles empty timelines, exact boundaries, and times past the end", () => {
    expect(sample([], 0)).toBeUndefined();
    const steps = timeline(bind, translate("hola", languages.lsm));
    const total = duration(steps);
    expect(total).toBeGreaterThan(0);
    expect(sample(steps, 0)!.label).toBe(steps[0]!.label);
    expect(sample(steps, total + 5000)!.label).toBe(steps.at(-1)!.label);
    expect(sample(steps, total + 5000)!.state.hand.position).toEqual(steps.at(-1)!.state.hand.position);
  });

  test("180-degree finger inversion swings past the viewer (+z) instead of behind the forearm", () => {
    const up = still("UP", shapes.flat, "front", "up");
    const down = still("DN", shapes.flat, "self", "down");
    const steps = timeline(bind, [
      { kind: "sign", text: "up", sign: up },
      { kind: "sign", text: "dn", sign: down },
    ]);
    const midTime = steps[0]!.travel + steps[0]!.hold + steps[1]!.travel / 2;
    const mid = sample(steps, midTime)!;
    const fingersDir = FOREARM.clone().negate().applyQuaternion(mid.state.hand.rotation);
    expect(fingersDir.z).toBeGreaterThan(0.5);
  });

  test("single-handed signs keep the non-dominant hand at REST", () => {
    const states = signStates(bind, languages.lsm.letters.a!);
    const restPose = signStates(bind, word("R", REST))[0]!.hand;
    expect(states[0]!.other.position.distanceTo(restPose.position)).toBeLessThan(1e-6);
  });
});

describe("translate & normalize", () => {
  test("normalize preserves ñ in both NFC and NFD while stripping other accents", () => {
    expect(normalize("ÁÉÍÓÚÜÑáéíóúüñ")).toBe("aeiouuñaeiouuñ");
    expect(normalize("man\u0303ana")).toBe("mañana");
    expect(normalize("MAÑANA")).toBe("mañana");
  });

  test("translate resolves whole words, cited aliases, numbers, and fingerspelling fallback in LSM and ASL", () => {
    const lsmTokens = translate("perro abofetear abierta 5 xyzzy", languages.lsm);
    const lsmGlosses = lsmTokens.filter((t) => t.kind === "sign").map((t) => t.sign.gloss);
    expect(lsmGlosses.slice(0, 4)).toEqual(["PERRO", "ABOFETEAR", "ABIERTO", "5"]);
    expect(lsmGlosses.slice(4)).toEqual(["X", "Y", "Z", "Z", "Y"]);

    const aslTokens = translate("hello thanks tree 7 seven five eight number qzx", languages.asl);
    const aslGlosses = aslTokens.filter((t) => t.kind === "sign").map((t) => t.sign.gloss);
    expect(aslGlosses.slice(0, 8)).toEqual(["HELLO", "GRATEFUL", "TREE", "7", "7", "5", "8", "ONE"]);
    expect(aslGlosses.slice(8)).toEqual(["Q", "Z", "X"]);
  });

  test("translate handles empty strings, punctuation-only strings, and non-Latin scripts", () => {
    expect(translate("", languages.lsm)).toEqual([]);
    expect(translate("... !?!", languages.asl)).toEqual([]);
    expect(translate("αβ", languages.lsm)).toEqual([
      { kind: "unknown", text: "α" },
      { kind: "unknown", text: "β" },
    ]);
  });
});

describe("build & phonology helpers", () => {
  test("both() mirrors frames onto other without nested other references", () => {
    const s = both(
      moving(word("TEST", on("chest", "wrist", shapes.flat, "front", "up", [-5, 0, 15])), { offset: [-10, 0, 15] }),
    );
    expect(s.frames).toHaveLength(2);
    for (const f of s.frames) {
      expect(f.other).toBeDefined();
      expect((f.other as { other?: unknown }).other).toBeUndefined();
    }
  });

  test("drawn() and trace() attach trail metadata and path waypoints", () => {
    const s = drawn(trace(still("Z", shapes.one), [4, 3, 0], [-4, -4, 0]), "index-finger-tip");
    expect(s.trail).toBe("index-finger-tip");
    expect(s.frames).toHaveLength(3);
    expect(s.frames[1]!.offset).toEqual([4, 3, 0]);
    expect(s.frames[2]!.offset).toEqual([-4, -4, 0]);
  });

  test("decodeSign supports all symmetry modes, location transitions, and compound m2 morphemes", () => {
    const syms: SymId[] = ["one", "sym", "alt", "base", "contact"];
    for (const y of syms) {
      const sign = decodeSign({ g: "T", c: "test", s: "b", l: "space", p: "front", f: "up", y, m: "down" });
      expect(sign.frames.length).toBeGreaterThan(1);
      if (y !== "one") expect(sign.frames[0].other).toBeDefined();
    }

    const transition = decodeSign({
      g: "TR",
      c: "test",
      s: "a",
      es: "5",
      l: "forehead",
      el: "chin",
      p: "self",
      f: ["up", "in"],
      y: "one",
      m: "down",
    });
    expect(transition.frames).toHaveLength(2);
    expect(transition.frames[0].at?.place).toBe("forehead");
    expect(transition.frames[1]!.at?.place).toBe("chin");

    // Location transitions compose with movement patterns (e.g. twist on ASL DOOR).
    const twistTransition = decodeSign({
      g: "DOOR_T",
      c: "test",
      s: "b",
      l: "palm",
      el: "handAway",
      p: "down",
      f: "in",
      y: "base",
      m: "twist",
    });
    expect(twistTransition.frames).toHaveLength(2);
    expect(twistTransition.frames[1]!.palm).not.toEqual(twistTransition.frames[0].palm);
    expect(twistTransition.frames[1]!.offset).not.toEqual(twistTransition.frames[0].offset);

    // Alternating signs preserve encoded movements, rotations and shape changes on both hands.
    const altSign = decodeSign({
      g: "RUN_T",
      c: "test",
      s: "l",
      es: "s",
      l: "space",
      p: "in",
      f: "front",
      y: "alt",
      m: "front",
    });
    expect(altSign.frames.length).toBeGreaterThanOrEqual(4);
    expect(altSign.frames[0].shape).toEqual(handshapes.l);
    expect(altSign.frames[1]!.shape).toEqual(handshapes.s);
    expect(altSign.frames[0].other?.shape).toEqual(handshapes.s);
    expect(altSign.frames[1]!.other?.shape).toEqual(handshapes.l);
    expect(altSign.frames[1]!.offset![2]).toBeGreaterThan(altSign.frames[0].offset![2]);

    // Real dictionary signs: ASL DOOR twists while transitioning, LSM ALGÚN counter-twists out of phase.
    const door = languages.asl.words.door!;
    expect(door.frames[1]!.palm).not.toEqual(door.frames[0].palm);
    expect(door.frames[1]!.offset).not.toEqual(door.frames[0].offset);
    const algun = languages.lsm.words.algun!;
    expect(algun.frames[1]!.palm).not.toEqual(algun.frames[0].palm);
    expect(algun.frames[0].other?.palm).toEqual(algun.frames[1]!.palm);

    const compound = decodeSign({
      g: "CMP",
      c: "test",
      s: "b",
      l: "forehead",
      p: "self",
      f: ["up", "in"],
      y: "one",
      m: "tap",
      m2: { s: "5", l: "chest", p: "self", f: "in", y: "sym", m: "down" },
    });
    expect(compound.frames.length).toBeGreaterThanOrEqual(4);
    expect(compound.frames.at(-1)!.other).toBeDefined();

    // Packed base hand syntax os@op@of preserves non-dominant palm & finger orientation.
    const [unpacked] = unpackSpecs("BASE_TEST|p.1|m|palm|down|in|base|still||||||b@in@up");
    expect(unpacked!.os).toBe("b");
    expect(unpacked!.op).toBe("in");
    expect(unpacked!.of).toBe("up");
    const decodedBase = decodeSign(unpacked!);
    expect(decodedBase.frames[0].other?.palm).toBe("in");
    expect(decodedBase.frames[0].other?.fingers).toBe("up");

    // Multi-waypoint curves (e.g. LUNES circle) follow a smooth Catmull-Rom arc outside the straight chord.
    const lunes = figureTimeline(bind, [{ kind: "sign", text: "lunes", sign: languages.lsm.words.lunes! }]);
    const chordMid = lunes[1]!.state.hand.position.clone().lerp(lunes[2]!.state.hand.position, 0.5);
    const tMid = lunes[0]!.travel + lunes[0]!.hold + lunes[1]!.travel + lunes[2]!.travel * 0.5;
    const curveMid = sampleFigure(lunes, tMid)!.state.hand.position;
    expect(curveMid.distanceTo(chordMid)).toBeGreaterThan(0.005);
  });

  const allMovs: MovId[] = [
    "still",
    "tap",
    "down",
    "up",
    "front",
    "back",
    "out",
    "in",
    "apart",
    "together",
    "arc",
    "arcDown",
    "arcUp",
    "circle",
    "circleFront",
    "shake",
    "twist",
    "nod",
    "vibrate",
    "wave",
    "zigzag",
    "cross",
    "rub",
    "slide",
    "open",
    "close",
    "wiggle",
  ];
  test.each(allMovs)("decodeSign movement %s produces finite reachable states", (m) => {
    const sign = decodeSign({ g: `M_${m}`, c: "test", s: "5", l: "space", p: "front", f: "up", y: "one", m, r: true });
    const states = signStates(bind, sign);
    expect(states.length).toBeGreaterThanOrEqual(1);
    for (const st of states) {
      const reach = st.hand.position.distanceTo(SHOULDER);
      expect(reach).toBeGreaterThanOrEqual(0.09);
      expect(reach).toBeLessThanOrEqual(UPPER_ARM + FOREARM_LENGTH);
    }
  });

  const allLocs: LocId[] = [
    "space",
    "spaceHigh",
    "spaceLow",
    "spaceSide",
    "headTop",
    "forehead",
    "temple",
    "eye",
    "ear",
    "cheek",
    "nose",
    "mouth",
    "upperLip",
    "chin",
    "underChin",
    "neck",
    "headAway",
    "shoulder",
    "clavicle",
    "chest",
    "heart",
    "torsoMid",
    "torsoBottom",
    "waist",
    "hips",
    "bodyAway",
    "upperArm",
    "forearm",
    "wrist",
    "elbow",
    "palm",
    "palmBack",
    "fingerTip",
    "fingerRadial",
    "fingerUlnar",
    "fingerBack",
    "fingerFront",
    "handAway",
    "inFist",
  ];
  test.each(allLocs)("decodeSign anchor %s sits within valid arm reach", (l) => {
    const sign = decodeSign({ g: `L_${l}`, c: "test", s: "b", l, p: "front", f: "up", y: "one", m: "still" });
    const states = signStates(bind, sign);
    for (const st of states) {
      for (const h of [st.hand, st.other]) {
        const reach = h.position.distanceTo(SHOULDER);
        expect(reach).toBeGreaterThanOrEqual(0.09);
        expect(reach).toBeLessThanOrEqual(UPPER_ARM + FOREARM_LENGTH);
      }
    }
  });
});
