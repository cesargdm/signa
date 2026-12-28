export type Words = Record<"lsm" | "asl", string[]>;

const SITE = "https://signa.cesargdm.com";

export function sitemap(words: Words) {
  const paths = Object.entries(words).flatMap(([lang, list]) =>
    list.map((word) => `${lang}/${encodeURIComponent(word)}`),
  );
  const urls = ["", ...paths].map((path) => `  <url><loc>${SITE}/${path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}
