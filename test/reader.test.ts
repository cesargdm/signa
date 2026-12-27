import { expect, test } from "bun:test";
import { Euler, Vector3 } from "three";
import poses from "../src/reader/poses.json";
import { recognize, spelling } from "../src/reader/recognize";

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
