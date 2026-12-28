import { Conjugator } from "@jirimracek/conjugate-esp";

// Spanish indicative paradigms from @jirimracek/conjugate-esp 2.3.6 (MIT).
// Store each shared set of endings once instead of shipping a conjugation engine.
const verbs = new Conjugator();
const groups = new Map<string, string[]>();
for (const verb of verbs.getVerbListSync()) {
  if (verb.endsWith("se")) continue;
  const tables = verbs.conjugateSync(verb);
  if (typeof tables === "string") throw new Error(tables);
  const { Indicativo: t, Impersonal: p } = tables[0]!.conjugation;
  const forms = [
    verb,
    ...t.Presente,
    ...t.PreteritoIndefinido,
    ...t.PreteritoImperfecto,
    ...t.FuturoImperfecto,
    p.Gerundio,
    p.Participio,
  ];
  const prefix = forms.reduce((stem, form) => {
    while (!form.startsWith(stem)) stem = stem.slice(0, -1);
    return stem;
  });
  const key = forms.map((form) => form.slice(prefix.length)).join(" ");
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key)!.push(prefix);
}

const data = [...groups].map(([pattern, stems]) => [pattern, stems.join(" ")]);
await Bun.write("src/languages/verbs.json", "[\n" + data.map((row) => JSON.stringify(row)).join(",\n") + "\n]\n");
