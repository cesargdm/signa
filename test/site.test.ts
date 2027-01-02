import { expect, test } from "bun:test";
import { canUpgrade } from "../src/render/models";
import {
  aggregateReportSummaries,
  clearLocalReports,
  flushPendingReports,
  getLocalReports,
  isInternallyFlagged,
  listInternalFlags,
  recordLocalReport,
  schedulePendingReportFlush,
  submitInaccuracyReport,
  type StoredReportRecord,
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
  expect(await aslOnly.json()).toEqual({ flags: [], reports: [], cursor: null, listComplete: true });
});

test("worker hardens report listing pagination, constant-time auth, payload byte caps, and per-IP rate limiting", async () => {
  const store = new Map<string, string>();
  const listCalls: { prefix?: string; cursor?: string; limit?: number }[] = [];
  const env = {
    ASSETS: { fetch: async () => new Response("", { status: 404 }) },
    REPORTS: {
      get: async (k: string) => store.get(k) ?? null,
      put: async (k: string, v: string) => void store.set(k, v),
      list: async (opts?: { prefix?: string; cursor?: string; limit?: number }) => {
        listCalls.push(opts ?? {});
        const matching = [...store.keys()].filter((k) => !opts?.prefix || k.startsWith(opts.prefix)).sort();
        const start = opts?.cursor ? Number(opts.cursor) : 0;
        const limit = opts?.limit ?? matching.length;
        const slice = matching.slice(start, start + limit);
        const next = start + slice.length;
        const listComplete = next >= matching.length;
        return {
          keys: slice.map((name) => ({ name })),
          list_complete: listComplete,
          ...(listComplete ? {} : { cursor: String(next) }),
        };
      },
    },
    REPORT_TOKEN: "secret-internal-token",
  };

  // Seed 3 ASL reports directly to exercise cursor pagination deterministically
  for (let i = 1; i <= 3; i++) {
    store.set(
      `report:asl:sign${i}:2027-01-0${i}T00:00:00.000Z:id${i}`,
      JSON.stringify({
        lang: "asl",
        key: `sign${i}`,
        gloss: `SIGN${i}`,
        reason: "movement",
        createdAt: `2027-01-0${i}T00:00:00.000Z`,
      }),
    );
  }

  // Constant-time auth rejects mismatched lengths (shorter and longer)
  for (const token of ["short", "secret-internal-token-extra-length", "wrong-same-length-tok"]) {
    const res = await worker.fetch(
      new Request("https://signa.cesargdm.com/api/reports", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      env,
    );
    expect(res.status).toBe(401);
  }

  // Rejects invalid limit values and clamps excessive limit to 50
  expect(
    (
      await worker.fetch(
        new Request("https://signa.cesargdm.com/api/reports?limit=0", {
          headers: { Authorization: "Bearer secret-internal-token" },
        }),
        env,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await worker.fetch(
        new Request("https://signa.cesargdm.com/api/reports?limit=abc", {
          headers: { Authorization: "Bearer secret-internal-token" },
        }),
        env,
      )
    ).status,
  ).toBe(400);

  const clamped = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/reports?lang=asl&limit=999", {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  expect(clamped.status).toBe(200);
  expect(listCalls.at(-1)?.limit).toBe(50);

  // Paginates raw reports, while flags stay complete on every page
  const page1Res = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/reports?lang=asl&limit=2", {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  expect(page1Res.status).toBe(200);
  const page1 = (await page1Res.json()) as {
    flags: { key: string; count: number }[];
    reports: StoredReportRecord[];
    cursor: string | null;
    listComplete: boolean;
  };
  expect(page1.flags.map((f) => f.key)).toEqual(["sign1", "sign2", "sign3"]);
  expect(page1.reports.map((r) => r.key)).toEqual(["sign1", "sign2"]);
  expect(page1.listComplete).toBe(false);
  expect(page1.cursor).toBe("2");

  const page2Res = await worker.fetch(
    new Request(`https://signa.cesargdm.com/api/reports?lang=asl&limit=2&cursor=${page1.cursor}`, {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  expect(page2Res.status).toBe(200);
  const page2 = (await page2Res.json()) as {
    flags: { key: string; count: number }[];
    reports: StoredReportRecord[];
    cursor: string | null;
    listComplete: boolean;
  };
  expect(page2.flags.map((f) => f.key)).toEqual(["sign1", "sign2", "sign3"]);
  expect(page2.reports.map((r) => r.key)).toEqual(["sign3"]);
  expect(page2.listComplete).toBe(true);
  expect(page2.cursor).toBeNull();

  // Split reports for the same sign still produce complete flag counts on the first page
  store.set(
    "report:lsm:mexico:2027-01-01T00:00:00.000Z:id1",
    JSON.stringify({
      lang: "lsm",
      key: "mexico",
      gloss: "MEXICO",
      reason: "movement",
      createdAt: "2027-01-01T00:00:00.000Z",
    }),
  );
  store.set(
    "report:lsm:mexico:2027-01-02T00:00:00.000Z:id2",
    JSON.stringify({
      lang: "lsm",
      key: "mexico",
      gloss: "MEXICO",
      reason: "handshape",
      createdAt: "2027-01-02T00:00:00.000Z",
    }),
  );
  const lsmPage1Res = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/reports?lang=lsm&limit=1", {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  const lsmPage1 = (await lsmPage1Res.json()) as {
    flags: { key: string; count: number; source: string }[];
    reports: StoredReportRecord[];
    cursor: string | null;
    listComplete: boolean;
  };
  expect(lsmPage1.flags.find((f) => f.key === "mexico")).toMatchObject({ count: 2, source: "reported" });
  expect(lsmPage1.flags.some((f) => f.source === "static")).toBe(true);
  expect(lsmPage1.reports).toHaveLength(1);
  expect(lsmPage1.cursor).not.toBeNull();
  const lsmPage2Res = await worker.fetch(
    new Request(`https://signa.cesargdm.com/api/reports?lang=lsm&limit=1&cursor=${lsmPage1.cursor}`, {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  const lsmPage2 = (await lsmPage2Res.json()) as {
    flags: { key: string; count: number; source: string }[];
    reports: StoredReportRecord[];
    cursor: string | null;
    listComplete: boolean;
  };
  expect(lsmPage2.flags.find((f) => f.key === "mexico")).toMatchObject({ count: 2, source: "reported" });
  expect(lsmPage2.flags.some((f) => f.source === "static")).toBe(true);
  const combined = aggregateReportSummaries([...lsmPage1.reports, ...lsmPage2.reports], "lsm");
  expect(combined.find((f) => f.key === "mexico")?.count).toBe(2);

  // Default listing still returns complete flags when more than the default page size exists
  for (let i = 1; i <= 26; i++) {
    store.set(
      `report:asl:bulk${String(i).padStart(2, "0")}:2027-01-01T00:00:00.000Z:bulk${i}`,
      JSON.stringify({
        lang: "asl",
        key: `bulk${String(i).padStart(2, "0")}`,
        gloss: `BULK${i}`,
        reason: "other",
        createdAt: "2027-01-01T00:00:00.000Z",
      }),
    );
  }
  const defaultListed = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/reports?lang=asl", {
      headers: { Authorization: "Bearer secret-internal-token" },
    }),
    env,
  );
  const defaultPage = (await defaultListed.json()) as {
    flags: { key: string }[];
    reports: StoredReportRecord[];
    cursor: string | null;
    listComplete: boolean;
  };
  expect(defaultPage.flags).toHaveLength(29);
  expect(defaultPage.reports).toHaveLength(25);
  expect(defaultPage.listComplete).toBe(false);
  expect(defaultPage.cursor).not.toBeNull();

  // Rejects oversized streaming payload without Content-Length and multi-byte UTF-8 payloads > 4096 bytes
  const beforeSize = store.size;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`{"lang":"lsm","gloss":"A","reason":"other","note":"`));
      controller.enqueue(new Uint8Array(5000).fill(0x61));
      controller.enqueue(new TextEncoder().encode(`"}`));
      controller.close();
    },
  });
  const streamedTooLarge = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/report", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.1", "Content-Type": "application/json" },
      body: stream,
    }),
    env,
  );
  expect(streamedTooLarge.status).toBe(413);

  const multibyteTooLarge = await worker.fetch(
    new Request("https://signa.cesargdm.com/api/report", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.2", "Content-Type": "application/json" },
      body: JSON.stringify({ lang: "lsm", gloss: "A", reason: "other", note: "😀".repeat(1200) }),
    }),
    env,
  );
  expect(multibyteTooLarge.status).toBe(413);
  expect(store.size).toBe(beforeSize);

  // Enforces per-IP rate limit on POST /api/report while allowing other IPs
  const sendFrom = (ip: string) =>
    worker.fetch(
      new Request("https://signa.cesargdm.com/api/report", {
        method: "POST",
        headers: { "CF-Connecting-IP": ip, "Content-Type": "application/json" },
        body: JSON.stringify({ lang: "lsm", gloss: "HOLA", reason: "movement" }),
      }),
      env,
    );
  for (let i = 0; i < 20; i++) {
    expect((await sendFrom("198.51.100.99")).status).toBe(202);
  }
  const limited = await sendFrom("198.51.100.99");
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  expect((await sendFrom("198.51.100.100")).status).toBe(202);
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

test("client report helper aborts timed-out posts and caps flushPendingReports to 10 reports per flush", async () => {
  clearLocalReports();
  let aborted = false;
  const hungFetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
        reject(new DOMException("Aborted", "AbortError"));
      });
    })) as unknown as typeof fetch;

  const timedOut = await submitInaccuracyReport(
    { lang: "lsm", gloss: "AGUA", word: "agua", reason: "location" },
    "/api/report",
    hungFetch,
    25,
  );
  expect(aborted).toBe(true);
  expect(timedOut.synced).toBe(false);

  // Queue 12 more unsynced reports (13 total) and verify flush processes at most 10 per call
  const failFetch = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
  for (let i = 0; i < 12; i++) {
    await submitInaccuracyReport(
      { lang: "lsm", gloss: `SEÑA${i}`, word: `sena${i}`, reason: "other" },
      "/api/report",
      failFetch,
    );
  }

  let calls = 0;
  const okFetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ ok: true }), { status: 202 });
  }) as unknown as typeof fetch;

  expect(await flushPendingReports("/api/report", okFetch)).toBe(10);
  expect(calls).toBe(10);
  expect(await flushPendingReports("/api/report", okFetch)).toBe(3);
  expect(calls).toBe(13);

  // schedulePendingReportFlush drains >10 queued reports across batches and backs off on 429
  clearLocalReports();
  for (let i = 0; i < 13; i++) {
    recordLocalReport({ lang: "asl", gloss: `BATCH${i}`, word: `batch${i}`, reason: "movement" });
  }
  let scheduledCalls = 0;
  let rateLimitedOnce = false;
  const scheduledFetch = (async () => {
    scheduledCalls++;
    if (scheduledCalls === 11 && !rateLimitedOnce) {
      rateLimitedOnce = true;
      return new Response(JSON.stringify({ ok: false }), { status: 429, headers: { "Retry-After": "0.01" } });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 202 });
  }) as unknown as typeof fetch;

  const cancel = schedulePendingReportFlush("/api/report", {
    fetcher: scheduledFetch,
    batchDelayMs: 10,
  });
  await new Promise((resolve) => setTimeout(resolve, 120));
  cancel();
  expect(getLocalReports().every((r) => r.synced)).toBe(true);
  expect(scheduledCalls).toBe(14);
  clearLocalReports();
});
