import { initResvg, Resvg } from "@cf-wasm/resvg/others";
// @ts-expect-error wrangler turns .ttf imports into bytes (see wrangler.jsonc).
import inter from "./Inter-Black.ttf";
import { aggregateReportSummaries, parseReportPayload, type StoredReportRecord } from "../src/reports";
import { shared, wordPath } from "../src/share";
import { cardSvg } from "./card";
import { homePage, withCard, wordPage } from "./meta";
import { indexPage, type Signs } from "./pages";
import { sitemap } from "./sitemap";

type KVStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    keys: { name: string }[];
    list_complete?: boolean;
    cursor?: string;
  }>;
};

type Env = {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
  REPORTS?: KVStore;
  REPORT_TOKEN?: string;
};

type TimingSafeSubtle = SubtleCrypto & {
  timingSafeEqual?(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean;
};

type RateLimitEntry = { count: number; resetAt: number };

let ready: Promise<void> | undefined;
let signs: Signs | undefined;

const MAX_REPORT_BYTES = 4096;
const DEFAULT_REPORTS_LIMIT = 25;
const MAX_REPORTS_LIMIT = 50;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const MAX_RATE_LIMIT_ENTRIES = 1024;
const rateLimits = new Map<string, RateLimitEntry>();

const entryBundle = /\/_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js/;
const html = { "Content-Type": "text/html; charset=utf-8" };
const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const subtle = crypto.subtle as TimingSafeSubtle;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(digestA, digestB);
  }
  const viewA = new Uint8Array(digestA);
  const viewB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i]! ^ viewB[i]!;
  }
  return diff === 0;
}

function getEdgeCache(): Cache | undefined {
  const scope = globalThis as { caches?: { default?: Cache } };
  return scope.caches?.default;
}

async function checkReportRateLimit(
  request: Request,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfter: number }> {
  const ip = request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
  const bucket = Math.floor(now / RATE_LIMIT_WINDOW_MS);
  const resetAt = (bucket + 1) * RATE_LIMIT_WINDOW_MS;
  const retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));
  const key = `${ip}:${bucket}`;

  const existingBefore = rateLimits.get(key);
  if (existingBefore && existingBefore.resetAt > now && existingBefore.count >= RATE_LIMIT_MAX) {
    return { allowed: false, retryAfter };
  }

  const cache = getEdgeCache();
  const cacheKey = cache
    ? new Request(`https://rate-limit.signa.internal/report/${bucket}/${encodeURIComponent(ip)}`)
    : undefined;
  let cachedCount = 0;
  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const parsed = Number(await cached.text());
        if (Number.isFinite(parsed) && parsed > 0) cachedCount = parsed;
      }
    } catch {
      // Fall back to in-isolate counters when Cache API is unavailable.
    }
  }

  const existing = rateLimits.get(key);
  const memCount = existing && existing.resetAt > now ? existing.count : 0;
  const nextCount = Math.max(memCount, cachedCount) + 1;

  if (rateLimits.size >= MAX_RATE_LIMIT_ENTRIES && !rateLimits.has(key)) {
    for (const [entryKey, entry] of rateLimits) {
      if (entry.resetAt <= now) rateLimits.delete(entryKey);
    }
    if (rateLimits.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldest = rateLimits.keys().next().value;
      if (oldest !== undefined) rateLimits.delete(oldest);
    }
  }
  rateLimits.set(key, { count: nextCount, resetAt });

  if (cache && cacheKey && nextCount <= RATE_LIMIT_MAX + 1) {
    try {
      await cache.put(
        cacheKey,
        new Response(String(nextCount), {
          headers: { "Cache-Control": `public, max-age=${retryAfter}` },
        }),
      );
    } catch {
      // Ignore cache write errors so rate-limit state never breaks reporting.
    }
  }

  return { allowed: nextCount <= RATE_LIMIT_MAX, retryAfter };
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) return null;
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function handleReport(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const rateLimit = await checkReportRateLimit(request);
  if (!rateLimit.allowed) {
    return new Response(JSON.stringify({ ok: false, error: "Too many requests" }), {
      status: 429,
      headers: { ...jsonHeaders, "Retry-After": String(rateLimit.retryAfter) },
    });
  }
  const rawText = await readBoundedText(request, MAX_REPORT_BYTES);
  if (rawText === null) {
    return new Response(JSON.stringify({ ok: false, error: "Payload too large" }), {
      status: 413,
      headers: jsonHeaders,
    });
  }
  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Malformed JSON" }), { status: 400, headers: jsonHeaders });
  }
  const parsed = parseReportPayload(body);
  if (!parsed.ok) {
    return new Response(JSON.stringify({ ok: false, error: parsed.error }), { status: 400, headers: jsonHeaders });
  }
  const createdAt = new Date().toISOString();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const record = { id, ...parsed.data, createdAt };
  // Structured log captured by Workers observability even when KV is not bound.
  console.warn(JSON.stringify({ event: "sign_inaccuracy_report", ...record }));

  if (env.REPORTS) {
    // Write immutable per-report keys only; summaries are aggregated on read to avoid concurrent lost updates.
    await env.REPORTS.put(`report:${record.lang}:${record.key}:${createdAt}:${id}`, JSON.stringify(record));
  }
  return new Response(JSON.stringify({ ok: true, id, flagged: true }), { status: 202, headers: jsonHeaders });
}

function parseStoredReport(raw: string | null): StoredReportRecord | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredReportRecord> | null;
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed.lang === "lsm" || parsed.lang === "asl") &&
      typeof parsed.key === "string" &&
      typeof parsed.reason === "string" &&
      typeof parsed.createdAt === "string"
    ) {
      return parsed as StoredReportRecord;
    }
  } catch {
    // Ignore malformed KV entries rather than failing the whole listing.
  }
  return undefined;
}

async function listAllReportKeys(store: KVStore, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.list({ prefix, cursor });
    for (const key of page.keys) keys.push(key.name);
    cursor = page.list_complete === false ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

async function handleListReports(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  if (!env.REPORT_TOKEN) return new Response(null, { status: 404 });
  const authorized = await constantTimeEqual(request.headers.get("Authorization") ?? "", `Bearer ${env.REPORT_TOKEN}`);
  if (!authorized) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), { status: 401, headers: jsonHeaders });
  }
  const { searchParams } = new URL(request.url);
  const langParam = searchParams.get("lang");
  if (langParam !== null && langParam !== "lsm" && langParam !== "asl") {
    return new Response(JSON.stringify({ ok: false, error: "Invalid language" }), {
      status: 400,
      headers: jsonHeaders,
    });
  }
  const limitParam = searchParams.get("limit");
  let limit = DEFAULT_REPORTS_LIMIT;
  if (limitParam !== null) {
    if (!/^\d+$/.test(limitParam)) {
      return new Response(JSON.stringify({ ok: false, error: "Invalid limit" }), {
        status: 400,
        headers: jsonHeaders,
      });
    }
    const parsedLimit = Number(limitParam);
    if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1) {
      return new Response(JSON.stringify({ ok: false, error: "Invalid limit" }), {
        status: 400,
        headers: jsonHeaders,
      });
    }
    limit = Math.min(parsedLimit, MAX_REPORTS_LIMIT);
  }
  const cursorParam = searchParams.get("cursor") || undefined;
  const lang = langParam ?? undefined;
  const prefix = lang ? `report:${lang}:` : "report:";
  const records: StoredReportRecord[] = [];
  const pageRecords: StoredReportRecord[] = [];
  let listComplete = true;
  let nextCursor: string | null = null;
  if (env.REPORTS) {
    // Flags stay complete across the full key set; only the raw reports payload is paginated.
    const allKeys = await listAllReportKeys(env.REPORTS, prefix);
    const recordsByKey = new Map<string, StoredReportRecord>();
    const values = await Promise.all(allKeys.map((key) => env.REPORTS!.get(key)));
    for (let i = 0; i < allKeys.length; i++) {
      const parsed = parseStoredReport(values[i] ?? null);
      if (!parsed) continue;
      records.push(parsed);
      recordsByKey.set(allKeys[i]!, parsed);
    }
    const page = await env.REPORTS.list({
      prefix,
      limit,
      ...(cursorParam ? { cursor: cursorParam } : {}),
    });
    listComplete = page.list_complete !== false;
    nextCursor = listComplete ? null : (page.cursor ?? null);
    for (const key of page.keys.slice(0, limit)) {
      const parsed = recordsByKey.get(key.name);
      if (parsed) pageRecords.push(parsed);
    }
  }
  return new Response(
    JSON.stringify({
      flags: aggregateReportSummaries(records, lang),
      reports: pageRecords,
      cursor: nextCursor,
      listComplete,
    }),
    {
      status: 200,
      headers: jsonHeaders,
    },
  );
}

async function card(text: string, lang: string) {
  // Loaded on the first card, so opening the page never pays for the renderer.
  // @ts-expect-error a WebAssembly module
  ready ??= import("@cf-wasm/resvg/resvg.wasm")
    .then((wasm) => initResvg(wasm.default))
    .catch((error) => {
      ready = undefined;
      throw error;
    });
  await ready;
  const resvg = await Resvg.async(cardSvg(text, lang), {
    font: { defaultFontFamily: "Inter", fontBuffers: [new Uint8Array(inter)], loadSystemFonts: false },
  });
  return new Response(new Uint8Array(resvg.render().asPng()), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export default {
  async fetch(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const text = searchParams.get("text") ?? "";
    const lang = searchParams.get("lang") ?? "lsm";
    if (pathname === "/api/report") return handleReport(request, env);
    if (pathname === "/api/reports") return handleListReports(request, env);
    if (pathname === "/card.png") {
      return shared(text, lang).word ? card(text, lang) : Response.redirect(new URL("/og.png", request.url).href, 302);
    }
    const load = async () => (signs ??= await (await env.ASSETS.fetch(new URL("/signs.json", request.url))).json());
    const app = () => env.ASSETS.fetch(new URL("/", request.url));
    if (pathname === "/sitemap.xml") {
      return new Response(sitemap(await load()), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
    }
    if (pathname === "/lsm" || pathname === "/asl") {
      const lang = pathname === "/lsm" ? "lsm" : "asl";
      return new Response(indexPage(lang, (await load())[lang]), { headers: html });
    }
    if (pathname === "/en") return homePage(await app(), "asl");
    const sign = wordPath(pathname);
    if (sign) {
      const data = (await load())[sign.lang];
      if (Object.hasOwn(data.signs, sign.word)) return wordPage(await app(), data, sign.word, sign.lang);
    }
    const page = await env.ASSETS.fetch(request);
    // During a rollout, the HTML may still reference the previous entry bundle (#148).
    if (
      page.status === 404 &&
      request.method === "GET" &&
      request.headers.get("Sec-Fetch-Dest") === "script" &&
      pathname.match(entryBundle)?.[0] === pathname
    ) {
      const shell = await app();
      if (!shell.ok) return page;
      const current = (await shell.text()).match(entryBundle)?.[0];
      if (!current || current === pathname) return page;
      const bundle = await env.ASSETS.fetch(new URL(current, request.url));
      if (!bundle.ok) return page;
      const response = new Response(bundle.body, bundle);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (!page.ok) return page;
    if (text) return withCard(page, text, lang);
    return pathname === "/" ? homePage(page, "lsm") : page;
  },
};
