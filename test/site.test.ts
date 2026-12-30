import { expect, test } from "bun:test";
import { canUpgrade } from "../src/render/models";
import worker from "../worker";

const html = await Bun.file("public/index.html").text();

test("a stale signer page can load the current entry without caching it under the previous hash", async () => {
  const current = "/_expo/static/js/web/index-11111111111111111111111111111111.js";
  const stale = current.replaceAll("1", "2");
  const assets = new Map([
    ["/", `<script src="${current}" defer></script>`],
    [current, "signer()"],
  ]);
  const env = {
    ASSETS: {
      async fetch(request: Request | URL) {
        const body = assets.get(new URL(request instanceof URL ? request : request.url).pathname);
        return new Response(body, { status: body ? 200 : 404 });
      },
    },
  };
  const load = (path: string, dest = "script") =>
    worker.fetch(new Request("https://signa.cesargdm.com" + path, { headers: { "Sec-Fetch-Dest": dest } }), env);
  const recovered = await load(stale);
  expect(await recovered.text()).toBe("signer()");
  expect(recovered.headers.get("Cache-Control")).toBe("no-store");
  expect((await load(stale, "empty")).status).toBe(404);
  expect((await load(stale + ".map")).status).toBe(404);
  expect((await load(current)).headers.has("Cache-Control")).toBe(false);
  assets.delete(current);
  expect((await load(stale)).status).toBe(404);
});

test("every file the page and manifest point to on our domain exists", async () => {
  const manifest = await Bun.file("public/site.webmanifest").json();
  const linked = [...html.matchAll(/(?:https:\/\/signa\.cesargdm\.com|href=")\/([\w.-]+\.\w+)/g)].map((m) => m[1]!);
  const missing = [];
  for (const file of [
    ...linked,
    ...[...manifest.icons, ...manifest.screenshots].map((i: { src: string }) => i.src.slice(1)),
  ]) {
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

test("postexport script embeds lexicon license attributions and excludes mediapipe from offline cache", async () => {
  const postexport = await Bun.file("scripts/postexport.ts").text();
  expect(postexport).toContain("ASL-LEX 2.0 (CC BY 4.0)");
  expect(postexport).toContain("https://osf.io/zpha4/");
  expect(postexport).toContain("Multilingual Central Repository (MCR 3.0, CC BY 3.0)");
  expect(postexport).toContain("Princeton WordNet 3.0");
  expect(postexport).toContain('!f.startsWith("mediapipe/")');
});

test("wrangler.jsonc points assets to ./dist and configures custom production domains", async () => {
  const wrangler = await Bun.file("wrangler.jsonc").json();
  expect(wrangler.assets?.directory).toBe("./dist");
  const domains = wrangler.routes.map((r: { pattern: string }) => r.pattern);
  expect(domains).toContain("signa.cesargdm.com");
  expect(domains).toContain("ensenas.cesargdm.com");
  expect(domains).toContain("texttosign.cesargdm.com");
});

test("optimized 3D models stay within size budgets, require no WebAssembly decoder, have valid normals, and keep matching mesh names", async () => {
  const { Mesh } = await import("three");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const compBytes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const typeComps: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const budgets: [string, number][] = [
    ["src/render/legs.glb", 140_000],
    ["src/render/signer.glb", 660_000],
    ["src/render/signer-lite.glb", 400_000],
    ["src/render/right.glb", 220_000],
    ["src/render/right-lite.glb", 120_000],
  ];
  const loader = new GLTFLoader();
  const meshNamesByPath: Record<string, string[]> = {};
  for (const [path, maxBytes] of budgets) {
    const ab = await Bun.file(path).arrayBuffer();
    const bytes = new Uint8Array(ab);
    expect(bytes.byteLength).toBeLessThan(maxBytes);
    const jsonLen = new DataView(bytes.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + jsonLen)));
    expect(json.extensionsRequired ?? []).not.toContain("EXT_meshopt_compression");

    // Every padded bufferView must declare a matching 4-byte aligned byteStride
    for (const acc of json.accessors as { bufferView: number; componentType: number; type: string; count: number }[]) {
      const bv = json.bufferViews[acc.bufferView];
      const elemSize = compBytes[acc.componentType]! * typeComps[acc.type]!;
      if (!bv.byteStride) {
        expect(bv.byteLength).toBe(elemSize * acc.count);
      } else {
        expect(bv.byteStride).toBeGreaterThanOrEqual(elemSize);
        expect(bv.byteStride % 4).toBe(0);
      }
    }

    // Every loaded vertex normal must be finite and unit-length (catches misaligned INT8 normal strides)
    const scene = (await loader.parseAsync(ab, "")).scene;
    const names: string[] = [];
    let badNormals = 0;
    scene.traverse((n) => {
      if (!(n instanceof Mesh)) return;
      names.push(n.name);
      const norm = n.geometry.getAttribute("normal");
      if (!norm) return;
      for (let i = 0; i < norm.count; i++) {
        const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
        if (!Number.isFinite(len) || len < 0.9 || len > 1.1) badNormals++;
      }
    });
    expect(badNormals).toBe(0);
    meshNamesByPath[path] = names.sort();
  }
  expect(meshNamesByPath["src/render/legs.glb"]).toEqual(["FemaleLegs", "MaleLegs"]);
  expect(meshNamesByPath["src/render/signer-lite.glb"]).toEqual(meshNamesByPath["src/render/signer.glb"]);
  expect(meshNamesByPath["src/render/right-lite.glb"]).toEqual(meshNamesByPath["src/render/right.glb"]);
});
