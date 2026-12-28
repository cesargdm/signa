import { shared } from "../src/share";
import { alternates, copy, homeArticle, SITE, signArticle, signData, STYLE, type Lang, type Signs } from "./pages";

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

/** Rewrites the app's page for one address: its own head, and its text under the app. */
function page(
  base: Response,
  {
    lang,
    url,
    title,
    description,
    head,
    body,
  }: Record<"lang" | "url" | "title" | "description" | "head" | "body", string>,
) {
  const headers = new Headers(base.headers);
  headers.delete("etag");
  const set = (value: string) => ({
    element: (e: { setAttribute(name: string, content: string): unknown }) => void e.setAttribute("content", value),
  });
  return new HTMLRewriter()
    .on("html", { element: (e) => void e.setAttribute("lang", lang) })
    .on("title", { element: (e) => void e.setInnerContent(title) })
    .on('link[rel="canonical"]', { element: (e) => void e.setAttribute("href", url) })
    .on('meta[name="description"]', set(description))
    .on('meta[property="og:description"]', set(description))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:url"]', set(url))
    .on('meta[property="og:locale"]', set(lang === "en" ? "en_US" : "es_MX"))
    .on("head", { element: (e) => void e.append(head, { html: true }) })
    .on("body", { element: (e) => void e.append(body, { html: true }) })
    .transform(new Response(base.body, { status: base.status, headers }));
}

export function wordPage(base: Response, data: Signs[Lang], word: string, lang: Lang) {
  const { title, query } = shared(word, lang);
  // The home page's description of the app gives way to the one of the sign.
  const bare = new HTMLRewriter()
    .on('script[type="application/ld+json"]', { element: (e) => void e.remove() })
    .transform(base);
  const described = page(bare, {
    lang: copy[lang].locale,
    url: `${SITE}/${lang}/${encodeURIComponent(word)}`,
    title: `${title} · Signa`,
    description:
      lang === "asl"
        ? `See how to sign “${word}” in American Sign Language with a 3D signer.`
        : `Mira cómo se seña «${word}» en Lengua de Señas Mexicana con una persona 3D.`,
    head: STYLE + signData(lang, data, word),
    body: signArticle(lang, data, word),
  });
  return new HTMLRewriter()
    .on('meta[property="og:image"]', {
      element: (e) => void e.setAttribute("content", `${SITE}/card.png?${query}`),
    })
    .on('meta[property="og:image:alt"]', { element: (e) => void e.setAttribute("content", title) })
    .transform(described);
}

export function homePage(base: Response, lang: "lsm" | "asl") {
  const english = lang === "asl";
  return page(base, {
    lang: copy[lang].locale,
    url: english ? `${SITE}/en` : `${SITE}/`,
    title: english ? "Signa · text and speech to sign language" : "Signa · texto y voz a lengua de señas",
    description: english
      ? "Type or speak and a 3D signer signs it in American Sign Language or Mexican Sign Language."
      : "Escribe o habla y una persona 3D lo seña en Lengua de Señas Mexicana o ASL.",
    head: STYLE + alternates,
    body: homeArticle(lang),
  });
}
