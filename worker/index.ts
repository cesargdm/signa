import { initResvg, Resvg } from "@cf-wasm/resvg/others";
// @ts-expect-error wrangler turns .ttf imports into bytes (see wrangler.jsonc).
import inter from "./Inter-Black.ttf";
import { shared, wordPath } from "../src/share";
import { cardSvg } from "./card";
import { withCard, wordPage } from "./meta";
import { sitemap, type Words } from "./sitemap";

type Env = { ASSETS: { fetch(request: Request | URL): Promise<Response> } };

let ready: Promise<void> | undefined;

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
    const words = async () => (await env.ASSETS.fetch(new URL("/words.json", request.url))).json() as Promise<Words>;
    if (pathname === "/sitemap.xml") {
      return new Response(sitemap(await words()), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
    }
    const sign = wordPath(pathname);
    if (sign && (await words())[sign.lang].includes(sign.word)) {
      return wordPage(await env.ASSETS.fetch(new URL("/", request.url)), sign.word, sign.lang);
    }
    const page = await env.ASSETS.fetch(request);
    return page.ok && text ? withCard(page, text, lang) : page;
  },
};
