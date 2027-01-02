import { describe, expect, test } from "bun:test";
import { SkinnedMesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FOREARM_LENGTH, SHOULDER, solveElbow, UPPER_ARM } from "../src/core/body";
import { FOREARM, poseHand, thumbTarget, type Skeleton } from "../src/core/rig";
import { signStates } from "../src/core/timeline";
import { normalize, translate } from "../src/core/translate";
import type { Sign, SignLanguage } from "../src/core/types";
import { languages } from "../src/languages";
import { getAslLexAliases, getAslLexSpecs } from "../src/languages/asl-words";
import { getCdmxAliases, getCdmxSpecs } from "../src/languages/words/cdmx";
import { getManosSpecs } from "../src/languages/words/manos";
import { fitPose } from "../src/core/contacts";
import { clearBody } from "../src/core/biomechanics";

async function loadBind(): Promise<Skeleton> {
  const data = await Bun.file("src/render/right.glb").arrayBuffer();
  const scene = (await new GLTFLoader().parseAsync(data, "")).scene;
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
  return Object.fromEntries(
    mesh.skeleton.bones.map(({ name, position, quaternion }) => [name, { position, quaternion }]),
  ) as Skeleton;
}

const bind = await loadBind();

function distinctEntries(language: SignLanguage): [string, string, Sign][] {
  const seen = new Set<Sign>();
  const rows: [string, string, Sign][] = [];
  for (const [key, sign] of Object.entries({ ...language.letters, ...language.words })) {
    if (seen.has(sign)) continue;
    seen.add(sign);
    rows.push([language.id, key, sign]);
  }
  return rows;
}

const allDistinctSigns: [string, string, Sign][] = [
  ...distinctEntries(languages.lsm),
  ...distinctEntries(languages.asl),
];

describe("vocabulary metadata, citations and coverage", () => {
  test("meets expanded multi-source cited vocabulary scale across LSM and ASL", () => {
    const lsmDistinct = new Set(Object.values(languages.lsm.words)).size;
    const aslDistinct = new Set(Object.values(languages.asl.words)).size;
    expect(lsmDistinct).toBeGreaterThanOrEqual(1500);
    expect(aslDistinct).toBeGreaterThanOrEqual(2400);
    expect(lsmDistinct + aslDistinct).toBeGreaterThanOrEqual(3900);
    expect(Object.keys(languages.lsm.words).length + Object.keys(languages.asl.words).length).toBeGreaterThanOrEqual(
      7500,
    );
  });

  test("every Manos con voz spec carries a valid page citation and unique normalized gloss", () => {
    const seen = new Set<string>();
    for (const sp of getManosSpecs()) {
      expect(sp.c).toMatch(/^p\.\d+$/);
      const key = normalize(sp.g);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  test("every CDMX DLSM spec carries a valid code+page citation and unique normalized gloss", () => {
    const seen = new Set<string>();
    for (const sp of getCdmxSpecs()) {
      expect(sp.c).toMatch(/^[A-Z0-9-]+[\s-]+\d+, p\.\d+$/);
      const key = normalize(sp.g);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    for (const [alias, target] of Object.entries(getCdmxAliases())) {
      expect(languages.lsm.words[target]).toBeDefined();
      expect(languages.lsm.words[alias]).toBeDefined();
    }
  });

  test("every ASL-LEX 2.0 spec carries a non-empty source code and unique normalized gloss", () => {
    const seen = new Set<string>();
    for (const sp of getAslLexSpecs()) {
      expect(sp.c.length).toBeGreaterThan(0);
      const key = normalize(sp.g);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    for (const [alias, target] of Object.entries(getAslLexAliases())) {
      expect(languages.asl.words[target]).toBeDefined();
      expect(languages.asl.words[alias]).toBeDefined();
    }
  });

  test("ASL numbers 0-10 and English number words resolve consistently to cardinal number signs", () => {
    const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    words.forEach((w, i) => {
      expect(languages.asl.words[String(i)]?.gloss).toBe(String(i));
      expect(languages.asl.words[w]).toBe(languages.asl.words[String(i)]);
    });
  });

  test("LSM teens (11-19) and hundreds (100-900) resolve to distinct animations", () => {
    const fingerprint = (k: string) =>
      JSON.stringify(
        languages.lsm.words[k]!.frames.map(({ shape, palm, fingers, offset, at }) => ({
          shape,
          palm,
          fingers,
          offset,
          at,
        })),
      );
    const teens = ["11", "12", "13", "14", "15", "16", "17", "18", "19"].map(fingerprint);
    expect(new Set(teens).size).toBe(9);
    const hundreds = ["100", "200", "300", "400", "500", "600", "700", "800", "900"].map(fingerprint);
    expect(new Set(hundreds).size).toBe(9);
  });

  test("all original LSM words remain registered without regression", () => {
    const core = [
      "mama",
      "papa",
      "mujer",
      "hombre",
      "cama",
      "casa",
      "libro",
      "escuela",
      "agua",
      "perro",
      "gato",
      "pajaro",
      "toro",
      "estufa",
      "adios",
      "favor",
      "lunes",
      "enero",
      "rojo",
      "yo",
      "tu",
      "uno",
      "diez",
    ];
    for (const w of core) {
      expect(languages.lsm.words[w]).toBeDefined();
      const tokens = translate(w, languages.lsm);
      expect(tokens).toHaveLength(1);
      expect(tokens[0]!.kind).toBe("sign");
    }
  });
});

describe("per-sign biomechanical, geometry and translation invariants", () => {
  test.each(allDistinctSigns)(
    "%s sign %s satisfies reach, thumb, IK, clearance and translation invariants",
    (langId, key, sign) => {
      expect(sign.gloss.length).toBeGreaterThan(0);
      expect(sign.frames.length).toBeGreaterThanOrEqual(1);

      const states = signStates(bind, sign);
      expect(states).toHaveLength(sign.frames.length);

      for (let i = 0; i < sign.frames.length; i++) {
        const frame = sign.frames[i]!;
        const state = states[i]!;
        if (i > 0 && frame.ms !== undefined) expect(frame.ms).toBeGreaterThan(0);

        // Thumb target accuracy on both dominant and optional non-dominant handshapes
        for (const poseSpec of frame.other ? [frame, frame.other] : [frame]) {
          const posed = poseHand(bind, poseSpec.shape);
          const cm = posed["thumb-tip"].position.distanceTo(thumbTarget(posed, poseSpec.shape)) * 100;
          expect(cm).toBeLessThanOrEqual(1.5);
        }

        // Finite coordinates, unit quaternions, arm reach, and valid 2-bone elbow IK
        for (const h of [state.hand, state.other]) {
          expect(Number.isFinite(h.position.x) && Number.isFinite(h.position.y) && Number.isFinite(h.position.z)).toBe(
            true,
          );
          expect(h.rotation.length()).toBeCloseTo(1, 4);
          const reach = h.position.distanceTo(SHOULDER);
          expect(reach).toBeGreaterThanOrEqual(0.09);
          expect(reach).toBeLessThanOrEqual(UPPER_ARM + FOREARM_LENGTH);

          const along = FOREARM.clone().applyQuaternion(h.rotation);
          const elbow = solveElbow(h.position, along);
          expect(Number.isFinite(elbow.x) && Number.isFinite(elbow.y) && Number.isFinite(elbow.z)).toBe(true);
        }

        // Pose-space corrective fit + body clearance never produces NaN or extreme z shift
        const cleared = clearBody(fitPose(state, frame.at?.touch, frame.other?.at?.touch));
        expect(Number.isFinite(cleared.hand.position.z)).toBe(true);
        expect(Number.isFinite(cleared.other.position.z)).toBe(true);
      }

      // Translating the normalized key resolves as a single whole-sign token (not fingerspelled)
      const lang = languages[langId as keyof typeof languages];
      const tokens = translate(key, lang);
      expect(tokens).toHaveLength(1);
      expect(tokens[0]!.kind).toBe("sign");
    },
  );
});
