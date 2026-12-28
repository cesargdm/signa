export const searchKey = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/** Edit distance from `from` to every prefix of `to`. */
function distances(from: string, to: string) {
  let row = Array.from({ length: to.length + 1 }, (_, j) => j);
  for (let i = 1; i <= from.length; i++) {
    const next = [i];
    for (let j = 1; j <= to.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (from[i - 1] === to[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row;
}

/**
 * The words of a transcript that were not already said. The longest-matching opening is taken as the revision
 * of what was said, compared by letters so that joining or splitting words changes nothing.
 */
function unsaid(said: string[], words: string[]) {
  const old = said.map(searchKey).join("");
  const distance = distances(old, words.map(searchKey).join(""));
  let letters = 0;
  let best = old.length;
  let from = 0;
  words.forEach((word, i) => {
    letters += searchKey(word).length;
    if (distance[letters]! < best) [best, from] = [distance[letters]!, i + 1];
  });
  // ponytail: an opening that differs in over 60% of its letters is a new transcript; compare timestamps if that bites.
  return best <= old.length * 0.6 ? words.slice(from) : words;
}

/**
 * Safari holds the final result until dictation stops, so words that stop changing count as said.
 * Gives each word to `phrase` once while its transcript grows.
 */
export function settler(phrase: (text: string, previous: string) => void, quiet = 1200) {
  const pending = new Map<number, string>();
  const said = new Map<number, string[]>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const settle = (index: number) => {
    const words = pending.get(index)?.split(/\s+/).filter(Boolean) ?? [];
    pending.delete(index);
    if (!words.length) return;
    const fresh = unsaid(said.get(index) ?? [], words);
    if (!fresh.length) return;
    said.set(index, words);
    phrase(fresh.join(" "), words.slice(0, words.length - fresh.length).join(" "));
  };

  const flush = () => {
    clearTimeout(timer);
    for (const index of [...pending.keys()]) settle(index);
  };

  return {
    result(index: number, text: string, final: boolean) {
      if (!final && pending.get(index) === text) return;
      pending.set(index, text);
      if (final) {
        settle(index);
        said.delete(index);
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(flush, quiet);
    },
    /** Forgets results the recognizer has withdrawn. */
    keep(length: number) {
      for (const map of [pending, said]) for (const index of [...map.keys()]) if (index >= length) map.delete(index);
    },
    /** Signs what is still waiting and forgets the session. */
    end() {
      flush();
      said.clear();
    },
  };
}
