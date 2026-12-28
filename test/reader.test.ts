import { describe, expect, test } from "bun:test";
import { Euler, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { planPhrase } from "../src/core/phrase";
import { PLACES } from "../src/core/body";
import { bodyFrameFromPose, figureBodyFrame, handInBodySpace, signBodyProfile } from "../src/core/cues";
import { figureTimeline, sampleFigure } from "../src/core/motion";
import type { Skeleton } from "../src/core/rig";
import { duration, signStates, type HandState } from "../src/core/timeline";
import type { JointName } from "../src/core/types";
import { languages } from "../src/languages";
import { createCameraTracker } from "../src/reader/camera";
import { analyzeHand, type Point3 } from "../src/reader/features";
import { describeSequence, matchSequence, analyzeSequence, type Observation } from "../src/reader/sequence";
import poses from "../src/reader/poses.json";
import recordings from "../src/reader/recordings.json";
import templates from "../src/reader/templates.json";
import {
  analyzeAndRecognize,
  createMotionTracker,
  createSmoothSpeller,
  createTemporalRecognizer,
  getTemplateLandmarks,
  recognize,
  spelling,
  supportedSymbols,
  symbolReadings,
} from "../src/reader/recognize";
import { createTranscriptSpeech, createUnifiedReader } from "../src/reader/unified";
import { createWordReader, wordReader, motionSigns, signForGloss, supportedWords } from "../src/reader/words";

test("two-hand recognition handles a mirrored, tilted, faster performance but rejects ambiguity", () => {
  const left = getTemplateLandmarks("asl", "A")!;
  const right = getTemplateLandmarks("asl", "L")!;
  const frames = Array.from({ length: 12 }, (_, i) => ({
    time: 80 * i,
    hands: [left, right.map((p) => ({ ...p, x: p.x + 0.4, y: p.y + i * 0.01 }))],
  }));
  const reference = describeSequence(frames);
  const models = new Map([["pair", [reference]]]);
  const input = frames.map(({ time, hands }) => ({
    time: time * 0.7,
    hands: [...hands].reverse().map((hand) =>
      hand.map(({ x, y, z }) => ({
        x: 1 - x * Math.cos(0.2) - y * Math.sin(0.2),
        y: y * Math.cos(0.2) - x * Math.sin(0.2),
        z,
      })),
    ),
  }));
  expect(matchSequence(input, models)).toBe("pair");
  expect(
    matchSequence(
      input.map((f) => ({ ...f, hands: f.hands.slice(1) })),
      models,
    ),
  ).toBe("");
  models.set("other", [reference]);
  expect(matchSequence(input, models)).toBe("");
});

test("a delayed change in handshape still distinguishes a movement from a held pose", () => {
  const fist = getTemplateLandmarks("asl", "A")!;
  const flat = getTemplateLandmarks("asl", "B")!;
  const openAfter = (delay: number) =>
    Array.from({ length: 24 }, (_, i) => ({
      time: i * 60,
      hands: [i < delay ? fist : flat],
    }));
  const models = new Map([
    ["open", [describeSequence(openAfter(12))]],
    ["hold", [describeSequence(openAfter(24))]],
  ]);
  expect(matchSequence(openAfter(19), models)).toBe("open");
  expect(matchSequence(openAfter(24), models)).toBe("hold");
});

test("a stable shape may settle during a reach, but a possible J must wait", () => {
  const reader = createSmoothSpeller(350, "asl");
  for (const time of [0, 200, 400]) expect(reader.step("B", true, time, "", true).commit).toBe("");
  expect(reader.step("B", true, 450).commit).toBe("B");
  for (const time of [500, 700, 900]) reader.step("I", true, time, "", true);
  expect(reader.step("I", true, 950).commit).toBe("");
  expect(reader.step("", true, 1000, "J").commit).toBe("J");
});

test("a held letter writes once, ignores flicker, and repeats after a release", () => {
  const read = spelling();
  const frames = [..."AAAAXAAAA-AAA----AAAAABBBB"];
  const text = frames.map((c, i) => read(c === "-" ? "" : c, i * 100)).join("");
  expect(text).toBe("AAB");
});

test("spelling resets hold timer on timestamp rollback and honors exact 300ms hold", () => {
  const read = spelling();
  expect(read("A", 1000)).toBe("");
  expect(read("A", 1299)).toBe("");
  expect(read("A", 1300)).toBe("A");
  // Holding continuously does not re-emit
  expect(read("A", 2000)).toBe("");
  // Timestamp rollback resets the hold window cleanly
  expect(read("", 2100)).toBe("");
  expect(read("B", 2200)).toBe("");
  expect(read("B", 100)).toBe("");
  expect(read("B", 399)).toBe("");
  expect(read("B", 400)).toBe("B");
});

test("recognize rejects wrong landmark counts, zero-scale hands, and NaN coordinates", () => {
  expect(recognize([], false, "lsm")).toBe("");
  expect(
    recognize(
      Array.from({ length: 20 }, () => ({ x: 0, y: 0, z: 0 })),
      false,
      "asl",
    ),
  ).toBe("");
  // All landmarks collapsed to a single point -> division by zero -> non-finite -> rejected
  expect(
    recognize(
      Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })),
      false,
      "lsm",
    ),
  ).toBe("");
  const withNaN = Array.from({ length: 21 }, (_, i) => ({ x: i === 5 ? Number.NaN : i * 0.01, y: i * 0.01, z: 0 }));
  expect(recognize(withNaN, false, "asl")).toBe("");
});

test("poses.json templates have uniform 37-element finite feature vectors for both LSM and ASL", () => {
  for (const lang of ["lsm", "asl"] as const) {
    const entries = Object.entries(poses[lang]);
    expect(entries.length).toBeGreaterThanOrEqual(20);
    for (const [letter, models] of entries) {
      expect(letter.length).toBeGreaterThan(0);
      expect(models.length).toBeGreaterThan(0);
      for (const vec of models) {
        expect(vec).toHaveLength(37);
        expect(vec.every(Number.isFinite)).toBe(true);
      }
    }
  }
});

test("recognizes C on either hand across small camera rotations, but rejects a quarter turn", () => {
  // Rounded wrist-relative landmarks from Manos Conectadas, 84.63s, CC BY 3.0.
  // https://www.youtube.com/watch?v=_2CzOezakFM
  const hand = [
    [0, 0, 0],
    [33, -23, 1],
    [54, -47, -3],
    [74, -57, -11],
    [90, -69, -19],
    [24, -96, -2],
    [23, -137, -19],
    [43, -143, -31],
    [63, -137, -39],
    [14, -93, -13],
    [11, -141, -31],
    [37, -145, -41],
    [60, -135, -47],
    [5, -84, -26],
    [2, -131, -43],
    [27, -138, -51],
    [48, -133, -54],
    [-3, -70, -39],
    [-4, -104, -54],
    [12, -116, -61],
    [30, -120, -66],
  ];
  for (const left of [true, false]) {
    for (const roll of [-30, -15, 0, 15, 30, 90]) {
      const rotation = new Euler(Math.PI / 15, 0, (roll * Math.PI) / 180);
      const points = hand.map((coords) => {
        const p = new Vector3(...coords).applyEuler(rotation).divideScalar(500);
        return { x: 0.5 + (left ? -p.x : p.x), y: p.y + 0.6, z: p.z };
      });
      for (const language of ["lsm", "asl"] as const) {
        expect(recognize(points, left, language)).toBe(roll === 90 ? "" : "C");
      }
    }
  }
});

describe("biomechanical hand-finger analysis and extended recognition", () => {
  test("analyzeHand maps finger posture, spread, crossing and orientation accurately", () => {
    const bPts = getTemplateLandmarks("lsm", "B")!;
    const b = analyzeHand(bPts)!;
    expect(b.fingers.index.state).toBe("extended");
    expect(b.fingers.middle.state).toBe("extended");
    expect(b.fingers.ring.state).toBe("extended");
    expect(b.fingers.pinky.state).toBe("extended");
    expect(b.orientation.pointingDir).toBe("up");

    const sPts = getTemplateLandmarks("asl", "S")!;
    const s = analyzeHand(sPts)!;
    expect(s.fingers.index.state).toBe("curled");
    expect(s.fingers.middle.state).toBe("curled");
    expect(s.fingers.ring.state).toBe("curled");
    expect(s.fingers.pinky.state).toBe("curled");

    const vPts = getTemplateLandmarks("asl", "V")!;
    const uPts = getTemplateLandmarks("asl", "U")!;
    const rPts = getTemplateLandmarks("asl", "R")!;
    const v = analyzeHand(vPts)!;
    const u = analyzeHand(uPts)!;
    const r = analyzeHand(rPts)!;
    expect(v.spreads.indexMiddle).toBeGreaterThan(u.spreads.indexMiddle);
    expect(r.spreads.indexCrossMiddle).toBeLessThan(u.spreads.indexCrossMiddle);

    const mPts = getTemplateLandmarks("lsm", "M")!;
    expect(analyzeHand(mPts)!.orientation.pointingDir).toBe("down");
  });

  test("recognizes all static LSM and ASL letters and numbers even with inverted handedness and camera tilt", () => {
    const perturb = (pts: Point3[], rollDeg: number, yawDeg: number, mirrorX: boolean): Point3[] => {
      const rot = new Euler(0, (yawDeg * Math.PI) / 180, (rollDeg * Math.PI) / 180);
      const w = pts[0]!;
      return pts.map((p) => {
        const v = new Vector3(p.x - w.x, p.y - w.y, p.z - w.z).applyEuler(rot);
        return { x: w.x + (mirrorX ? -v.x : v.x), y: w.y + v.y, z: w.z + v.z };
      });
    };

    for (const lang of ["lsm", "asl"] as const) {
      const motionOnly = lang === "lsm" ? new Set(["J", "K", "Ñ", "Z"]) : new Set(["J", "Z"]);
      for (const mode of ["letters", "numbers"] as const) {
        const syms = Object.keys(templates[lang][mode]).filter((s) => !motionOnly.has(s));
        expect(syms.length).toBeGreaterThanOrEqual(9);
        for (const s of syms) {
          const pts = getTemplateLandmarks(lang, s)!;
          for (const label of [
            analyzeAndRecognize(pts, false, lang).label,
            analyzeAndRecognize(pts, true, lang).label,
            analyzeAndRecognize(perturb(pts, 12, -10, true), false, lang).label,
          ])
            expect(symbolReadings(lang, label) ?? [label]).toContain(s);
        }
      }
    }
  });

  test("a steady letter survives small camera drift while the hand settles", () => {
    const pose = getTemplateLandmarks("asl", "C")!;
    const width = analyzeHand(pose)!.palmWidth;
    const tracker = createMotionTracker("asl");
    const speller = createSmoothSpeller();
    let text = "";
    for (let i = 0; i < 14; i++) {
      const pts = pose.map((p) => ({ ...p, x: p.x + width * 0.04 * i }));
      const rec = analyzeAndRecognize(pts, false, "asl");
      const motion = tracker.push(pts, rec.analysis, i * 60);
      text += speller.step(rec.label, true, i * 60, motion.letter, motion.moving).commit;
    }
    expect(text).toBe("C");
  });

  test("detects dynamic motion letters Z, J, Ñ and LSM K without false triggers", () => {
    const shift = (pts: Point3[], dx: number, dy: number): Point3[] =>
      pts.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));

    // Z trajectory with extended index (1 / D-like shape)
    const zBase = getTemplateLandmarks("asl", "Z")!;
    const zTracker = createMotionTracker("asl");
    const zPath: [number, number][] = [
      [-0.08, -0.05],
      [-0.02, -0.05],
      [0.06, -0.05],
      [0.1, -0.05],
      [0.04, 0.0],
      [-0.04, 0.05],
      [-0.08, 0.08],
      [-0.02, 0.08],
      [0.05, 0.08],
      [0.1, 0.08],
    ];
    let zHit = "";
    zPath.forEach(([dx, dy], i) => {
      const pts = shift(zBase, dx, dy);
      const res = zTracker.push(pts, analyzeHand(pts), i * 80);
      if (res.letter) zHit = res.letter;
    });
    expect(zHit).toBe("Z");

    // J trajectory with extended pinky (I shape sweeping down and curving)
    const jBase = getTemplateLandmarks("lsm", "I")!;
    const jTracker = createMotionTracker("lsm");
    const jPath: [number, number][] = [
      [0, -0.06],
      [0, -0.02],
      [0, 0.03],
      [0, 0.08],
      [-0.03, 0.11],
      [-0.07, 0.1],
      [-0.1, 0.06],
    ];
    let jHit = "";
    jPath.forEach(([dx, dy], i) => {
      const pts = shift(jBase, dx, dy);
      const res = jTracker.push(pts, analyzeHand(pts), i * 80);
      if (res.letter) jHit = res.letter;
    });
    expect(jHit).toBe("J");

    // LSM Ñ trajectory (downward N oscillating horizontally)
    const nBase = getTemplateLandmarks("lsm", "N")!;
    const nTracker = createMotionTracker("lsm");
    const nPath = [0, 0.05, 0.08, 0.02, -0.05, -0.08, -0.02, 0.06];
    let nHit = "";
    nPath.forEach((dx, i) => {
      const pts = shift(nBase, dx, 0);
      const res = nTracker.push(pts, analyzeHand(pts), i * 80);
      if (res.letter) nHit = res.letter;
    });
    expect(nHit).toBe("Ñ");

    // LSM K trajectory (K handshape flicking upward)
    const kBase = getTemplateLandmarks("lsm", "K")!;
    const kTracker = createMotionTracker("lsm");
    const kPath = [0.06, 0.03, 0.0, -0.04, -0.08];
    let kHit = "";
    kPath.forEach((dy, i) => {
      const pts = shift(kBase, 0, dy);
      const res = kTracker.push(pts, analyzeHand(pts), i * 70);
      if (res.letter) kHit = res.letter;
    });
    expect(kHit).toBe("K");

    // Closed fist tracing a Z path must NOT trigger Z
    const fistBase = getTemplateLandmarks("asl", "S")!;
    const falseTracker = createMotionTracker("asl");
    let falseHit = "";
    zPath.forEach(([dx, dy], i) => {
      const pts = shift(fistBase, dx, dy);
      const res = falseTracker.push(pts, analyzeHand(pts), i * 80);
      if (res.letter) falseHit = res.letter;
    });
    expect(falseHit).toBe("");
  });

  test("createSmoothSpeller tolerates single-frame flicker, commits motion letters immediately, and inserts space on pause", () => {
    const speller = createSmoothSpeller(300);
    expect(speller.step("A", true, 0).commit).toBe("");
    expect(speller.step("A", true, 100).commit).toBe("");
    // Single-frame dropout does not cancel the hold
    expect(speller.step("", true, 200).commit).toBe("");
    expect(speller.step("A", true, 320).commit).toBe("A");
    // Motion letter commits immediately
    expect(speller.step("", true, 400, "Z").commit).toBe("Z");
    // Lowering the hand for >1200ms inserts a single space
    expect(speller.step("", false, 1000).commit).toBe("");
    expect(speller.step("", false, 1700).commit).toBe(" ");
    expect(speller.step("", false, 3000).commit).toBe("");
  });

  test("templates.json records cited provenance for LSM and ASL templates", () => {
    expect(templates.provenance.lsm).toContain("Manos con voz");
    expect(templates.provenance.asl).toContain("Lifeprint");
    expect(templates.provenance.method).toContain("src/render/right.glb");
  });

  test("full pipeline emits only J (not IJ or IJI) when tracing J slowly and holding the ending pose", () => {
    const jBase = getTemplateLandmarks("lsm", "I")!;
    const shift = (dx: number, dy: number): Point3[] => jBase.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));
    const tracker = createMotionTracker("lsm");
    const speller = createSmoothSpeller(350);
    // Replay J sweep at 100ms intervals (>350ms total), then hold final pose for 500ms
    const frames: [number, number][] = [
      [0, -0.06],
      [0, -0.02],
      [0, 0.03],
      [0, 0.08],
      [-0.03, 0.11],
      [-0.07, 0.1],
      [-0.1, 0.06],
      [-0.1, 0.06],
      [-0.1, 0.06],
      [-0.1, 0.06],
      [-0.1, 0.06],
      [-0.1, 0.06],
    ];
    let emitted = "";
    frames.forEach(([dx, dy], i) => {
      const t = i * 100;
      const pts = shift(dx, dy);
      const rec = analyzeAndRecognize(pts, false, "lsm");
      const mot = tracker.push(pts, rec.analysis, t);
      const step = speller.step(rec.label, true, t, mot.letter, mot.moving);
      emitted += step.commit;
    });
    expect(emitted).toBe("J");

    // Lowering the hand between two separate I poses must reset motion history and emit II (not J)
    tracker.reset();
    speller.reset();
    let repeated = "";
    const pushFrame = (pts: Point3[] | undefined, t: number) => {
      const rec = pts ? analyzeAndRecognize(pts, false, "lsm") : undefined;
      const mot = tracker.push(pts ?? [], rec?.analysis, t);
      repeated += speller.step(rec?.label ?? "", Boolean(pts), t, mot.letter, mot.moving).commit;
    };
    const highI = shift(0, -0.06);
    const lowSideI = shift(-0.1, 0.08);
    for (let i = 0; i < 5; i++) pushFrame(highI, i * 100);
    pushFrame(undefined, 500);
    for (let i = 0; i < 5; i++) pushFrame(lowSideI, 600 + i * 100);
    expect(repeated).toBe("II");
  });
});

describe("unified real-time sign-to-speech pipeline", () => {
  const thumbShake = [0, 0.05, 0.08, 0.01, -0.06, -0.08, -0.01, 0.06];
  const MEDIAPIPE_JOINTS: JointName[] = [
    "wrist",
    "thumb-metacarpal",
    "thumb-phalanx-proximal",
    "thumb-phalanx-distal",
    "thumb-tip",
    "index-finger-phalanx-proximal",
    "index-finger-phalanx-intermediate",
    "index-finger-phalanx-distal",
    "index-finger-tip",
    "middle-finger-phalanx-proximal",
    "middle-finger-phalanx-intermediate",
    "middle-finger-phalanx-distal",
    "middle-finger-tip",
    "ring-finger-phalanx-proximal",
    "ring-finger-phalanx-intermediate",
    "ring-finger-phalanx-distal",
    "ring-finger-tip",
    "pinky-finger-phalanx-proximal",
    "pinky-finger-phalanx-intermediate",
    "pinky-finger-phalanx-distal",
    "pinky-finger-tip",
  ];

  const projectHand = ({ joints: pose, position, rotation }: HandState): Point3[] =>
    MEDIAPIPE_JOINTS.map((name) => {
      const p = pose[name].position.clone().sub(pose.wrist.position).applyQuaternion(rotation).add(position);
      return { x: p.x, y: -p.y, z: -p.z };
    });

  test("unified recognition retains every distinct pose, including tilted and mirrored hands", () => {
    const perturb = (pts: Point3[], rollDeg: number, yawDeg: number, mirrorX: boolean): Point3[] => {
      const rot = new Euler(0, (yawDeg * Math.PI) / 180, (rollDeg * Math.PI) / 180);
      const w = pts[0]!;
      return pts.map((p) => {
        const v = new Vector3(p.x - w.x, p.y - w.y, p.z - w.z).applyEuler(rot);
        return { x: w.x + (mirrorX ? -v.x : v.x), y: w.y + v.y, z: w.z + v.z };
      });
    };

    for (const lang of ["lsm", "asl"] as const) {
      const motionOnly = lang === "lsm" ? new Set(["J", "K", "Ñ", "Z"]) : new Set(["J", "Z"]);
      const unified = supportedSymbols(lang);
      for (const n of Object.keys(templates[lang].numbers)) expect(unified).toContain(n);
      const aliases: Record<string, string> =
        lang === "lsm" ? { "2": "V", "3": "W" } : { "0": "O", "6": "W", "9": "F" };
      for (const s of unified.filter((sym) => !motionOnly.has(sym))) {
        const expected = aliases[s] ?? s;
        const pts = getTemplateLandmarks(lang, s)!;
        expect(analyzeAndRecognize(pts, false, lang).label).toBe(expected);
        expect(analyzeAndRecognize(pts, true, lang).label).toBe(expected);
        expect(analyzeAndRecognize(perturb(pts, 12, -10, true), false, lang).label).toBe(expected);
      }
      expect(supportedWords(lang).length).toBeGreaterThanOrEqual(50);
    }
  });

  test("one reader handles shared poses, distinct digits, fingerspelling and motion words", async () => {
    const data = await Bun.file("src/render/right.glb").arrayBuffer();
    const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    const bind = Object.fromEntries(
      mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
    ) as Skeleton;

    for (const lang of ["lsm", "asl"] as const) {
      const pairs = lang === "lsm" ? ["V2", "W3"] : ["O0", "W6", "F9"];
      const choices: string[][] = [];
      const reader = createUnifiedReader(bind, lang, (options) => choices.push(options.map((c) => c.text)));
      let time = 0;
      for (const pair of pairs) {
        const letter = pair[0]!;
        const posed = projectHand(signStates(bind, languages[lang].letters[letter.toLowerCase()]!)[0]!.hand);
        for (let i = 0; i < 10; i++) {
          expect(reader.step(posed, [], false, time, figureBodyFrame()).commit).toBeUndefined();
          time += 80;
        }
      }
      expect(reader.flush()).toBeUndefined();
      expect(choices).toEqual(pairs.map((pair) => [...pair]));
    }

    const readings: { kind: string; text: string }[][] = [];
    const mixed = createUnifiedReader(bind, "lsm", (options) => readings.push(options));
    for (const [index, letter] of ["a", "v"].entries()) {
      const hand = projectHand(signStates(bind, languages.lsm.letters[letter]!)[0]!.hand);
      for (let i = 0; i < 10; i++) {
        expect(mixed.step(hand, [], false, index * 800 + i * 80, figureBodyFrame()).commit).toBeUndefined();
      }
    }
    expect(mixed.flush()).toBeUndefined();
    expect(readings).toEqual([
      [
        { kind: "letter", text: "A" },
        { kind: "word", text: "APROBADO" },
      ],
      [
        { kind: "letter", text: "V" },
        { kind: "letter", text: "2" },
      ],
    ]);

    const lsmReader = createUnifiedReader(bind, "lsm");
    const cPts = getTemplateLandmarks("lsm", "C")!;
    const fivePts = getTemplateLandmarks("lsm", "5")!;
    const commits: { text: string; kind: string }[] = [];
    for (let t = 0; t <= 420; t += 70) {
      const step = lsmReader.step(cPts, [], false, t);
      if (step.commit) commits.push(step.commit);
    }
    for (let t = 490; t <= 910; t += 70) {
      const step = lsmReader.step(fivePts, [], false, t);
      if (step.commit) commits.push(step.commit);
    }
    // Lower hand for 1.5s (> 480ms sequence flush and > 1200ms space pause).
    for (let t = 980; t <= 2500; t += 100) {
      const step = lsmReader.step([], [], false, t);
      if (step.commit) commits.push(step.commit);
    }
    expect(commits).toEqual([
      { text: "C", kind: "letter" },
      { text: "5", kind: "letter" },
      { text: " ", kind: "space" },
    ]);

    // 2. Real-time 1-hand motion word (ASL YES) commits mid-gesture and suppresses static letters during cooldown.
    const aslReader = createUnifiedReader(bind, "asl");
    const yesFrames = signStates(bind, languages.asl.words.yes!).map((s) => projectHand(s.hand));
    const wordCommits: { text: string; kind: string }[] = [];
    yesFrames.forEach((pts, i) => {
      const step = aslReader.step(pts, [], false, i * 110);
      if (step.commit) wordCommits.push(step.commit);
    });
    // Hold final pose briefly during the 650ms cooldown — must not emit a stray letter.
    const lastYes = yesFrames[yesFrames.length - 1]!;
    const endT = yesFrames.length * 110;
    for (let dt = 70; dt <= 420; dt += 70) {
      const step = aslReader.step(lastYes, [], false, endT + dt);
      if (step.commit) wordCommits.push(step.commit);
    }
    expect(wordCommits).toEqual([{ text: "YES", kind: "word" }]);

    // 3. Two-handed frames suppress the single-hand static speller completely.
    const twoHandReader = createUnifiedReader(bind, "asl");
    const aPts = getTemplateLandmarks("asl", "A")!;
    const bPts = getTemplateLandmarks("asl", "B")!.map((p) => ({ ...p, x: p.x + 0.35 }));
    const twoHandCommits: { text: string; kind: string }[] = [];
    for (let t = 0; t <= 700; t += 70) {
      const step = twoHandReader.step(aPts, bPts, false, t);
      expect(step.twoHanded).toBe(true);
      if (step.commit) twoHandCommits.push(step.commit);
    }
    expect(twoHandCommits.filter((c) => c.kind === "letter")).toEqual([]);

    aslReader.reset();
    const ten = thumbShake.map((dx, i) => {
      const points = aPts.map((p) => ({ ...p, x: p.x + dx }));
      return aslReader.step(points, [], false, i * 100).commit?.text;
    });
    expect(ten.filter(Boolean)).toEqual(["10"]);

    aslReader.reset();
    const aslC = getTemplateLandmarks("asl", "C")!;
    const spelling = Array.from(
      { length: 14 },
      (_, i) => aslReader.step(i < 7 ? aslC : aPts, [], false, i * 70).commit?.text,
    );
    expect(spelling.filter(Boolean)).toEqual(["C", "A"]);
  });

  test("createTranscriptSpeech speaks words immediately, buffers spelled words until pause/flush, and spaces mixed transitions", () => {
    const speech = createTranscriptSpeech();
    let text = "";
    const spoken: string[] = [];

    const push = (event: { text: string; kind: "word" | "letter" | "space" }, autoSpeak: boolean) => {
      const out = speech.apply(text, event, autoSpeak);
      text = out.nextText;
      if (out.speak) spoken.push(out.speak);
    };

    // Whole word speaks immediately
    push({ text: "HOLA", kind: "word" }, true);
    expect(text).toBe("HOLA");
    expect(spoken).toEqual(["hola"]);

    // Fingerspelling after a word inserts a separating space and speaks on pause
    push({ text: "A", kind: "letter" }, true);
    push({ text: "N", kind: "letter" }, true);
    push({ text: "A", kind: "letter" }, true);
    expect(text).toBe("HOLA ANA");
    expect(spoken).toEqual(["hola"]);

    push({ text: " ", kind: "space" }, true);
    expect(text).toBe("HOLA ANA ");
    expect(spoken).toEqual(["hola", "ana"]);

    // Spelled prefix immediately followed by a word speaks both together cleanly
    push({ text: "S", kind: "letter" }, true);
    push({ text: "I", kind: "letter" }, true);
    push({ text: "GRACIAS", kind: "word" }, true);
    expect(text).toBe("HOLA ANA SI GRACIAS");
    expect(spoken).toEqual(["hola", "ana", "si gracias"]);

    // Auto-speech OFF still formats transcript identically without speaking or leaking stale buffer later
    push({ text: "O", kind: "letter" }, false);
    push({ text: "K", kind: "letter" }, false);
    expect(text).toBe("HOLA ANA SI GRACIAS OK");
    push({ text: " ", kind: "space" }, false);
    expect(spoken).toEqual(["hola", "ana", "si gracias"]);
    expect(speech.flush(true)).toBeUndefined();

    // Flush speaks remaining buffered letters when stopping live session with auto-speech ON
    push({ text: "5", kind: "letter" }, true);
    expect(speech.flush(true)).toBe("5");
  });

  test("visual recognition upgrades handle temporal jitter, metric worldPoints, open-set rejection, LSM 9, and dynamic 10", () => {
    // Fixed LSM "9" template uses the closed/curved handshape and no longer collides with 3/4/5.
    const lsm9 = getTemplateLandmarks("lsm", "9")!;
    expect(analyzeAndRecognize(lsm9, false, "lsm").label).toBe("9");
    expect(analyzeHand(lsm9)!.fingers.index.curl).toBeGreaterThan(0.3);
    expect(analyzeHand(lsm9)!.fingers.middle.curl).toBeGreaterThan(0.3);

    // Metric 3D worldPoints aligned with image points are used by analyzeHand.
    const cleanB = getTemplateLandmarks("asl", "B")!;
    const scaledWorld = cleanB.map((p) => ({
      x: (p.x - cleanB[0]!.x) * 0.5,
      y: (p.y - cleanB[0]!.y) * 0.5,
      z: (p.z - cleanB[0]!.z) * 0.5,
    }));
    const withWorld = analyzeHand(cleanB, scaledWorld)!;
    expect(withWorld.fingers.index.state).toBe("extended");
    expect(withWorld.bioVector).toHaveLength(44);

    // Open-set static rejection: scrambled non-alphabet finger combinations (middle-only / middle+pinky) are rejected.
    const openB = getTemplateLandmarks("asl", "B")!;
    const fistS = getTemplateLandmarks("asl", "S")!;
    const middleOnly = openB.map((p, i) => (i >= 9 && i <= 12 ? p : fistS[i]!));
    expect(analyzeAndRecognize(middleOnly, false, "asl").label).toBe("");
    expect(analyzeAndRecognize(middleOnly, false, "lsm").label).toBe("");

    // Temporal recognizer smooths frame-to-frame jitter and isolated single-joint glitch spikes.
    const temporal = createTemporalRecognizer("asl");
    const speller = createSmoothSpeller(350, "asl");
    const rPts = getTemplateLandmarks("asl", "R")!;
    const palm = Math.hypot(rPts[9]!.x - rPts[0]!.x, rPts[9]!.y - rPts[0]!.y, rPts[9]!.z - rPts[0]!.z);
    let committed = "";
    for (let f = 0; f < 14; f++) {
      const t = f * 50;
      const jittered = rPts.map((p, idx) => {
        const s = Math.sin(f * 3.1 + idx * 1.7) * 0.014 * palm;
        // Inject a strong single-joint tracking glitch on frame 4.
        const spike = f === 4 && idx === 8 ? 0.85 * palm : 0;
        return { x: p.x + s + spike, y: p.y - s, z: p.z + s };
      });
      const rec = temporal.step(jittered, false, t);
      const step = speller.step(rec.label, true, t);
      if (step.commit && !committed) committed = step.commit;
    }
    expect(committed).toBe("R");

    // Dynamic number "10" works for ASL (thumb shake) and LSM (palm flip),
    // and oscillating LSM "8" jitter does not falsely trigger dynamic letter "K".
    const asl10Base = getTemplateLandmarks("asl", "A")!;
    const aslNumTracker = createMotionTracker("asl");
    let asl10 = "";
    thumbShake.forEach((dx, i) => {
      const pts = asl10Base.map((p) => ({ x: p.x + dx, y: p.y, z: p.z }));
      const hit = aslNumTracker.push(pts, analyzeHand(pts), i * 80).letter;
      if (hit) asl10 = hit;
    });
    expect(asl10).toBe("10");

    const lsm8Base = getTemplateLandmarks("lsm", "8")!;
    const lsmKTracker = createMotionTracker("lsm");
    let falseK = "";
    [0, -0.025, 0.025, -0.03, 0.02, -0.03, 0.02, -0.04].forEach((dy, i) => {
      const pts = lsm8Base.map((p) => ({ x: p.x, y: p.y + dy, z: p.z }));
      const hit = lsmKTracker.push(pts, analyzeHand(pts), i * 60).letter;
      if (hit) falseK = hit;
    });
    expect(falseK).toBe("");
  });

  test("wordReader tracks crossing 2-hand signs with dropouts and segments pause-separated words in-frame", async () => {
    const data = await Bun.file("src/render/right.glb").arrayBuffer();
    const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    const bind = Object.fromEntries(
      mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
    ) as Skeleton;

    const decode = (b64: string) => Float32Array.from(atob(b64), (c) => (c.charCodeAt(0) - 128) / 32);
    const synthFromPacked = (packed: Float32Array, cross = false, dropFrames = new Set<number>()): Observation[] => {
      const unit = 0.085;
      const handFromSlot = (slot: Float32Array, off: number): Point3[] | undefined => {
        let e = 0;
        for (let k = 0; k < 20; k++) e += Math.abs(slot[off + k]!);
        if (e < 0.08) return undefined;
        const wx = 0.5 + slot[off]! * unit;
        const wy = 0.5 + slot[off + 1]! * unit;
        const key = new Map<number, Point3>([[0, { x: wx, y: wy, z: 0 }]]);
        [9, 4, 8, 12, 16, 20].forEach((id, idx) => {
          const b = off + 2 + idx * 3;
          key.set(id, { x: wx + slot[b]! * unit, y: wy + slot[b + 1]! * unit, z: (slot[b + 2]! / 0.6) * unit });
        });
        const w = key.get(0)!,
          mid = key.get(9)!;
        const lerp = (a: Point3, b: Point3, t: number): Point3 => ({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        });
        const pts: Point3[] = Array.from({ length: 21 }, () => ({ x: wx, y: wy, z: 0 }));
        pts[0] = w;
        pts[9] = mid;
        for (const [s, tip] of [
          [1, 4],
          [5, 8],
          [9, 12],
          [13, 16],
          [17, 20],
        ] as [number, number][]) {
          const tPt = key.get(tip)!;
          const mcp = s === 9 ? mid : lerp(w, tPt, 0.45);
          pts[s] = mcp;
          pts[s + 1] = lerp(mcp, tPt, 0.4);
          pts[s + 2] = lerp(mcp, tPt, 0.72);
          pts[tip] = tPt;
        }
        return pts;
      };
      const obs: Observation[] = [];
      for (let f = 0; f < 16; f++) {
        const frac = f / 15;
        const pos = frac * 7;
        const lo = Math.floor(pos),
          hi = Math.min(7, lo + 1),
          t = pos - lo;
        const slot = new Float32Array(40);
        for (let k = 0; k < 40; k++) slot[k] = packed[lo * 40 + k]! * (1 - t) + packed[hi * 40 + k]! * t;
        const h0 = handFromSlot(slot, 0);
        const h1 = handFromSlot(slot, 20);
        const shift = cross && h0 && h1 ? Math.sin(frac * Math.PI) * unit * 2.0 : 0;
        const hands: Point3[][] = [];
        if (h0) hands.push(h0.map((p) => ({ x: p.x + shift, y: p.y, z: p.z })));
        if (h1 && !dropFrames.has(f)) hands.push(h1.map((p) => ({ x: p.x - shift, y: p.y, z: p.z })));
        if (hands.length) obs.push({ time: f * 60, hands });
      }
      return obs;
    };

    // 1. Two-hand crossing sign with a 2-frame dropout keeps identity continuity and matches cleanly.
    const aslModels = new Map(
      Object.entries(recordings.asl).map(([l, { packed }]) => [l, packed.map(decode)] as const),
    );
    const crossObs = synthFromPacked(decode(recordings.asl.AGAIN.packed[0]!), true, new Set([6, 7]));
    const crossReader = wordReader(bind, "asl");
    let clock = 0;
    let crossWord = "";
    for (const o of crossObs) {
      const w = crossReader(o.hands[0]!, clock, o.hands[1] ?? []);
      if (w && !crossWord) crossWord = w;
      clock += 60;
    }
    crossWord = crossWord || crossReader([], clock + 600);
    expect(crossWord).toBe("AGAIN");

    // 2. Open-set scrambled non-sign waving motion AND stationary held handshapes are rejected by analyzeSequence.
    const baseB = getTemplateLandmarks("asl", "B")!;
    const fistS = getTemplateLandmarks("asl", "S")!;
    const scrambled = baseB.map((p, i) => (i >= 9 && i <= 12 ? p : fistS[i]!));
    const rotOdd = new Euler(0.5, -0.5, 2.2);
    const waveObs: Observation[] = Array.from({ length: 14 }, (_, i) => {
      const ph = (i / 13) * Math.PI * 2.4;
      const handPts = scrambled.map((p) => {
        const v = new Vector3(p.x - scrambled[0]!.x, p.y - scrambled[0]!.y, p.z - scrambled[0]!.z).applyEuler(rotOdd);
        return { x: 0.5 + v.x + Math.sin(ph) * 0.16, y: 0.5 + v.y + Math.cos(ph) * 0.14, z: v.z };
      });
      return { time: i * 70, hands: [handPts] };
    });
    expect(analyzeSequence(waveObs, aslModels).word).toBe("");

    for (const sym of ["A", "B", "F", "I", "S", "Y"]) {
      const held = getTemplateLandmarks("asl", sym)!;
      const staticObs: Observation[] = Array.from({ length: 12 }, (_, i) => ({ time: i * 60, hands: [held] }));
      expect(analyzeSequence(staticObs, aslModels).word).toBe("");
    }

    // 3. Fingerspelling A then B in the unified reader suppresses pause-segmented recorded words in-frame.
    const spellGuardReader = createUnifiedReader(bind, "asl");
    const aHold = getTemplateLandmarks("asl", "A")!;
    const bHold = getTemplateLandmarks("asl", "B")!;
    const spellCommits: { text: string; kind: string }[] = [];
    for (let f = 0; f < 10; f++) {
      const step = spellGuardReader.step(aHold, [], false, f * 60);
      if (step.commit) spellCommits.push(step.commit);
    }
    for (let f = 10; f < 28; f++) {
      const step = spellGuardReader.step(bHold, [], false, f * 60);
      if (step.commit) spellCommits.push(step.commit);
    }
    expect(spellCommits).toEqual([
      { text: "A", kind: "letter" },
      { text: "B", kind: "letter" },
    ]);

    // 4. In-frame pause segments two consecutive recorded words without dropping the hands out of view.
    const w1Obs = synthFromPacked(decode(recordings.asl.AGAIN.packed[0]!));
    const w2Obs = synthFromPacked(decode(recordings.asl.CAR.packed[0]!));
    const streamReader = wordReader(bind, "asl");
    const emitted: string[] = [];
    let t = 0;
    const feed = (o: Observation) => {
      const hit = streamReader(o.hands[0]!, t, o.hands[1] ?? []);
      if (hit) emitted.push(hit);
      t += 60;
    };
    for (const o of w1Obs) feed(o);
    // Hold the ending pose stationary in-frame for 720ms (12 frames * 60ms).
    const hold = w1Obs.at(-1)!;
    for (let k = 0; k < 12; k++) feed(hold);
    for (const o of w2Obs) feed(o);
    const tail = streamReader([], t + 600);
    if (tail) emitted.push(tail);
    expect(emitted).toEqual(["AGAIN", "CAR"]);
  });

  test("replaying recognized words keeps their exact signs and boundaries", () => {
    const labels = ["SAW", "ONE", "THANKS", "LAST WEEK"];
    const plan = planPhrase(
      labels.map((label) => signForGloss("asl", label)!),
      languages.asl,
    );
    expect(plan.words).toEqual(labels);
    expect(plan.tokens.filter((t) => t.kind === "sign").map((t) => [t.sign.gloss, t.word])).toEqual(
      labels.map((label, i) => [label, i]),
    );
  });

  test("every signed word returns through the unified reader, with explicit choices for shared motions", async () => {
    const data = await Bun.file("src/render/right.glb").arrayBuffer();
    const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    const bind = Object.fromEntries(
      mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
    ) as Skeleton;
    for (const lang of ["lsm", "asl"] as const) {
      const vocabulary = new Set(supportedWords(lang));
      const signs = new Set(Object.values(languages[lang].words));
      expect(vocabulary.size).toBe(signs.size);
      for (const label of Object.keys(recordings[lang])) {
        const sign = signForGloss(lang, label)!;
        expect(vocabulary.has(sign.gloss), label).toBe(true);
        if (lang === "lsm" && label.includes(" ")) {
          const { tokens } = planPhrase(label, languages[lang]);
          expect(tokens, label).toHaveLength(1);
          expect(tokens[0]).toMatchObject({ kind: "sign", sign, word: 0, wordEnd: 1 });
        }
      }
      const held = getTemplateLandmarks(lang, "D")!;
      const isolated = createWordReader(bind, lang);
      for (let i = 0; i < 8; i++) isolated(held, i * 70);
      expect(isolated([], Infinity)).toEqual({ word: "", source: "" });
      const results: string[][] = [];
      const reader = createUnifiedReader(bind, lang, (choices) => results.push(choices.map((c) => c.text)));
      let time = 0;
      for (const sign of signs) {
        expect(vocabulary.has(sign.gloss), sign.gloss).toBe(true);
        expect(signForGloss(lang, sign.gloss)).toBe(sign);
        const steps = figureTimeline(bind, [{ kind: "sign", text: sign.gloss, sign }]);
        const end = duration(steps);
        results.length = 0;
        for (let t = steps[0]!.travel; t < end; t += 80) {
          const { hand, other } = sampleFigure(steps, t)!.state;
          const primary = projectHand(hand).map((p) => ({ ...p, x: -p.x }));
          const secondary = other.position.y > -0.25 ? projectHand(other) : [];
          const swap = secondary.length && t % 160;
          const left = swap ? secondary : primary;
          const right = swap ? primary : secondary;
          const { commit } = reader.step(left, right, true, time, figureBodyFrame());
          if (commit) results.push([commit.text]);
          time += 80;
        }
        const tail = reader.flush();
        if (tail) results.push([tail.text]);
        expect(results, sign.gloss).toHaveLength(1);
        expect(results[0], sign.gloss).toContain(sign.gloss);
        time += 600;
      }
    }
  }, 60000);

  test("shared head and shoulder body cues give exact Text-to-Sign and Sign-to-Text parity", async () => {
    const data = await Bun.file("src/render/right.glb").arrayBuffer();
    const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    const bind = Object.fromEntries(
      mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
    ) as Skeleton;

    // 1. Every canonical PLACES anchor maps identically on 3D figure and scaled 16:9 webcam PoseLandmarker.
    const fig = figureBodyFrame();
    const aspect = 720 / 1280;
    const scale = 0.68;
    const ox = 0.51;
    const oy = 0.59;
    const makePose = (mirrorCam = false, leftHandSigner = false) => {
      const cs = mirrorCam ? -1 : 1;
      const hs = cs * (leftHandSigner ? -1 : 1);
      const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
      const toCam = (v: { x: number; y: number }) => ({
        x: ox + cs * v.x * scale,
        y: (oy - v.y * scale) / aspect,
        z: 0,
        visibility: 0.99,
      });
      pose[0] = toCam(PLACES.nose);
      pose[2] = toCam({ x: -PLACES.eye.x, y: PLACES.eye.y });
      pose[5] = toCam(PLACES.eye);
      pose[7] = toCam({ x: -PLACES.ear.x, y: PLACES.ear.y });
      pose[8] = toCam(PLACES.ear);
      pose[9] = toCam({ x: 0.02, y: PLACES.mouth.y });
      pose[10] = toCam({ x: -0.02, y: PLACES.mouth.y });
      pose[11] = toCam({ x: 0.181, y: 0.115 });
      pose[12] = toCam({ x: -0.181, y: 0.115 });
      return {
        pose,
        body: bodyFrameFromPose(pose, aspect)!,
        toCam,
        toHand: (pts: Point3[]) => pts.map((p) => ({ x: ox + hs * p.x * scale, y: oy + p.y * scale, z: p.z * scale })),
      };
    };

    const { body: camBody, toCam } = makePose(false, false);
    for (const [place, vec] of Object.entries(PLACES)) {
      if (place === "rest") continue;
      const figRes = handInBodySpace({ x: vec.x, y: -vec.y }, fig);
      const camPt = toCam(vec);
      const camRes = handInBodySpace({ x: camPt.x, y: camPt.y * aspect }, camBody);
      expect(String(figRes.cue)).toBe(place);
      expect(String(camRes.cue)).toBe(place);
      expect(Math.abs(figRes.by - camRes.by)).toBeLessThan(0.02);
    }

    const track = createCameraTracker();
    const { pose, toHand: toCamera } = makePose();
    const upperBody = pose.slice(0, 13).map((p) => ({ ...p, y: p.y * aspect }));
    const father = languages.asl.words.father!;
    const steps = figureTimeline(bind, [{ kind: "sign", text: father.gloss, sign: father }]);
    const seated = createUnifiedReader(bind, "asl");
    const seen: string[] = [];
    for (let i = 0, t = steps[0]!.travel; t < duration(steps); i++, t += 80) {
      const { hand, other } = sampleFigure(steps, t)!.state;
      const active = toCamera(projectHand(hand));
      const lap = toCamera(projectHand(other)).map((p) => ({ ...p, x: 1 - p.x, y: p.y - 0.1 }));
      const { hands, body } = track(
        t,
        1,
        i >= 2 && i <= 4 ? undefined : upperBody,
        i % 2 ? [lap, active] : [active, lap],
      );
      expect(hands.map((h) => h.index)).toEqual([i % 2]);
      const step = seated.step(hands[0]!.points, [], false, t, body);
      if (step.commit) seen.push(step.commit.text);
    }
    const tail = seated.flush();
    if (tail) seen.push(tail.text);
    expect(seen).toEqual(["FATHER"]);
    expect(track(duration(steps) + 500, 1, undefined, []).body).toBeUndefined();

    // 2. Text-to-Sign motion timeline exposes canonical body cues.
    const holaSteps = figureTimeline(bind, [{ kind: "sign", text: "hola", sign: languages.lsm.words.hola! }]);
    expect(sampleFigure(holaSteps, 0)?.cue).toBe("temple");
    const eatSteps = figureTimeline(bind, [{ kind: "sign", text: "eat", sign: languages.asl.words.eat! }]);
    expect(sampleFigure(eatSteps, 0)?.cue).toBe("mouth");

    // 3. Body cues disambiguate identical hand trajectories placed at different head/chest zones in matchSequence.
    const flat = getTemplateLandmarks("asl", "B")!;
    const placeHandAt = (base: Point3[], target: { x: number; y: number }) => {
      const palm = base[9]!;
      const tip = base[8]!;
      const cx = (palm.x + tip.x) * 0.5;
      const cy = (palm.y + tip.y) * 0.5;
      return base.map((p) => ({ x: p.x - cx + target.x, y: p.y - cy + target.y, z: p.z }));
    };
    const atTemple = Array.from({ length: 8 }, (_, i) => ({
      time: i * 80,
      hands: [placeHandAt(flat, { x: PLACES.temple.x, y: -PLACES.temple.y + i * 0.004 })],
      body: fig,
    }));
    const atChest = Array.from({ length: 8 }, (_, i) => ({
      time: i * 80,
      hands: [placeHandAt(flat, { x: PLACES.chest.x, y: -PLACES.chest.y + i * 0.004 })],
      body: fig,
    }));
    const refDesc = describeSequence(atTemple);
    const seqModels = new Map([
      ["KNOW", [refDesc]],
      ["MY", [refDesc]],
    ]);
    // Without body cues, identical descriptors are ambiguous -> rejected.
    expect(matchSequence(atTemple, seqModels)).toBe("");
    // With canonical 3D sign body profiles, head vs chest resolves cleanly!
    const profiles = new Map([
      ["KNOW", signBodyProfile(bind, languages.asl.words.know!)],
      ["MY", signBodyProfile(bind, languages.asl.words.my!)],
    ]);
    expect(matchSequence(atTemple, seqModels, profiles)).toBe("KNOW");
    expect(matchSequence(atChest, seqModels, profiles)).toBe("MY");

    // 4. All expanded 3D-parity words (30 LSM + 27 ASL) recognize across right-hand, mirrored cam, and left-hand signers.
    for (const lang of ["lsm", "asl"] as const) {
      const signs = motionSigns(lang, true);
      expect(signs.length).toBeGreaterThanOrEqual(27);
      for (const sign of signs) {
        const raw = signStates(bind, sign).map((s) => projectHand(s.hand));
        const seq = Array.from({ length: 8 }, (_, i) => {
          const u = (i / 7) * (raw.length - 1);
          const lo = Math.floor(u),
            hi = Math.min(raw.length - 1, lo + 1),
            t = u - lo;
          return raw[lo]!.map((p, j) => ({
            x: p.x + (raw[hi]![j]!.x - p.x) * t,
            y: p.y + (raw[hi]![j]!.y - p.y) * t,
            z: p.z + (raw[hi]![j]!.z - p.z) * t,
          }));
        });
        for (const [mc, lh] of [
          [false, false],
          [true, false],
          [false, true],
        ] as const) {
          const reader = createWordReader(bind, lang);
          const { body, toHand } = makePose(mc, lh);
          const hits = seq.map((pts, i) => reader(toHand(pts), i * 95, [], body));
          hits.push(reader([], Infinity));
          const results = hits.filter((h) => h.word || h.choices);
          expect(results, sign.gloss).toHaveLength(1);
          if (sign.gloss === "MI" || sign.gloss === "NOSOTROS") {
            expect(results[0]!.word).toBe("");
            expect(results[0]!.choices).toEqual(sign.gloss === "MI" ? ["MI", "MÍO"] : ["NOSOTROS", "NUESTRO"]);
          } else expect(results[0]!.word, sign.gloss).toBe(sign.gloss);
        }
      }
    }

    // 5. In the unified reader, holding a hand on the forehead suppresses static letters AND resets any prior hold.
    const unified = createUnifiedReader(bind, "asl");
    const inSpace = placeHandAt(flat, { x: PLACES.space.x, y: -PLACES.space.y });
    const onForehead = placeHandAt(flat, { x: PLACES.forehead.x, y: -PLACES.forehead.y });
    // Hold B in neutral space for 200ms (< 350ms), then move to forehead for 300ms, then return to space at t=550ms.
    expect(unified.step(inSpace, [], false, 0, fig).commit).toBeUndefined();
    expect(unified.step(inSpace, [], false, 200, fig).commit).toBeUndefined();
    const headCommits: string[] = [];
    for (let t = 250; t <= 500; t += 75) {
      const step = unified.step(onForehead, [], false, t, fig);
      expect(step.bodyCue).toBe("forehead");
      if (step.commit) headCommits.push(step.commit.text);
    }
    expect(headCommits).toEqual([]);
    // Returning to B in space must start a fresh 350ms hold (not commit immediately from pre-head hold time).
    expect(unified.step(inSpace, [], false, 550, fig).commit).toBeUndefined();
    expect(unified.step(inSpace, [], false, 700, fig).commit).toBeUndefined();
    expect(unified.step(inSpace, [], false, 950, fig).commit).toEqual({ text: "B", kind: "letter" });

    const fist = getTemplateLandmarks("lsm", "A")!;
    const lowered = placeHandAt(fist, { x: -0.2, y: 0.11 });
    expect(unified.step(lowered, [], false, 1000, fig).commit).toBeUndefined();
    expect(unified.step([], [], false, 1600).commit).toBeUndefined();
    expect(unified.step([], [], false, 2300).commit).toEqual({ text: " ", kind: "space" });
    expect(unified.step([], [], false, 2600).commit).toBeUndefined();

    const byEar = placeHandAt(fist, { x: -0.13, y: -0.29 });
    for (const hand of [lowered, byEar]) {
      const reader = createUnifiedReader(bind, "lsm");
      for (let t = 0; t <= 480; t += 80) expect(reader.step(hand, [], false, t, fig).commit).toBeUndefined();
    }
  });
});
