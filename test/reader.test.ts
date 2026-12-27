import { describe, expect, test } from "bun:test";
import { Euler, Vector3 } from "three";
import { analyzeHand, type Point3 } from "../src/reader/features";
import { describeSequence, matchSequence } from "../src/reader/sequence";
import poses from "../src/reader/poses.json";
import templates from "../src/reader/templates.json";
import {
  analyzeAndRecognize,
  createMotionTracker,
  createSmoothSpeller,
  getTemplateLandmarks,
  recognize,
  spelling,
  supportedSymbols,
} from "../src/reader/recognize";

test("two-hand recognition handles a mirrored, tilted, faster performance but rejects ambiguity", () => {
  const left = getTemplateLandmarks("asl", "letters", "A")!;
  const right = getTemplateLandmarks("asl", "letters", "L")!;
  const frames = Array.from({ length: 12 }, (_, i) => ({
    time: 80 * i,
    hands: [left, right.map(p => ({ ...p, x: p.x + 0.4, y: p.y + i * 0.01 }))],
  }));
  const reference = describeSequence(frames);
  const models = new Map([["pair", [reference]]]);
  const input = frames.map(({ time, hands }) => ({
    time: time * 0.7,
    hands: [...hands].reverse().map(hand => hand.map(({ x, y, z }) => ({
      x: 1 - x * Math.cos(0.2) - y * Math.sin(0.2),
      y: y * Math.cos(0.2) - x * Math.sin(0.2),
      z,
    }))),
  }));
  expect(matchSequence(input, models)).toBe("pair");
  expect(matchSequence(input.map(f => ({ ...f, hands: f.hands.slice(1) })), models)).toBe("");
  models.set("other", [reference]);
  expect(matchSequence(input, models)).toBe("");
});

test("a delayed change in handshape still distinguishes a movement from a held pose", () => {
  const fist = getTemplateLandmarks("asl", "letters", "A")!;
  const flat = getTemplateLandmarks("asl", "letters", "B")!;
  const openAfter = (delay: number) => Array.from({ length: 24 }, (_, i) => ({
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
  expect(recognize(Array.from({ length: 20 }, () => ({ x: 0, y: 0, z: 0 })), false, "asl")).toBe("");
  // All landmarks collapsed to a single point -> division by zero -> non-finite -> rejected
  expect(recognize(Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })), false, "lsm")).toBe("");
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
    [0, 0, 0], [33, -23, 1], [54, -47, -3], [74, -57, -11], [90, -69, -19],
    [24, -96, -2], [23, -137, -19], [43, -143, -31], [63, -137, -39],
    [14, -93, -13], [11, -141, -31], [37, -145, -41], [60, -135, -47],
    [5, -84, -26], [2, -131, -43], [27, -138, -51], [48, -133, -54],
    [-3, -70, -39], [-4, -104, -54], [12, -116, -61], [30, -120, -66],
  ];
  for (const left of [true, false]) {
    for (const roll of [-30, -15, 0, 15, 30, 90]) {
      const rotation = new Euler(Math.PI / 15, 0, roll * Math.PI / 180);
      const points = hand.map(coords => {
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
    const bPts = getTemplateLandmarks("lsm", "letters", "B")!;
    const b = analyzeHand(bPts)!;
    expect(b.fingers.index.state).toBe("extended");
    expect(b.fingers.middle.state).toBe("extended");
    expect(b.fingers.ring.state).toBe("extended");
    expect(b.fingers.pinky.state).toBe("extended");
    expect(b.orientation.pointingDir).toBe("up");

    const sPts = getTemplateLandmarks("asl", "letters", "S")!;
    const s = analyzeHand(sPts)!;
    expect(s.fingers.index.state).toBe("curled");
    expect(s.fingers.middle.state).toBe("curled");
    expect(s.fingers.ring.state).toBe("curled");
    expect(s.fingers.pinky.state).toBe("curled");

    const vPts = getTemplateLandmarks("asl", "letters", "V")!;
    const uPts = getTemplateLandmarks("asl", "letters", "U")!;
    const rPts = getTemplateLandmarks("asl", "letters", "R")!;
    const v = analyzeHand(vPts)!;
    const u = analyzeHand(uPts)!;
    const r = analyzeHand(rPts)!;
    expect(v.spreads.indexMiddle).toBeGreaterThan(u.spreads.indexMiddle);
    expect(r.spreads.indexCrossMiddle).toBeLessThan(u.spreads.indexCrossMiddle);

    const mPts = getTemplateLandmarks("lsm", "letters", "M")!;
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
        const syms = supportedSymbols(lang, mode).filter((s) => mode === "numbers" || !motionOnly.has(s));
        expect(syms.length).toBeGreaterThanOrEqual(9);
        for (const s of syms) {
          const pts = getTemplateLandmarks(lang, mode, s)!;
          // Clean + swapped MediaPipe handedness + mirrored & tilted camera
          expect(analyzeAndRecognize(pts, false, lang, mode).label).toBe(s);
          expect(analyzeAndRecognize(pts, true, lang, mode).label).toBe(s);
          expect(analyzeAndRecognize(perturb(pts, 12, -10, true), false, lang, mode).label).toBe(s);
        }
      }
    }
  });

  test("a steady letter survives small camera drift while the hand settles", () => {
    const pose = getTemplateLandmarks("asl", "letters", "C")!;
    const width = analyzeHand(pose)!.palmWidth;
    const tracker = createMotionTracker("asl");
    const speller = createSmoothSpeller();
    let text = "";
    for (let i = 0; i < 14; i++) {
      const pts = pose.map(p => ({ ...p, x: p.x + width * 0.04 * i }));
      const rec = analyzeAndRecognize(pts, false, "asl", "letters");
      const motion = tracker.push(pts, rec.analysis, i * 60);
      text += speller.step(rec.label, true, i * 60, motion.letter, motion.moving).commit;
    }
    expect(text).toBe("C");
  });

  test("detects dynamic motion letters Z, J, Ñ and LSM K without false triggers", () => {
    const shift = (pts: Point3[], dx: number, dy: number): Point3[] =>
      pts.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));

    // Z trajectory with extended index (1 / D-like shape)
    const zBase = getTemplateLandmarks("asl", "letters", "Z")!;
    const zTracker = createMotionTracker("asl");
    const zPath: [number, number][] = [
      [-0.08, -0.05], [-0.02, -0.05], [0.06, -0.05], [0.1, -0.05],
      [0.04, 0.0], [-0.04, 0.05], [-0.08, 0.08],
      [-0.02, 0.08], [0.05, 0.08], [0.1, 0.08],
    ];
    let zHit = "";
    zPath.forEach(([dx, dy], i) => {
      const pts = shift(zBase, dx, dy);
      const res = zTracker.push(pts, analyzeHand(pts), i * 80);
      if (res.letter) zHit = res.letter;
    });
    expect(zHit).toBe("Z");

    // J trajectory with extended pinky (I shape sweeping down and curving)
    const jBase = getTemplateLandmarks("lsm", "letters", "I")!;
    const jTracker = createMotionTracker("lsm");
    const jPath: [number, number][] = [
      [0, -0.06], [0, -0.02], [0, 0.03], [0, 0.08], [-0.03, 0.11], [-0.07, 0.1], [-0.1, 0.06],
    ];
    let jHit = "";
    jPath.forEach(([dx, dy], i) => {
      const pts = shift(jBase, dx, dy);
      const res = jTracker.push(pts, analyzeHand(pts), i * 80);
      if (res.letter) jHit = res.letter;
    });
    expect(jHit).toBe("J");

    // LSM Ñ trajectory (downward N oscillating horizontally)
    const nBase = getTemplateLandmarks("lsm", "letters", "N")!;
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
    const kBase = getTemplateLandmarks("lsm", "letters", "K")!;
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
    const fistBase = getTemplateLandmarks("asl", "letters", "S")!;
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
    const jBase = getTemplateLandmarks("lsm", "letters", "I")!;
    const shift = (dx: number, dy: number): Point3[] => jBase.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));
    const tracker = createMotionTracker("lsm");
    const speller = createSmoothSpeller(350);
    // Replay J sweep at 100ms intervals (>350ms total), then hold final pose for 500ms
    const frames: [number, number][] = [
      [0, -0.06], [0, -0.02], [0, 0.03], [0, 0.08], [-0.03, 0.11], [-0.07, 0.1], [-0.1, 0.06],
      [-0.1, 0.06], [-0.1, 0.06], [-0.1, 0.06], [-0.1, 0.06], [-0.1, 0.06],
    ];
    let emitted = "";
    frames.forEach(([dx, dy], i) => {
      const t = i * 100;
      const pts = shift(dx, dy);
      const rec = analyzeAndRecognize(pts, false, "lsm", "letters");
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
      const rec = pts ? analyzeAndRecognize(pts, false, "lsm", "letters") : undefined;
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
