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
