import { expect, test } from "bun:test";
import type { JointName } from "../src/core/types";
import { wordReader, motionSigns } from "../src/reader/words";
import { planPhrase } from "../src/core/phrase";
import { MeshBasicMaterial, Raycaster, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FOREARM_LENGTH, SHOULDER, UPPER_ARM } from "../src/core/body";
import { clearBody } from "../src/core/biomechanics";
import { duration, sample, signStates, timeline } from "../src/core/timeline";
import { FOREARM, poseHand, thumbTarget, type Skeleton } from "../src/core/rig";
import { translate } from "../src/core/translate";
import { createForearm } from "../src/render/forearm";
import { figureTimeline, sampleFigure } from "../src/core/motion";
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
  expect(spelled("Ñandú, José 10 dos")).toEqual(
    [..."ÑANDU JOSE 10 2"].flatMap((c, i, all) => (c === "1" ? ["10"] : c === "0" && all[i - 1] === "1" ? [] : [c])),
  );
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
          if (reach > UPPER_ARM + FOREARM_LENGTH || reach < 0.09)
            misses.push(`${language.id} ${key} ${reach.toFixed(2)}m`);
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
  const authored = timeline(bind, translate("papá cama", languages.lsm));
  const steps = authored.map((step, i) => ({
    ...step,
    state: clearBody(step.state),
    torsoTurn: 0,
    headTurn: 0,
    startsSign: i === 0 || step.label !== authored[i - 1]!.label,
  }));
  const last = steps.at(-1)!;
  const start = duration(steps.slice(0, -1));
  const at = (t: number) => sampleFigure(steps, start + t * last.travel)!.state.hand;
  const { joints, position, rotation } = at(0.5);
  const tip = joints["index-finger-tip"].position
    .clone()
    .sub(joints.wrist.position)
    .applyQuaternion(rotation)
    .add(position);
  const signer = await model("src/render/signer.glb");
  const ray = new Raycaster(new Vector3(tip.x, tip.y, 1), new Vector3(0, 0, -1));
  for (const name of ["Face", "FemaleFace"]) {
    const surface = ray.intersectObject(signer.getObjectByName(name)!)[0]!;
    expect(tip.z - surface.point.z).toBeGreaterThan(0.01);
  }
  expect(at(0).position).toEqual(authored.at(-2)!.state.hand.position);
  expect(at(1).position).toEqual(authored.at(-1)!.state.hand.position);
});

test("overhead motions keep both arm lengths and avoid elbow flips", () => {
  for (const sign of [languages.lsm.words.cirugia!, languages.asl.words["red faced"]!]) {
    const steps = figureTimeline(bind, [{ kind: "sign", text: sign.gloss, sign }]);
    let time = 0;
    for (const step of steps) {
      let previous = sampleFigure(steps, time)!.state;
      for (let k = 1; k <= 16; k++) {
        const at = time + (step.travel * k) / 16;
        const current = sampleFigure(steps, at)!.state;
        for (const side of ["hand", "other"] as const) {
          const { elbow, position } = current[side];
          expect(elbow.distanceTo(SHOULDER)).toBeCloseTo(UPPER_ARM, 5);
          expect(elbow.distanceTo(position)).toBeCloseTo(FOREARM_LENGTH, 5);
          expect(elbow.distanceTo(previous[side].elbow)).toBeLessThan(0.1);
        }
        previous = current;
      }
      time += step.travel + step.hold;
    }
  }
});

test("a high-to-low transition follows the same arc even when its labels match", () => {
  const steps = figureTimeline(bind, translate("bombera bondadoso", languages.lsm));
  const next = steps.findIndex((step) => step.label === "BONDADOSO");
  expect(next).toBeGreaterThan(0);
  const start = duration(steps.slice(0, next));
  const renamed = steps.map((step) => ({ ...step, label: "same" }));
  let previous = sampleFigure(steps, start)!.state.hand;
  for (let i = 1; i <= 32; i++) {
    const time = start + (steps[next]!.travel * i) / 32;
    const current = sampleFigure(steps, time)!.state.hand;
    expect(current.elbow.distanceTo(previous.elbow)).toBeLessThan(0.09);
    expect(sampleFigure(renamed, time)!.state.hand.elbow).toEqual(current.elbow);
    previous = current;
  }
});

test("the wrist roll in LSM 10 keeps the elbow steady and the forearm straight", () => {
  const steps = figureTimeline(bind, translate("10", languages.lsm));
  const arm = createForearm(new MeshBasicMaterial());
  const vertices = arm.mesh.geometry.getAttribute("position");
  const point = new Vector3();
  let first: Vector3 | undefined;
  let radius = 0;
  const start = duration(steps.slice(0, 1));
  for (let i = 0; i <= 12; i++) {
    const time = start + (steps[1]!.travel * i) / 12;
    const { position, rotation, elbow } = sampleFigure(steps, time)!.state.hand;
    const along = FOREARM.clone().applyQuaternion(rotation);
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
  const steps = figureTimeline(bind, translate("pájaro", languages.lsm));
  const original = steps[0]!.state.hand.position.clone();
  const { position, rotation } = sampleFigure(steps, 0)!.state.hand;
  const ray = new Raycaster(new Vector3(position.x, position.y, 1), new Vector3(0, 0, -1));
  const face = (await model("src/render/signer.glb")).getObjectByName("Face")!;
  expect(position.z - ray.intersectObject(face)[0]!.point.z).toBeGreaterThan(0.018);
  expect(rotation.angleTo(steps[0]!.state.hand.rotation)).toBeLessThan(1e-6);
  expect(steps[0]!.state.hand.position).toEqual(original);
});

test("TEATRO leaves room for the wrist in front of the lower torso", async () => {
  const steps = figureTimeline(bind, translate("teatro", languages.lsm));
  const { position } = sampleFigure(steps, 0)!.state.hand;
  const ray = new Raycaster(new Vector3(position.x, position.y, 1), new Vector3(0, 0, -1));
  const shirt = (await model("src/render/signer.glb")).getObjectByName("Jersey")!;
  expect(position.z - ray.intersectObject(shirt)[0]!.point.z).toBeGreaterThan(0.028);
});

test("TORO keeps its mirrored hands together through the turn", () => {
  const steps = figureTimeline(bind, translate("toro", languages.lsm));
  let time = duration(steps.slice(0, 1));
  for (const step of steps.slice(1)) {
    const { hand, other } = sampleFigure(steps, time + step.travel / 2)!.state;
    expect(hand.position).toEqual(other.position);
    time += step.travel + step.hold;
  }
});

test("both hand meshes meet the arm through the sharp wrist bend in LSM Q", async () => {
  const steps = figureTimeline(bind, translate("q", languages.lsm));
  const { joints, position, rotation, elbow } = sampleFigure(steps, 0)!.state.hand;
  const arm = createForearm(new MeshBasicMaterial());
  const along = FOREARM.clone().applyQuaternion(rotation);
  const tilt = arm.update(position, along, elbow, rotation, true);
  const vertices = arm.mesh.geometry.getAttribute("position");
  const rim = Array.from({ length: 32 }, (_, i) => new Vector3().fromBufferAttribute(vertices, i));
  for (const path of ["src/render/right.glb", "src/render/right-lite.glb"]) {
    const scene = await model(path);
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    for (const bone of mesh.skeleton.bones) {
      const joint = joints[bone.name as keyof Skeleton];
      bone.position.copy(joint.position);
      bone.quaternion.copy(joint.quaternion);
      if (bone.name === "wrist") bone.quaternion.premultiply(tilt);
    }
    scene.updateMatrixWorld(true);
    const skin = mesh.geometry.getAttribute("position");
    const unmatched = new Set(rim);
    for (let i = 0; i < skin.count; i++) {
      if (Math.abs(skin.getY(i) - bind.wrist.position.y) > 1e-6) continue;
      const p = mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(skin, i));
      p.sub(bind.wrist.position).applyQuaternion(rotation).add(position);
      for (const v of unmatched) if (v.distanceTo(p) < 1e-6) unmatched.delete(v);
    }
    expect(unmatched.size).toBe(0);
  }
});

test("ASL EAT keeps the thumb against both fingertip pads through the stroke", () => {
  const steps = figureTimeline(bind, translate("eat", languages.asl));
  for (const t of [0, 0.5, 1]) {
    const { joints } = sampleFigure(steps, t * duration(steps))!.state.hand;
    for (const finger of ["index-finger-tip", "middle-finger-tip"] as const) {
      const gap = joints["thumb-tip"].position.distanceTo(joints[finger].position);
      expect(gap).toBeGreaterThan(0.015);
      expect(gap).toBeLessThan(0.018);
    }
  }
});

test("R crosses the index and middle fingers with room for both pads", () => {
  const steps = figureTimeline(bind, translate("r", languages.lsm));
  const { joints } = sampleFigure(steps, 0)!.state.hand;
  const a = joints["index-finger-phalanx-intermediate"].position;
  const b = joints["middle-finger-phalanx-intermediate"].position;
  expect(joints["index-finger-tip"].position.z).toBeGreaterThan(joints["middle-finger-tip"].position.z);
  expect(a.x - b.x).toBeGreaterThan(0.019);
});

test("the middle finger unfolds away from the palm during ESTUFA without shrinking", () => {
  const steps = figureTimeline(bind, translate("estufa", languages.lsm));
  const time = duration(steps.slice(0, 3)) + (steps[3]!.travel * 3) / 8;
  const { joints } = sampleFigure(steps, time)!.state.hand;
  const tip = joints["middle-finger-tip"].position;
  const distal = joints["middle-finger-phalanx-distal"].position;
  expect(tip.x).toBeLessThan(0);
  const length = bind["middle-finger-tip"].position.distanceTo(bind["middle-finger-phalanx-distal"].position);
  expect(tip.distanceTo(distal)).toBeCloseTo(length, 6);
});

test("phrase plans use complete signs, keeping negation and marking tense once", () => {
  const examples = {
    lsm: {
      "buenos días": "BUENOS DÍAS",
      "la semana pasada yo comí pizza": "SEMANA PASADA YO COMER PIZZA",
      "¿cómo estás?": "TÚ CÓMO ESTAR",
      "como estas": "TÚ CÓMO ESTAR",
      "como pizza": "YO COMER PIZZA",
      "¿me puedes ayudar?": "TÚ PODER AYUDAR YO",
      "¿puedes ayudarme?": "TÚ PODER AYUDAR YO",
      "ayúdame por favor": "AYUDAR YO FAVOR",
      "a mí no me gusta la pizza": "YO NO GUSTAR PIZZA",
      "mañana iré a la escuela": "YO MAÑANA IR ESCUELA",
      "mi perrito es grande": "MI PERRO GRANDE",
      "una gatota": "GATO GRANDE",
      "dame agua": "DAR YO AGUA",
      "¿dónde está el baño?": "DÓNDE ESTAR BAÑO",
      perrito: "PERRO PEQUEÑO",
      "las gatitas": "GATO PEQUEÑO PLURAL",
      "yo corrí ayer": "YO CORRER AYER",
      "mañana comeré pizza": "YO MAÑANA COMER PIZZA",
      "mañana comere pizza": "YO MAÑANA COMER PIZZA",
      "no comí pizza ayer": "YO NO COMER PIZZA AYER",
      "estoy estudiando": "YO ESTUDIAR",
      "he comido": "YO COMER PASADO",
      "voy a correr": "YO CORRER FUTURO",
      "ayer caminamos. Trabajaré": "NOSOTROS AYER CAMINAR YO TRABAJAR FUTURO",
      "tú viste un perro ayer": "TÚ VER PERRO AYER",
    },
    asl: {
      "Thank you": "THANKS",
      "I have two dogs": "ME HAVE 2 DOG",
      "I have 2 dogs": "ME HAVE 2 DOG",
      "Where is the bathroom?": "WHERE BATHROOM",
      "Can you help me please?": "CAN YOU HELP ME PLEASE",
      "I went to school yesterday": "YESTERDAY ME GO SCHOOL",
      "I am not hungry": "ME NOT HUNGRY",
      "I need to drink water": "ME NEED DRINK WATER",
      "I ran yesterday": "YESTERDAY ME RUN",
      "I’ll eat pizza tomorrow": "TOMORROW ME EAT PIZZA",
      "I am not going to run tomorrow": "TOMORROW ME NOT RUN",
      "I didn't eat pizza": "PAST ME NOT EAT PIZZA",
      "I want a little dog": "ME WANT SMALL DOG",
      "I want to eat pizza": "ME WANT EAT PIZZA",
      "Will I run tomorrow?": "TOMORROW ME RUN",
    },
  };
  for (const [id, phrases] of Object.entries(examples)) {
    for (const [input, gloss] of Object.entries(phrases)) {
      const { tokens } = planPhrase(input, languages[id as keyof typeof languages]);
      expect(
        tokens.flatMap((t) => (t.kind === "sign" ? [t.sign.gloss] : t.kind === "pause" ? [] : ["?"])).join(" "),
        input,
      ).toBe(gloss);
    }
  }
});

test("context distinguishes nouns, preserves names, and aligns fingerspelling with the word strip", () => {
  for (const [input, result] of Object.entries({
    "me llamo Ana": "mi nombre Ana",
    "un tomate": "tomate",
    "un tomatillo": "un tomatillo",
    "hoy trabajo": "yo hoy trabajar",
    "mi trabajo": "mi trabajo",
    "necesito ayuda": "yo necesitar ayuda",
    "el vino": "vino",
    "él vino ayer": "él venir ayer",
    "bonito mosquito": "bonito mosquito",
    "ayer traduje un libro": "yo ayer traducir libro",
    "un perrito de José": "perro pequeño de José",
  })) {
    const { words, tokens } = planPhrase(input, languages.lsm);
    expect(words.join(" "), input).toBe(result);
    expect(timeline(bind, tokens).at(-1)?.word).toBe(words.length - 1);
  }
});

test("introductions fingerspell names even when a sign shares the spelling", () => {
  for (const [language, input, name] of [
    [languages.lsm, "Me llamo Rosa", "ROSA"],
    [languages.asl, "My name is Will", "WILL"],
  ] as const) {
    const { tokens } = planPhrase(input, language);
    const signs = tokens.flatMap((t) => (t.kind === "sign" ? [t.sign.gloss] : []));
    expect(signs.slice(2)).toEqual([...name]);
  }
});

test("a condition never signs the affirmative even though dictionary lookup folds accents", () => {
  const first = (text: string) => planPhrase(text, languages.lsm).tokens[0];
  expect(first("sí quiero")).toMatchObject({ kind: "sign", sign: { gloss: "SÍ" } });
  expect(first("si quiero")).toMatchObject({ kind: "sign", sign: { gloss: "S" } });
});

test("dictionary buttons still play their own signs, including isolated letters", () => {
  for (const language of Object.values(languages)) {
    for (const sign of new Set([...Object.values(language.letters), ...Object.values(language.words)])) {
      const { tokens } = planPhrase(sign, language);
      expect(tokens.length === 1 && tokens[0]?.kind === "sign" && tokens[0].sign, sign.gloss).toBe(sign);
    }
  }
});

test("isolated words round-trip through the signer at different speeds, rolls and handedness", () => {
  const names = hand.bones
    .map((bone) => bone.name as JointName)
    .filter((name) => name === "thumb-metacarpal" || !name.endsWith("-metacarpal"));
  for (const id of ["asl", "lsm"] as const) {
    const read = wordReader(bind, id);
    let clock = 0;
    const words = motionSigns(id);
    for (const sign of [...words, languages[id].letters.z!, languages[id].letters.b!]) {
      const expected = words.includes(sign) ? sign.gloss : "";
      const steps = timeline(bind, planPhrase(sign.gloss, languages[id]).tokens);
      for (const left of [false, true]) {
        const angle = left ? 0.37 : -0.41;
        let result = "";
        const circle = sign.gloss === "SORRY" || sign.gloss === "PLEASE";
        const firstLap = circle ? duration(steps.slice(0, 5)) : Infinity;
        const interval = left ? 60 : 120;
        for (let t = 320; t < duration(steps); t += interval) {
          const { joints, rotation, position } = sample(steps, t)!.state.hand;
          const points = names.map((name) => {
            const p = joints[name].position.clone().sub(joints.wrist.position).applyQuaternion(rotation).add(position);
            const x = p.x * Math.cos(angle) + p.y * Math.sin(angle);
            const y = p.x * Math.sin(angle) - p.y * Math.cos(angle);
            return { x: 0.5 + (left ? -x : x), y: 0.4 + y, z: -p.z };
          });
          result += read(points, clock);
          if (t >= firstLap && t - interval < firstLap) expect(result).toBe(expected);
          clock += 100;
        }
        expect(result).toBe(expected);
        clock += 400;
        read([], clock);
      }
    }
  }
});

test("planned word spans carry over to a phrase sign and a composite number in the next clause", () => {
  const { words, tokens } = planPhrase("Hello! I love you. 42", languages.asl);
  expect(words).toHaveLength(5);
  expect(tokens.flatMap((t) => (t.kind === "sign" ? [[t.sign.gloss, t.word, t.wordEnd]] : []))).toEqual([
    ["HELLO", 0, 0],
    ["I LOVE YOU", 1, 3],
    ["40", 4, 4],
    ["2", 4, 4],
  ]);
});

test("everyday English signs without fingerspelling", () => {
  const signed = (text: string) =>
    planPhrase(text, languages.asl).tokens.flatMap((t) =>
      t.kind === "sign" ? [t.sign.gloss] : t.kind === "unknown" ? ["?"] : [],
    );
  expect(signed("I don't understand")).toEqual(["ME", "NOT UNDERSTAND"]);
  expect(signed("I am learning sign language")).toEqual(["ME", "LEARN", "SIGN LANGUAGE"]);
  expect(signed("I'd like a sandwich")).toEqual(["ME", "WANT", "SANDWICH"]);
  expect(signed("two cups of coffee")).toEqual(["2", "CUP", "COFFEE"]);
  expect(signed("sign language Xu")).toEqual(["SIGN LANGUAGE", "X", "U"]);
  expect(signed("good morning everyone")).toEqual(["GOOD", "MORNING", "ALL"]);
});
