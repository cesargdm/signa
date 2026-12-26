import { expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { FOREARM_LENGTH, SHOULDER, UPPER_ARM } from "../src/core/body";
import { signStates } from "../src/core/timeline";
import { poseHand, thumbTarget, type Skeleton } from "../src/core/rig";
import { translate } from "../src/core/translate";
import { languages } from "../src/languages";

const glb = await Bun.file("node_modules/@webxr-input-profiles/assets/dist/profiles/generic-hand/right.glb").arrayBuffer();
const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, new DataView(glb).getUint32(12, true))));
const bind = Object.fromEntries(
  json.nodes
    .filter((n: any) => n.translation)
    .map((n: any) => [n.name, { position: new Vector3(...n.translation), quaternion: new Quaternion(...n.rotation) }]),
) as Skeleton;

const spelled = (text: string) =>
  translate(text, languages.lsm).map((t) => (t.kind === "sign" ? t.sign.gloss : t.kind === "pause" ? " " : "?"));

test("text keeps ñ, drops accents, prefers word signs", () => {
  expect(spelled("Niño, José 10 dos")).toEqual([..."NIÑO JOSE 10 2"].flatMap((c, i, all) => (c === "1" ? ["10"] : c === "0" && all[i - 1] === "1" ? [] : [c])));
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
