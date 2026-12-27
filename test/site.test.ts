import { expect, test } from "bun:test";
import { canUpgrade } from "../src/render/models";

const html = await Bun.file("public/index.html").text();

test("every file the page and manifest point to on our domain exists", async () => {
  const manifest = await Bun.file("public/site.webmanifest").json();
  const linked = [...html.matchAll(/https:\/\/ensenas\.cesargdm\.com\/([\w.-]+\.\w+)/g)].map((m) => m[1]!);
  const missing = [];
  for (const file of [...linked, ...manifest.icons.map((i: { src: string }) => i.src.slice(1))]) {
    // The build writes this one.
    if (file !== "third-party-licenses.txt" && !(await Bun.file(`public/${file}`).exists())) missing.push(file);
  }
  expect(missing).toEqual([]);
});

test("a fast preview cannot override data saving or a slow reported link", () => {
  expect(canUpgrade({ saveData: true, downlink: 10 }, 20)).toBe(false);
  expect(canUpgrade({ effectiveType: "3g", downlink: 5 }, 20)).toBe(false);
  expect(canUpgrade({ downlink: 1 }, 20)).toBe(false);
  expect(canUpgrade({ downlink: 8 }, 4000)).toBe(true);
  expect(canUpgrade(undefined, 4000)).toBe(false);
  expect(canUpgrade(undefined, 500)).toBe(true);
});
