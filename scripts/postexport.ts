/** Finishes the web export: license notices and a service worker that keeps every file for offline use. */
import { Glob } from "bun";
import postures from "../src/reader/postures.json";
import recordings from "../src/reader/recordings.json";
import variants from "../src/reader/variants.json";
import { signs } from "./signs";

const licenses = [
  "@jirimracek/conjugate-esp",
  "compromise",
  "efrt",
  "suffix-thumb",
  "three",
  "@webxr-input-profiles/assets",
  "react",
  "react-native-web",
  "expo",
  "react-native-webgpu",
  "expo-speech-recognition",
  "@mediapipe/tasks-vision",
];
const notices = await Promise.all(
  licenses.map(async (name) => {
    const found = [...new Glob("{LICENSE,NOTICE}*").scanSync(`node_modules/${name}`)];
    const texts = await Promise.all(found.map((file) => Bun.file(`node_modules/${name}/${file}`).text()));
    return texts.length ? `==> ${name} <==\n${texts.join("\n")}` : "";
  }),
);
notices.push(`Spanish verb classifier. Weights trained from UD Spanish AnCora v2.18 (Héctor Martínez Alonso, Daniel Zeman).
https://github.com/UniversalDependencies/UD_Spanish-AnCora/tree/r2.18 — CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Taulé, M., M.A. Martí, M. Recasens (2008). AnCora: Multilevel Annotated Corpora for Catalan and Spanish. LREC, Marrakesh.`);
notices.push(`==> Inter <==\n${await Bun.file("worker/Inter-OFL.txt").text()}`);
notices.push(`==> Reader hand landmarks <==
The recognition data consists of normalized, quantized hand positions extracted with MediaPipe,
including mirrored and rotated pose comparisons. The original videos are not included.

LSM word samples by Carlos Gonzalez, CC BY, https://creativecommons.org/licenses/by/3.0/
${Object.entries(recordings.lsm)
  .map(([word, source]) => `${word} — ${source.title} https://www.youtube.com/watch?v=${source.id}`)
  .join("\n")}

Additional word samples, CC BY, https://creativecommons.org/licenses/by/3.0/
${Object.entries(variants)
  .flatMap(([lang, rows]) =>
    rows.map(
      ({ label, author, title, id }) =>
        `${lang.toUpperCase()} ${label} — ${author}, ${title} https://www.youtube.com/watch?v=${id}`,
    ),
  )
  .join("\n")}

LSM alphabet by Manos Conectadas, CC BY, https://creativecommons.org/licenses/by/3.0/
Alfabeto en LSM, A–J https://www.youtube.com/watch?v=_2CzOezakFM
K–Q https://www.youtube.com/watch?v=eOlrS8B3yOA
R–Z https://www.youtube.com/watch?v=c3QUnaSYRfI
LSM numbers by LSM Cesar, CC BY, https://creativecommons.org/licenses/by/3.0/
Números LSM https://www.youtube.com/watch?v=s6y0DXKUpqY

ASL samples and derived data, CC BY-NC-SA 4.0 https://creativecommons.org/licenses/by-nc-sa/4.0/
Hochgesang, J. A., Crasborn, O., & Lillo-Martin, D. (2026). ASL Signbank.
https://aslsignbank.com/about/conditions/ https://doi.org/10.6084/m9.figshare.9741788
${Object.entries({ ...postures.asl, ...recordings.asl })
  .map(([word, source]) => `${word} https://aslsignbank.com/dictionary/gloss/${source.id}`)
  .join("\n")}`);
const lexiconNotices = `==> ASL-LEX 2.0 (CC BY 4.0) <==
ASL phonological word data adapted from ASL-LEX 2.0:
Sehyr, Z. S., Caselli, N., Cohen-Goldberg, A. M., & Emmorey, K. (2021).
The ASL-LEX 2.0 Project: A Database of Lexical and Phonological Properties for 2,723 Signs in American Sign Language.
Behavior Research Methods. https://osf.io/zpha4/
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/

==> Multilingual Central Repository (MCR 3.0, CC BY 3.0) <==
Spanish synonym links derived from MCR 3.0: http://adimen.si.ehu.es/web/MCR/
Licensed under Creative Commons Attribution 3.0 Unported (CC BY 3.0): https://creativecommons.org/licenses/by/3.0/

==> Princeton WordNet 3.0 (WordNet License) <==
English synonym links derived from Princeton WordNet 3.0: https://wordnet.princeton.edu/
WordNet Release 3.0 Copyright 2006 by Princeton University. All rights reserved.`;

await Bun.write("dist/signs.json", JSON.stringify(signs()));

await Bun.write("dist/third-party-licenses.txt", [...notices.filter(Boolean), lexiconNotices].join("\n\n"));

const files = [...new Glob("**/*").scanSync("dist")].filter((f) => f !== "sw.js" && f !== "_headers").sort();
// Wildcards also make transient rollout 404s immutable for a year.
const headers = await Bun.file("public/_headers").text();
const immutable = files
  .filter((file) => file.startsWith("assets/") || file.startsWith("_expo/static/"))
  .map((file) => `/${file}\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n`);
await Bun.write("dist/_headers", [headers, ...immutable].join("\n"));

const hasher = new Bun.CryptoHasher("sha1");
for (const file of files) hasher.update(await Bun.file(`dist/${file}`).arrayBuffer());
// The camera reader is large and fetches its model online anyway, so it isn't kept for offline use.
// Full-detail models are kept once a page has asked for them, so a slow link only installs the light ones.
// The server redirects /index.html to /, and a cached redirect cannot answer a navigation.
const urls = files
  .filter(
    (f) =>
      f !== "index.html" &&
      f !== "signs.json" &&
      !f.startsWith("mediapipe/") &&
      !f.startsWith("screenshot-") &&
      (!f.endsWith(".glb") || f.includes("-lite.")),
  )
  .map((f) => `/${f}`);

await Bun.write(
  "dist/sw.js",
  `const CACHE = "ensenas-${hasher.digest("hex").slice(0, 12)}";
const FILES = ${JSON.stringify(urls)};
// The page itself, kept as "/".
addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", ...FILES])).then(() => skipWaiting())));
addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim())),
);
addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  // Any address of the page opens the app; a file asked for by name is that file.
  const path = new URL(request.url).pathname;
  if (request.mode === "navigate" && path !== "/" && !FILES.includes(path)) {
    e.respondWith(fetch(request).catch(() => caches.match("/")));
    return;
  }
  const key = request.mode === "navigate" && path === "/" ? "/" : request;
  const get = () =>
    fetch(request).then((response) => {
      if (response.ok && request.url.includes(".glb")) {
        const copy = response.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
      }
      return response;
    });
  e.respondWith(caches.match(key, { ignoreVary: true }).then((hit) => hit ?? get()));
});
`,
);
