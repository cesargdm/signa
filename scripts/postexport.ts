/** Finishes the web export: license notices and a service worker that keeps every file for offline use. */
import { Glob } from "bun";

const licenses = ["three", "@webxr-input-profiles/assets", "react", "react-native-web", "expo", "react-native-webgpu", "expo-speech-recognition"];
const notices = await Promise.all(
  licenses.map(async (name) => {
    const [file] = new Glob("LICENSE*").scanSync(`node_modules/${name}`);
    return file ? `==> ${name} <==\n${await Bun.file(`node_modules/${name}/${file}`).text()}` : "";
  }),
);
await Bun.write("dist/third-party-licenses.txt", notices.join("\n"));

const files = [...new Glob("**/*").scanSync("dist")].filter((f) => f !== "sw.js" && f !== "_headers").sort();
const hasher = new Bun.CryptoHasher("sha1");
for (const file of files) hasher.update(await Bun.file(`dist/${file}`).arrayBuffer());
// The server redirects /index.html to /, and a cached redirect cannot answer a navigation.
const urls = files.map((f) => (f === "index.html" ? "/" : `/${f}`));

await Bun.write(
  "dist/sw.js",
  `const CACHE = "ensenas-${hasher.digest("hex").slice(0, 12)}";
const FILES = ${JSON.stringify(urls)};
addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim())),
);
addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  const key = request.mode === "navigate" ? "/" : request;
  e.respondWith(caches.match(key, { ignoreVary: true }).then((hit) => hit ?? fetch(request)));
});
`,
);
