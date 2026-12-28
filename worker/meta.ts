import { shared } from "../src/share";

const SITE = "https://signa.cesargdm.com";

/** Crawlers don't run the app, so a link to a word gets its card written into the page here. */
export function withCard(page: Response, text: string, lang: string) {
  const { word, title, query } = shared(text, lang);
  if (!word) return page;
  const image = `${SITE}/card.png?${query}`;
  const content: Record<string, string> = {
    "og:title": title,
    "og:url": `${SITE}/?${query}`,
    "og:image": image,
    "og:image:alt": title,
    "og:locale": lang === "asl" ? "en_US" : "es_MX",
  };
  let rewriter = new HTMLRewriter().on("title", { element: (e) => void e.setInnerContent(`${title} · Signa`) });
  for (const [property, value] of Object.entries(content)) {
    rewriter = rewriter.on(`meta[property="${property}"]`, { element: (e) => void e.setAttribute("content", value) });
  }
  const headers = new Headers(page.headers);
  // The page is no longer the file the tag was made from.
  headers.delete("etag");
  return rewriter.transform(new Response(page.body, { status: page.status, headers }));
}

/** A sign's own address: its card, plus what a search engine needs to list it apart from the home page. */
export function wordPage(page: Response, word: string, lang: "lsm" | "asl") {
  const url = `${SITE}/${lang}/${encodeURIComponent(word)}`;
  const description =
    lang === "asl"
      ? `See how to sign “${word}” in American Sign Language with a 3D signer.`
      : `Mira cómo se seña «${word}» en Lengua de Señas Mexicana con una persona 3D.`;
  return new HTMLRewriter()
    .on("html", { element: (e) => void e.setAttribute("lang", lang === "asl" ? "en" : "es-MX") })
    .on('link[rel="canonical"]', { element: (e) => void e.setAttribute("href", url) })
    .on('meta[name="description"]', { element: (e) => void e.setAttribute("content", description) })
    .on('meta[property="og:description"]', { element: (e) => void e.setAttribute("content", description) })
    .on('meta[property="og:url"]', { element: (e) => void e.setAttribute("content", url) })
    .on('script[type="application/ld+json"]', { element: (e) => void e.remove() })
    .transform(withCard(page, word, lang));
}
