/** What a shared link says. The app and the Worker that writes its social card must agree. */
export const SHARE_LIMIT = 60;

export function shared(text: string, lang: string) {
  const word = Array.from(text.replace(/[\p{Cc}\s]+/gu, " ").trim())
    .slice(0, SHARE_LIMIT)
    .join("")
    .trim();
  const asl = lang === "asl";
  const language = asl ? "American Sign Language" : "Lengua de Señas Mexicana";
  return {
    word,
    subtitle: asl ? `in ${language}` : `en ${language}`,
    title: word ? (asl ? `“${word}” in ${language}` : `«${word}» en ${language}`) : "Signa",
    query: String(new URLSearchParams({ lang: asl ? "asl" : "lsm", ...(word && { text: word }) })),
  };
}

/** `/lsm/agua` is the page for one sign. */
export function wordPath(pathname: string) {
  const [, lang, encoded] = /^\/(lsm|asl)\/([^/]+)\/?$/.exec(pathname) ?? [];
  if (!lang || !encoded) return;
  try {
    return { lang: lang as "lsm" | "asl", word: decodeURIComponent(encoded) };
  } catch {
    return;
  }
}
