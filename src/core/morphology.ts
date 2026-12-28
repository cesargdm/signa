import paradigms from "../languages/verbs.json";

export type Reading = { lemma: string; person: number; tense: "present" | "past" | "future" | "gerund" | "participle" };
type Ending = { roots: Set<string>; infinitive: string; slot: number };
const endings = new Map<string, Ending[]>();
export const infinitives = new Set<string>();
let longest = 0;

// See scripts/verbs.ts. Index suffixes, not hundreds of thousands of conjugated strings.
for (const [pattern, stems] of paradigms) {
  const roots = new Set(stems!.split(" "));
  const [infinitive, ...forms] = pattern!.split(" ");
  for (const stem of roots) infinitives.add(stem + infinitive);
  forms.forEach((suffix, slot) => {
    if (suffix === "-") return;
    const list = endings.get(suffix) ?? [];
    list.push({ roots, infinitive: infinitive!, slot });
    endings.set(suffix, list);
    longest = Math.max(longest, suffix.length);
  });
}

export function readings(word: string) {
  const matches: Reading[] = [];
  for (let i = Math.max(0, word.length - longest); i <= word.length; i++) {
    const list = endings.get(word.slice(i));
    if (!list) continue;
    const stem = word.slice(0, i);
    for (const { roots, infinitive, slot } of list) {
      if (!roots.has(stem)) continue;
      const tense =
        slot < 6 ? "present" : slot < 18 ? "past" : slot < 24 ? "future" : slot === 24 ? "gerund" : "participle";
      matches.push({ lemma: stem + infinitive, person: slot % 6, tense });
    }
  }
  return matches;
}

export function features(words: string[], i: number) {
  const word = words[i]!;
  const before = words[i - 1] ?? "^";
  const after = words[i + 1] ?? "$";
  return [
    "bias",
    "=" + word,
    "<" + before,
    ">" + after,
    "-" + word.slice(-2),
    "--" + word.slice(-3),
    ...(infinitives.has(after) ? ["+inf"] : []),
  ];
}
