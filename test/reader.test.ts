import { expect, test } from "bun:test";
import { spelling } from "../src/reader/recognize";

test("a held letter writes once, ignores flicker, and repeats after a release", () => {
  const read = spelling();
  const frames = [..."AAAAXAAAA-AAA----AAAAABBBB"];
  const text = frames.map((c, i) => read(c === "-" ? "" : c, i * 100)).join("");
  expect(text).toBe("AAB");
});
