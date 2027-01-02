import { expect, test } from "bun:test";
import { canUpgrade } from "../src/render/models";
import {
  clearLocalReports,
  flushPendingReports,
  isInternallyFlagged,
  listInternalFlags,
  submitInaccuracyReport,
} from "../src/reports";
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

test("inaccuracy reports validate input, flag signs internally in worker KV, and gate internal listing behind token", async () => {
  const store = new Map<string, string>();
  const env = {
    ASSETS: { fetch: async () => new Response("", { status: 404 }) },
    REPORTS: {
      get: async (k: string) => store.get(k) ?? null,
      put: async (k: string, v: string) => void store.set(k, v),
      list: async (opts?: { prefix?: string }) => ({
        keys: [...store.keys()].filter((k) => !opts?.prefix || k.startsWith(opts.prefix)).map((name) => ({ name })),
      }),
    },
    REPORT_TOKEN: "secret-internal-token",
  };

  // Rejects invalid language or missing sign identifier
  const bad = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/report", {
      method: "POST",
      body: JSON.stringify({ lang: "fr", gloss: "BONJOUR", reason: "wrong-sign" }),
    }),
    env,
  );
  expect(bad.status).toBe(400);

  // Accepts concurrent valid reports without lost updates and derives per-sign flag summary on read
  const post = (note: string) =>
    worker.fetch(
      new Request("https://signa.cesargdm.com/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang: "lsm", gloss: "MÉXICO", word: "méxico", reason: "movement", note }),
      }),
      env,
    );
  const [r1, r2, r3] = await Promise.all([
    post("Arc should go lower"),
    post("Hand starts too high"),
    worker.fetch(
      new Request("https://signa.cesargdm.com/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lang: "lsm",
          gloss: "ABRAZAR",
          word: "abrazar",
          reason: "handshape",
          note: "Needs hug",
        }),
      }),
      env,
    ),
  ]);
  expect(r1.status).toBe(202);
  expect(await r1.json()).toMatchObject({ ok: true, flagged: true });
  expect(r2.status).toBe(202);
  expect(r3.status).toBe(202);

  // Unauthorized listing is rejected; token-authenticated listing returns static + reported internal flags
  const unauth = await worker.fetch(new Request("https://signa.cesargdm.com/api/reports"), env);
  expect(unauth.status).toBe(401);
  const noToken = await worker.fetch(new Request("https://signa.cesargdm.com/api/reports"), {
    ASSETS: env.ASSETS,
  });
  expect(noToken.status).toBe(404);

  const listed = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/reports", {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  expect(listed.status).toBe(200);
  const { flags } = (await listed.json()) as {
    flags: { lang: string; key: string; count: number; source: string; reasons: Record<string, number> }[];
  };
  expect(flags.find((f) => f.key === "mexico")).toMatchObject({
    lang: "lsm",
    key: "mexico",
    count: 2,
    source: "reported",
    reasons: { movement: 2 },
  });
  expect(flags.find((f) => f.key === "abrazar")).toMatchObject({
    lang: "lsm",
    key: "abrazar",
    count: 2,
    source: "both",
    reasons: { movement: 1, handshape: 1 },
  });
  expect(flags.find((f) => f.key === "saludar")).toMatchObject({
    lang: "lsm",
    key: "saludar",
    count: 1,
    source: "static",
  });

  // Language filter scopes both static and KV flags
  const aslOnly = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/reports?lang=asl", {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  expect(aslOnly.status).toBe(200);
  expect(await aslOnly.json()).toEqual({ flags: [] });
});

test("client report helper flags signs locally even offline and retries pending reports when back online", async () => {
  clearLocalReports();
  const offline = await submitInaccuracyReport(
    { lang: "asl", gloss: "WATER", word: "water", reason: "location", note: "Taps chin sideways" },
    "/api/report",
    (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch,
  );
  expect(offline.synced).toBe(false);
  expect(isInternallyFlagged("asl", "WATER")).toMatchObject({ key: "water", count: 1, source: "reported" });

  const flushed = await flushPendingReports(
    "/api/report",
    (async () => new Response(JSON.stringify({ ok: true }), { status: 202 })) as unknown as typeof fetch,
  );
  expect(flushed).toBe(1);

  const synced = await submitInaccuracyReport(
    { lang: "asl", gloss: "WATER", word: "water", reason: "handshape" },
    "/api/report",
    (async () => new Response(JSON.stringify({ ok: true }), { status: 202 })) as unknown as typeof fetch,
  );
  expect(synced.synced).toBe(true);
  expect(isInternallyFlagged("asl", "water")?.count).toBe(2);
  expect(listInternalFlags("lsm").some((f) => f.key === "abrazar" && f.source === "static")).toBe(true);
  clearLocalReports();
});
