import { expect, test } from "bun:test";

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
