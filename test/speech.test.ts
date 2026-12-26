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
