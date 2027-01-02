import { initResvg, Resvg } from "@cf-wasm/resvg/others";
// @ts-expect-error wrangler turns .ttf imports into bytes (see wrangler.jsonc).
import inter from "./Inter-Black.ttf";
import { parseReportPayload } from "../src/reports";
import { shared, wordPath } from "../src/share";
import { cardSvg } from "./card";
import { homePage, withCard, wordPage } from "./meta";
import { indexPage, type Signs } from "./pages";
import { sitemap } from "./sitemap";

type KVStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string }): Promise<{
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

let ready: Promise<void> | undefined;
let signs: Signs | undefined;

const entryBundle = /\/_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js/;
const html = { "Content-Type": "text/html; charset=utf-8" };
const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

async function handleReport(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (Number(request.headers.get("content-length") ?? 0) > 4096) {
    return new Response(JSON.stringify({ ok: false, error: "Payload too large" }), {
      status: 413,
      headers: jsonHeaders,
    });
  }
  const rawText = await request.text();
  if (rawText.length > 4096) {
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

type StoredReport = {
  lang: string;
  key: string;
  gloss: string;
  reason: string;
  note?: string;
  createdAt: string;
};

async function handleListReports(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  if (!env.REPORT_TOKEN) return new Response(null, { status: 404 });
  if (request.headers.get("Authorization") !== `Bearer ${env.REPORT_TOKEN}`) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), { status: 401, headers: jsonHeaders });
  }
  if (!env.REPORTS) return new Response(JSON.stringify({ flags: [] }), { status: 200, headers: jsonHeaders });
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.REPORTS.list({ prefix: "report:", cursor });
    for (const k of page.keys) keys.push(k.name);
    cursor = page.list_complete === false ? page.cursor : undefined;
  } while (cursor);
  const values = await Promise.all(keys.map((k) => env.REPORTS!.get(k)));
  const summaries = new Map<
    string,
    {
      lang: string;
      key: string;
      gloss: string;
      count: number;
      reasons: Record<string, number>;
      lastReason: string;
      lastNote?: string;
      lastReportedAt: string;
    }
  >();
  for (const raw of values) {
    if (!raw) continue;
    const r = JSON.parse(raw) as StoredReport;
    const id = `${r.lang}:${r.key}`;
    const prev = summaries.get(id);
    if (!prev) {
      summaries.set(id, {
        lang: r.lang,
        key: r.key,
        gloss: r.gloss,
        count: 1,
        reasons: { [r.reason]: 1 },
        lastReason: r.reason,
        lastNote: r.note || undefined,
        lastReportedAt: r.createdAt,
      });
    } else {
      prev.count += 1;
      prev.reasons[r.reason] = (prev.reasons[r.reason] ?? 0) + 1;
      if (r.createdAt >= prev.lastReportedAt) {
        prev.gloss = r.gloss;
        prev.lastReason = r.reason;
        prev.lastNote = r.note || prev.lastNote;
        prev.lastReportedAt = r.createdAt;
      }
    }
  }
  return new Response(JSON.stringify({ flags: [...summaries.values()] }), { status: 200, headers: jsonHeaders });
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
