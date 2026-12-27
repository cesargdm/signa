const key = (word = "") => word.normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

/**
 * Safari holds the final result until dictation stops, so words that stop changing count as said.
 * Gives each word to `phrase` once while its transcript grows.
 */
export function settler(phrase: (text: string) => void, quiet = 1200) {
  const pending = new Map<number, string>();
  const said = new Map<number, string[]>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const settle = (index: number) => {
    const words = pending.get(index)?.split(/\s+/).filter(Boolean) ?? [];
    pending.delete(index);
    if (!words.length) return;
    const before = said.get(index) ?? [];
    const old = before.map((word) => key(word)).join("");
    const now = words.map((word) => key(word)).join("");
    // ponytail: a new transcript that shares words with the old one reads as its revision; compare timestamps if that bites.
    const revised = now.startsWith(old) || old.startsWith(now) || before.some((word, i) => key(word) === key(words[i]));
    // Measured in letters, so a revision that joins or splits words does not swallow the next one.
    let at = 0;
    const fresh = revised ? words.filter((word) => (at += key(word).length) - key(word).length / 2 > old.length) : words;
    if (!fresh.length) return;
    said.set(index, words);
    phrase(fresh.join(" "));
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
    /** Signs what is still waiting and forgets the session. */
    end() {
      flush();
      said.clear();
    },
  };
}
