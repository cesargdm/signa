/** The text a sign's page carries besides the app: what a reader or a search engine can use without running it. */
export type Lang = "lsm" | "asl";
type SignPage = {
  gloss: string;
  group: number;
  also: string[];
  two: boolean;
  place: string;
  palm: string[];
  fingers: string[];
  moves: boolean;
};
export type Signs = Record<Lang, { groups: { title: string; words: string[] }[]; signs: Record<string, SignPage> }>;

export const SITE = "https://signa.cesargdm.com";

const es = {
  name: "Lengua de Señas Mexicana",
  locale: "es-MX",
  h1: (w: string) => `Cómo se dice «${w}» en Lengua de Señas Mexicana`,
  how: "Cómo se hace",
  hands: ["Se hace con una mano.", "Se hace con las dos manos."],
  place: "Lugar",
  palm: "Palma",
  fingers: "Dedos extendidos",
  none: "ninguno",
  moves: ["La mano mantiene la posición.", "Tiene movimiento."],
  also: "También se usa para",
  related: "Señas relacionadas",
  all: "Todas las señas en LSM",
  note: "Ninguna seña ha sido revisada por personas sordas. No sustituye a una persona intérprete.",
  sources: "Fuentes: Manos con voz y el diccionario de LSM de la Ciudad de México.",
  app: "Escribir o hablar para ver señas",
  other: { href: "/en", label: "English" },
  terms: {
    space: "frente al cuerpo",
    forehead: "en la frente",
    temple: "en la sien",
    eye: "junto al ojo",
    ear: "junto a la oreja",
    nose: "en la nariz",
    cheek: "en la mejilla",
    mouth: "en la boca",
    chin: "en el mentón",
    neck: "en el cuello",
    shoulder: "en el hombro",
    chest: "en el pecho",
    rest: "en posición de descanso",
    up: "hacia arriba",
    down: "hacia abajo",
    front: "al frente",
    self: "hacia uno mismo",
    in: "hacia el centro",
    out: "hacia afuera",
    index: "índice",
    middle: "medio",
    ring: "anular",
    pinky: "meñique",
  } as Record<string, string>,
};

const en: typeof es = {
  name: "American Sign Language",
  locale: "en",
  h1: (w) => `How to sign “${w}” in American Sign Language`,
  how: "How it is made",
  hands: ["Signed with one hand.", "Signed with both hands."],
  place: "Location",
  palm: "Palm",
  fingers: "Extended fingers",
  none: "none",
  moves: ["The hand holds its position.", "The sign has movement."],
  also: "Also used for",
  related: "Related signs",
  all: "All ASL signs",
  note: "No sign has been reviewed by Deaf people. It does not replace an interpreter.",
  sources: "Sources: ASL-LEX 2.0 (CC BY 4.0), ASL Signbank and Lifeprint.",
  app: "Type or speak to see signs",
  other: { href: "/", label: "Español" },
  terms: {
    space: "in front of the body",
    forehead: "at the forehead",
    temple: "at the temple",
    eye: "by the eye",
    ear: "by the ear",
    nose: "at the nose",
    cheek: "at the cheek",
    mouth: "at the mouth",
    chin: "at the chin",
    neck: "at the neck",
    shoulder: "at the shoulder",
    chest: "at the chest",
    rest: "at rest",
    up: "up",
    down: "down",
    front: "forward",
    self: "toward yourself",
    in: "toward the center",
    out: "outward",
    index: "index",
    middle: "middle",
    ring: "ring",
    pinky: "little",
  },
};

export const copy = { lsm: es, asl: en };

export const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const jsonLd = (data: object) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const link = (href: string, label: string) => `<a href="${href}">${escape(label)}</a>`;
const list = (lang: Lang, data: Signs[Lang], words: string[]) =>
  `<ul>${words.map((w) => `<li>${link(`/${lang}/${encodeURIComponent(w)}`, data.signs[w]!.gloss)}</li>`).join("")}</ul>`;

export const STYLE = `<style>
html:has(.sign-text) body { overflow: auto; }
.sign-text { max-width: 720px; margin: 0 auto; padding: 24px 16px 48px; line-height: 1.6; color: light-dark(#0f172a, #f1f5f9); }
.sign-text a { color: inherit; }
.sign-text ul { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 0; list-style: none; }
</style>`;

export function signArticle(lang: Lang, data: Signs[Lang], word: string) {
  const sign = data.signs[word]!;
  const c = copy[lang];
  const term = (keys: string[]) => keys.map((k) => c.terms[k] ?? k).join(", ") || c.none;
  const group = data.groups[sign.group]!;
  const at = group.words.indexOf(word);
  // The neighbours in the list, wrapping around, so every sign is linked from another one.
  const related = [...group.words.slice(at + 1), ...group.words.slice(0, at)].slice(0, 12);
  return `<article class="sign-text">
<nav>${link(`/${lang}`, c.name)} · ${escape(group.title)}</nav>
<h1>${escape(c.h1(word))}</h1>
<h2>${c.how}</h2>
<p>${c.hands[+sign.two]} ${c.moves[+sign.moves]}</p>
<dl><dt>${c.place}</dt><dd>${term([sign.place])}</dd><dt>${c.palm}</dt><dd>${term(sign.palm)}</dd><dt>${c.fingers}</dt><dd>${term(sign.fingers)}</dd></dl>
${sign.also.length ? `<h2>${c.also}</h2><p>${escape(sign.also.join(", "))}</p>` : ""}
${related.length ? `<h2>${c.related}</h2>${list(lang, data, related)}` : ""}
<p>${link(`/${lang}`, c.all)} · ${link(c.other.href, c.other.label)}</p>
<p><small>${c.note} ${c.sources}</small></p>
</article>`;
}

export function signData(lang: Lang, data: Signs[Lang], word: string) {
  const sign = data.signs[word]!;
  const c = copy[lang];
  const index = `${SITE}/${lang}`;
  const url = `${index}/${encodeURIComponent(word)}`;
  return jsonLd({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "DefinedTerm",
        name: sign.gloss,
        alternateName: sign.also,
        url,
        inLanguage: c.locale,
        inDefinedTermSet: { "@type": "DefinedTermSet", name: c.name, url: index },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: c.name, item: index },
          { "@type": "ListItem", position: 2, name: word, item: url },
        ],
      },
    ],
  });
}

export function indexPage(lang: Lang, data: Signs[Lang]) {
  const c = copy[lang];
  const title = `${c.name} · Signa`;
  const description =
    lang === "asl"
      ? `Browse ${Object.keys(data.signs).length} American Sign Language signs, shown by a 3D signer.`
      : `Consulta ${Object.keys(data.signs).length} señas de la Lengua de Señas Mexicana con una persona 3D.`;
  return `<!doctype html>
<html lang="${c.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${SITE}/${lang}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>:root { color-scheme: light dark; } body { margin: 0; font-family: Inter, Helvetica, Arial, sans-serif; }</style>${STYLE}</head>
<body><main class="sign-text"><nav>${link(lang === "asl" ? "/en" : "/", c.app)} · ${link(`/${lang === "asl" ? "lsm" : "asl"}`, lang === "asl" ? es.name : en.name)}</nav>
<h1>${c.name}</h1><p>${description}</p>
${data.groups.map((g) => `<h2>${escape(g.title)}</h2>${list(lang, data, g.words)}`).join("\n")}
<p><small>${c.note} ${c.sources}</small></p></main></body></html>`;
}

export function homeArticle(lang: Lang) {
  const c = copy[lang];
  return `<article class="sign-text">
<h1>${lang === "asl" ? "Text and speech to sign language" : "Texto y voz a lengua de señas"}</h1>
<p>${
    lang === "asl"
      ? "Type or speak and a 3D signer signs it in American Sign Language or Mexican Sign Language."
      : "Escribe o habla y una persona 3D lo seña en Lengua de Señas Mexicana o ASL."
  }</p>
<ul><li>${link("/lsm", es.name)}</li><li>${link("/asl", en.name)}</li><li>${link(c.other.href, c.other.label)}</li></ul>
<p><small>${c.note}</small></p>
</article>`;
}

export const alternates = `<link rel="alternate" hreflang="es" href="${SITE}/"><link rel="alternate" hreflang="en" href="${SITE}/en"><link rel="alternate" hreflang="x-default" href="${SITE}/">`;
