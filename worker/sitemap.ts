import { SITE, type Signs } from "./pages";

export function sitemap(signs: Signs) {
  const paths = Object.entries(signs).flatMap(([lang, { signs }]) => [
    lang,
    ...Object.keys(signs).map((word) => `${lang}/${encodeURIComponent(word)}`),
  ]);
  const urls = ["", "en", ...paths].map((path) => `  <url><loc>${SITE}/${path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}
