import { initResvg, Resvg } from "@cf-wasm/resvg/others";
// @ts-expect-error wrangler turns .ttf imports into bytes (see wrangler.jsonc).
import inter from "./Inter-Black.ttf";
import { shared, wordPath } from "../src/share";
import { cardSvg } from "./card";
import { homePage, withCard, wordPage } from "./meta";
import { indexPage, type Signs } from "./pages";
import { sitemap } from "./sitemap";

type Env = { ASSETS: { fetch(request: Request | URL): Promise<Response> } };

let ready: Promise<void> | undefined;
let signs: Signs | undefined;

const entryBundle = /\/_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js/;
const html = { "Content-Type": "text/html; charset=utf-8" };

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
