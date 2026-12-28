import { normalize } from "./translate";
import type { SignLanguage } from "./types";
import { features, readings, infinitives, type Reading } from "./morphology";
import weights from "../languages/context.json";

const scores: Record<string, number> = weights;
const subjects = ["yo", "tú", "él", "nosotros", "vosotros", "ellos"];
const person = new Map([
  ...subjects.map((s, i) => [s, i] as const),
  ["ella", 2],
  ["usted", 2],
  ["nosotras", 3],
  ["ellas", 5],
  ["ustedes", 5],
]);
const time = new Set(
  "ayer anteayer antier hoy mañana anoche ahora lunes martes miércoles jueves viernes sábado domingo".split(" "),
);
const prefix = new Set(
  "no nunca ya también tampoco me te se lo la les le nos siempre solo cómo dónde cuándo qué por".split(" "),
);
const determiners = new Set("el la los las un una unos unas".split(" "));
const sizes = new Map<string, string[]>();
const objects = new Map([
  ["me", "yo"],
  ["te", "tú"],
  ["nos", "nosotros"],
]);
const transitive = new Set([
  "ayudar",
  "querer",
  "ver",
  "dar",
  "decir",
  "conocer",
  "necesitar",
  "escuchar",
  "buscar",
  "llamar",
]);
const modifiers = new Map([
  ["mis", "mi"],
  ["tus", "tuyo"],
  ["sus", "suyo"],
  ["su", "suyo"],
  ["nuestra", "nuestro"],
  ["nuestros", "nuestro"],
  ["nuestras", "nuestro"],
  ["ellas", "ellos"],
  ["nosotras", "nosotros"],
  ["chiquito", "pequeño"],
  ["chiquita", "pequeño"],
  ["chiquitos", "pequeño"],
  ["chiquitas", "pequeño"],
]);

for (const noun of "perro gato conejo pollo pato oso pájaro cerdo caballo vaca rana tortuga casa mesa silla taza plato libro vaso coche carro pelota zapato puerta manzana pastel pez pan ratón niño niña hermano hermana hijo hija amigo amiga abuelo abuela primo prima tío tía sobrino sobrina nieto nieta vecino vecina camisa regalo ventana dedo burro zorro".split(
  " ",
)) {
  const vowel = noun.match(/[oa]$/)?.[0];
  const stem = vowel ? noun.slice(0, -1).replace(/c$/, "qu").replace(/g$/, "gu") : noun;
  const base = stem === "pez" ? "pec" : stem === "pan" ? "panec" : stem;
  const endings = /^(perro|gato|conejo|pollo|pato|oso|pájaro|cerdo)$/.test(noun) ? ["o", "a"] : [vowel ?? "o"];
  for (const ending of endings) {
    sizes.set(normalize(base + "it" + ending), [noun, "pequeño"]);
    if (vowel) sizes.set(normalize(noun.slice(0, -1) + (ending === "a" ? "ota" : "ote")), [noun, "grande"]);
  }
}
const common = new Set(
  "ser haber saber hablar cenar desayunar bañar ir venir salir llegar comprar vender hacer jugar leer escribir dormir estudiar comer beber vivir viajar visitar trabajar caminar llamar escuchar bailar cantar nadar cocinar sentir gustar traer dar poner poder buscar pedir decir abrir cerrar volver usar llevar pasar ayudar esperar correr".split(
    " ",
  ),
);

function nounGloss(raw: string, lang: SignLanguage) {
  const key = normalize(raw);
  if (/^cuant[ao]s?$/.test(key)) return ["cuánto"];
  const modifier = modifiers.get(key);
  if (modifier) return [modifier];
  if (Object.hasOwn(lang.words, key)) return [raw];
  const singular = key.replace(/s$/, "");
  const sized = sizes.get(singular);
  if (sized) return key === singular ? sized : [...sized, "plural"];
  if (/^(pequeñ|buen|much|poc)[ao]$/.test(singular)) return [singular.slice(0, -1) + "o"];
  if (singular === "grande") return ["grande"];
  if (key !== singular) {
    const base = [singular, key.replace(/es$/, ""), key.replace(/ces$/, "z")].find(
      (w) => w.length > 2 && Object.hasOwn(lang.words, w) && !person.has(w),
    );
    if (base) return [base, "plural"];
  }
  return [raw];
}

function verb(words: string[], i: number, expected: number | undefined, lang: SignLanguage, dated: boolean) {
  const raw = words[i]!;
  const next = words[i + 1];
  if (raw.length < 2 || raw.length > 32 || time.has(raw) || person.has(raw) || prefix.has(raw) || determiners.has(raw))
    return;
  const key = normalize(raw);
  if (sizes.has(key.replace(/s$/, "")) || modifiers.has(key)) return;
  const signed = Object.hasOwn(lang.words, key);
  if (
    signed &&
    (words.length === 1 ||
      (expected === undefined && !/^(como|bebe|cocina|desayuno|desayunó|cena|cenó|baño|bañó|tomo|tomó)$/.test(raw)))
  )
    return;
  if (raw === "ven" && i === 0 && (!next || /^(a|al|aquí|conmigo)$/.test(next))) return;
  if (raw === "bebe" && expected !== 2 && next !== "agua" && next !== "leche") return;
  if (raw === "como" && expected !== 0 && (!next || person.has(next) || !Object.hasOwn(lang.words, normalize(next))))
    return;
  if (/^(fui|fuiste|fue|fuimos|fueron)$/.test(raw) && next !== "a" && next !== "al") return;
  const score = features(words, i).reduce((sum, key) => sum + (scores[key] ?? 0), 0);
  const before = words[i - 1];
  if (expected === undefined && score <= 0 && raw !== "como" && before && !prefix.has(before) && !time.has(before))
    return;
  const known = (v: Reading) => Object.hasOwn(lang.words, normalize(v.lemma)) || common.has(v.lemma);
  let choices = readings(raw);
  if (!choices.length && key === raw && (expected !== undefined || dated || /(?:re|i)$/.test(raw))) {
    // Dictation can lose an acute accent. Recover it only against a known predicate.
    choices = [...raw].flatMap((c, i) => {
      const v = "aeiou".indexOf(c);
      return v < 0 ? [] : readings(raw.slice(0, i) + "áéíóú"[v] + raw.slice(i + 1)).filter(known);
    });
  }
  const candidates = choices.filter(
    (v) =>
      v.tense !== "gerund" &&
      v.tense !== "participle" &&
      (expected === undefined || v.person === expected) &&
      !(v.lemma === "ser" && (next === "a" || next === "al") && v.tense === "past") &&
      (known(v) ||
        expected !== undefined ||
        (words.length > 1 && score > 0) ||
        /(?:é|í|aste|iste|aron|ieron|ará|erá|irá|remos|rán)$/.test(raw)),
  );
  const preferred = candidates.filter(known);
  const pool = preferred.length ? preferred : candidates;
  const first = pool[0];
  if (!first || pool.some((v) => v.lemma !== first.lemma)) return;
  return { ...first, implicit: pool.every((v) => v.person === first.person) ? subjects[first.person] : undefined };
}

// Resolve attached object pronouns only against a known verb. For tú commands
// the regular affirmative form coincides with the third person present.
function attached(raw: string, lang: SignLanguage) {
  const match = /^(.{2,26}?)(me|te|nos)$/.exec(raw);
  if (!match) return;
  const stem = normalize(match[1]!);
  const target = objects.get(match[2]!)!;
  if (infinitives.has(stem)) return [stem, target];
  if (stem === "di") return ["decir", target];
  if (!/[áéíóú]/.test(raw) && stem.length > 2 && stem !== "ayuda") return;
  const command = readings(stem).find(
    (v) => v.tense === "present" && v.person === 2 && Object.hasOwn(lang.words, normalize(v.lemma)),
  );
  if (command) return [command.lemma, target];
}

export function spanishClause(words: string[], lang: SignLanguage, previous: string[]) {
  const lower = [...previous, ...words].map((w) => w.toLowerCase());
  const result: string[] = [];
  for (let i = 1; i < lower.length; i++) {
    if (/^c[oó]mo$/.test(lower[i - 1]!) && lower[i] === "estas") lower[i] = "estás";
    if (/^d[oó]nde$/.test(lower[i - 1]!) && lower[i] === "esta") lower[i] = "está";
  }
  const dated = lower.some(
    (w, i) =>
      (time.has(w) && !(w === "mañana" && lower[i - 1] === "la")) ||
      (/^(semana|mes|año)$/.test(w) &&
        (/^pasad[oa]$/.test(lower[i + 1] ?? "") || /^próxim[oa]$/.test(lower[i - 1] ?? ""))),
  );
  const first = previous.length;
  let expected = lower
    .slice(0, previous.length)
    .map((w) => person.get(w))
    .reverse()
    .find((p) => p !== undefined);
  let predicate = false;
  let implicit: string | undefined;
  const recipients = new Map<number, string>();
  for (let i = first; i < lower.length; i++) {
    const raw = lower[i]!;
    const before = lower[i - 1];
    const next = lower[i + 1];
    if ((raw === "por" && next === "favor") || (raw === "de" && next === "nada")) continue;
    if (raw === "que" && i === 0 && next) {
      result.push("qué");
      continue;
    }
    if (raw === "como" && (next === "estás" || next === "te" || next === "puedo")) {
      lower[i] = "cómo";
      result.push("cómo");
      continue;
    }
    if (/^buen[ao]s$/.test(raw) && next && /^(días|dias|tardes|noches)$/.test(next)) {
      result.push("bueno", next === "dias" ? "día" : next.slice(0, -1));
      i++;
      continue;
    }
    if (
      raw === "a" &&
      next &&
      /^(mí|ti|nosotr[oa]s)$/.test(next) &&
      /^(no )?(me|te|nos) gust/.test(lower.slice(i + 2, i + 5).join(" "))
    ) {
      i++;
      continue;
    }
    if (objects.has(raw) && next && readings(next).some((r) => r.lemma === "gustar")) {
      const negated = i > first && before === "no";
      if (negated) result.pop();
      result.push(objects.get(raw)!);
      if (negated) result.push("no");
      expected = undefined;
      continue;
    }
    if (
      (raw === "me" && next === "llamo") ||
      (raw === "te" && next === "llamas") ||
      (raw === "se" && next === "llama")
    ) {
      if (raw !== "se") result.push(raw === "me" ? "mi" : "tuyo");
      result.push("nombre");
      result.push(...words.slice(i - first + 2));
      break;
    }
    const destination = result.at(-1) === "ir" || (result.at(-2) === "ir" && /^(pasado|futuro)$/.test(result.at(-1)!));
    if ((raw === "a" || raw === "al") && destination && next && !person.has(next) && !infinitives.has(next)) continue;
    if (raw === "tu" && next && Object.hasOwn(lang.words, normalize(next)) && !infinitives.has(next)) {
      result.push("tuyo");
      continue;
    }
    if (raw === "hay") {
      result.push("haber");
      continue;
    }
    if (objects.has(raw) && next) {
      const verbs = readings(next);
      const modal = verbs.some((v) => v.lemma === "poder" || v.lemma === "querer");
      if (modal && transitive.has(lower[i + 2] ?? "")) {
        recipients.set(i + 2, objects.get(raw)!);
        continue;
      }
      if (verbs.some((v) => transitive.has(v.lemma) && subjects[v.person] !== objects.get(raw))) {
        recipients.set(i + 1, objects.get(raw)!);
        continue;
      }
    }
    if (person.has(raw)) {
      expected = person.get(raw);
      if (raw === "yo" && next && readings(next).some((v) => v.person === 3)) expected = 3;
    }
    if (
      determiners.has(raw) &&
      next &&
      !person.has(next) &&
      (raw === "el" || Object.hasOwn(lang.words, normalize(next)) || nounGloss(next, lang).length > 1)
    )
      continue;
    const recipient = recipients.get(i);
    const nominal = before && (determiners.has(before) || /^(al|del|mi|su|nuestro|tu)$/.test(before));
    const v = nominal ? undefined : verb(lower, i, expected, lang, dated);
    if (!v) {
      const split = !nominal && !Object.hasOwn(lang.words, normalize(raw)) ? attached(raw, lang) : undefined;
      const nouns = split ?? nounGloss(words[i - first]!, lang);
      const adjective = next === "es" || next === "son" ? lower[i + 2] : next;
      if (nouns[1] === "pequeño" && /^(pequeñ[ao]s?|chiquit[ao]s?|grandes?)$/.test(adjective ?? "")) {
        result.push(nouns[0]!, ...nouns.slice(2));
      } else result.push(...nouns);
      if (recipient) result.push(recipient);
      continue;
    }
    if (
      !predicate &&
      expected === undefined &&
      v.implicit &&
      [0, 1, 3].includes(v.person) &&
      lower.slice(0, i).every((w) => time.has(w) || prefix.has(w)) &&
      !lower.some((w) => person.has(w))
    ) {
      implicit = v.implicit;
    }
    let lemma = v.lemma;
    let tense = v.tense;
    const target = lower[i + 2];
    if (lemma === "ir" && next === "a" && tense === "present" && target && infinitives.has(target)) {
      lemma = target;
      tense = "future";
      i += 2;
    } else if (next && (lemma === "estar" || lemma === "haber")) {
      const form = readings(next).find((r) => r.tense === (lemma === "estar" ? "gerund" : "participle"));
      if (form) {
        if (lemma === "haber" && tense === "present") tense = "past";
        lemma = form.lemma;
        i++;
      }
    }
    if (lemma !== "ser" || tense !== "present" || !next) result.push(lemma);
    if (recipient) result.push(recipient);
    if (!dated && (tense === "past" || tense === "future")) result.push(tense === "past" ? "pasado" : "futuro");
    predicate = true;
    expected = undefined;
  }
  if (implicit) result.unshift(implicit);
  return result;
}
