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
    // ponytail: a new transcript that opens with the same word reads as the old one; compare timestamps if that bites.
    const skip = key(words[0]) === key(before[0]) ? before.length : 0;
    if (skip && words.length <= skip) return;
    said.set(index, words);
    phrase(words.slice(skip).join(" "));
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
