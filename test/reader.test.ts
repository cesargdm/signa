import { expect, test } from "bun:test";
import { Euler, Vector3 } from "three";
import { recognize, spelling } from "../src/reader/recognize";

test("a held letter writes once, ignores flicker, and repeats after a release", () => {
  const read = spelling();
  const frames = [..."AAAAXAAAA-AAA----AAAAABBBB"];
  const text = frames.map((c, i) => read(c === "-" ? "" : c, i * 100)).join("");
  expect(text).toBe("AAB");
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
