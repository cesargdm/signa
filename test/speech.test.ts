import { expect, test } from "bun:test";
import { listen } from "../src/speech";

test("listening survives silence and gives up on a real error", () => {
  let starts = 0;
  let session!: { onerror(e: { error: string }): void; onend(): void };
  Object.assign(globalThis, {
    SpeechRecognition: class {
      constructor() {
        session = this as never;
      }
      start() {
        starts++;
      }
      abort() {}
    },
  });
  const stopped: (string | undefined)[] = [];
  listen("es-MX", { heard() {}, stopped: (error) => stopped.push(error) });

  session.onerror({ error: "no-speech" });
  session.onend();
  expect(starts).toBe(2);

  session.onerror({ error: "not-allowed" });
  session.onend();
  expect([starts, stopped]).toEqual([2, ["not-allowed"]]);
});

test("falls back to on-device recognition when the browser has no speech service", async () => {
  const starts: boolean[] = [];
  class Speech {
    static available = async () => "downloadable";
    static install = async () => true;
    processLocally = false;
    onerror!: (event: { error: string }) => void;
    onend!: () => void;
    start() {
      starts.push(this.processLocally);
      if (this.processLocally) return;
      queueMicrotask(() => (this.onerror({ error: "network" }), this.onend()));
    }
    abort() {
      this.onend();
    }
  }
  Object.assign(globalThis, { SpeechRecognition: Speech });
  const stopped: (string | undefined)[] = [];
  const stop = listen("es-MX", { heard: () => {}, stopped: (error) => stopped.push(error) });
  await Bun.sleep(1);
  stop();
  expect(starts).toEqual([false, true]);
  expect(stopped).toEqual([undefined]);
});

test("asks for another tap when downloading the language pack needs one", async () => {
  let installs = 0;
  let starts = 0;
  class Speech {
    static available = async () => "downloadable";
    static install = async () => {
      if (++installs === 1) throw new DOMException("", "NotAllowedError");
      return true;
    };
    processLocally = false;
    onerror!: (event: { error: string }) => void;
    onend!: () => void;
    start() {
      starts++;
      if (!this.processLocally) queueMicrotask(() => (this.onerror({ error: "network" }), this.onend()));
    }
    abort() {}
  }
  Object.assign(globalThis, { SpeechRecognition: Speech });
  const stopped: (string | undefined)[] = [];
  const on = { heard: () => {}, stopped: (error?: string) => stopped.push(error) };

  listen("es-MX", on);
  await Bun.sleep(1);
  expect([starts, stopped]).toEqual([1, ["tap"]]);
  listen("es-MX", on);
  await Bun.sleep(1);
  expect([starts, installs]).toEqual([2, 2]);
});

test("gives up on a recognizer that hears speech and writes nothing, or ends as soon as it starts", async () => {
  let ends = false;
  class Speech {
    static available = async () => "unavailable";
    processLocally = false;
    onspeechstart!: () => void;
    onend!: () => void;
    start() {
      queueMicrotask(() => (ends ? this.onend() : this.onspeechstart()));
    }
    abort() {
      this.onend();
    }
  }
  Object.assign(globalThis, { SpeechRecognition: Speech });
  const stopped: (string | undefined)[] = [];
  const on = { heard: () => {}, stopped: (error?: string) => stopped.push(error) };

  listen("es-MX", on, 1);
  await Bun.sleep(10);
  ends = true;
  listen("es-MX", on, 1);
  await Bun.sleep(10);
  expect(stopped).toEqual(["deaf", "aborted"]);
});

test("signs what was said when the browser never marks it final, as Safari does", async () => {
  let session!: { onresult(e: unknown): void; onend(): void };
  Object.assign(globalThis, {
    SpeechRecognition: class {
      constructor() {
        session = this as never;
      }
      start() {}
      abort() {}
    },
  });
  const hear = (transcript: string, isFinal = false) =>
    session.onresult({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal })] });
  const signed: string[] = [];
  const stop = listen("es-MX", { heard: (text, final) => final && signed.push(text), stopped: () => {} }, 8000, 10);

  hear("hola");
  await Bun.sleep(30);
  hear("Hola, gato");
  await Bun.sleep(30);
  hear("Hola, gato", true);
  expect(signed).toEqual(["hola", "gato"]);

  // Revisions of words already signed, including a first word and a joined pair, sign only what is new.
  hear("por que");
  await Bun.sleep(30);
  hear("porque vino");
  await Bun.sleep(30);
  hear("Porqué vino", true);
  hear("ola gato");
  await Bun.sleep(30);
  hear("hola gato agua", true);
  expect(signed.splice(2)).toEqual(["por que", "vino", "ola gato", "agua"]);

  // A shorter word must not hide the one after it.
  hear("hola elefante");
  await Bun.sleep(30);
  hear("hola gato agua", true);
  expect(signed.splice(2)).toEqual(["hola elefante", "agua"]);

  // A withdrawn result is not signed.
  const two = ["perro", "gato"].map((transcript) => Object.assign([{ transcript }], { isFinal: false }));
  session.onresult({ resultIndex: 0, results: two });
  hear("perro azul");
  await Bun.sleep(30);
  expect(signed.splice(2)).toEqual(["perro azul"]);

  // Still unsettled when dictation stops.
  hear("agua");
  stop();
  expect(signed).toEqual(["hola", "gato", "agua"]);
});

test("pausing mid-utterance keeps the subject and time without signing them twice", async () => {
  const { planPhrase } = await import("../src/core/phrase");
  const { languages } = await import("../src/languages");
  const { settler } = await import("../src/settle");
  const words: string[] = [];
  const mic = settler((text, previous) => words.push(...planPhrase(text, languages.lsm, previous).words), 5);
  mic.result(0, "yo ayer", false);
  await Bun.sleep(25);
  expect(words).toEqual(["yo", "ayer"]);
  mic.result(0, "yo ayer corrí", true);
  mic.result(1, "comeré pizza", true);
  expect(words).toEqual(["yo", "ayer", "correr", "yo", "comer", "futuro", "pizza"]);
  expect(planPhrase("me gusta la pizza", languages.lsm, "no").words).toEqual(["yo", "gustar", "pizza"]);
});
