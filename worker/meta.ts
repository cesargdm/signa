import { shared } from "../src/share";

const SITE = "https://ensenas.cesargdm.com";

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
  let rewriter = new HTMLRewriter().on("title", { element: (e) => void e.setInnerContent(`${title} · En Señas`) });
  for (const [property, value] of Object.entries(content)) {
    rewriter = rewriter.on(`meta[property="${property}"]`, { element: (e) => void e.setAttribute("content", value) });
  }
  const headers = new Headers(page.headers);
  // The page is no longer the file the tag was made from.
  headers.delete("etag");
  return rewriter.transform(new Response(page.body, { status: page.status, headers }));
}
