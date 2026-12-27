import { describe, expect, test } from "bun:test";
import { settler } from "../src/settle";

describe("settle: incremental speech transcript settling", () => {
  test("emits final transcripts immediately without waiting for quiet timer", () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 5000);
    s.result(0, "hola mundo", true);
    expect(out).toEqual(["hola mundo"]);
    s.end();
    expect(out).toEqual(["hola mundo"]);
  });

  test("ignores duplicate interim transcripts and settles once after quiet window", async () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 15);
    s.result(0, "buenos dias", false);
    s.result(0, "buenos dias", false);
    await Bun.sleep(30);
    expect(out).toEqual(["buenos dias"]);
    s.end();
  });

  test("handles split/joined word revisions and punctuation without repeating signed words", async () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 10);
    s.result(0, "a ver", false);
    await Bun.sleep(25);
    s.result(0, "aver, perro", false);
    await Bun.sleep(25);
    s.result(0, "A ver, perro grande.", true);
    expect(out).toEqual(["a ver", "perro", "grande."]);
  });

  test("treats a transcript whose opening diverges >60% as a brand-new utterance", async () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 10);
    s.result(0, "sol", false);
    await Bun.sleep(25);
    s.result(0, "elefante azul", true);
    expect(out).toEqual(["sol", "elefante azul"]);
  });

  test("keep() drops withdrawn result indices so they are never flushed", async () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 10);
    s.result(0, "perro", false);
    s.result(1, "gato fantasma", false);
    s.keep(1);
    await Bun.sleep(25);
    expect(out).toEqual(["perro"]);
    s.end();
  });

  test("end() flushes unsettled interims immediately and resets state for future results", () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 5000);
    s.result(0, "agua fria", false);
    s.end();
    expect(out).toEqual(["agua fria"]);
    // After end(), index 0 is fresh again.
    s.result(0, "agua fria", true);
    expect(out).toEqual(["agua fria", "agua fria"]);
  });

  test("handles empty or whitespace-only transcripts without emitting", () => {
    const out: string[] = [];
    const s = settler((t) => out.push(t), 10);
    s.result(0, "   ", true);
    s.result(1, "", false);
    s.end();
    expect(out).toEqual([]);
  });
});
