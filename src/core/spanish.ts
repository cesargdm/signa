import { normalize } from "./translate";
import type { SignLanguage } from "./types";
import { features, readings, infinitives, type Reading } from "./morphology";
import weights from "../languages/context.json";

const scores: Record<string, number> = weights;
const subjects = ["yo", "tú", "él", "nosotros", "vosotros", "ellos"];
const person = new Map([...subjects.map((s, i) => [s, i] as const),
  ["ella", 2], ["usted", 2], ["nosotras", 3], ["ellas", 5], ["ustedes", 5]]);
const time = new Set("ayer anteayer antier hoy mañana anoche ahora lunes martes miércoles jueves viernes sábado domingo".split(" "));
const prefix = new Set("no nunca ya también tampoco me te se lo la les le nos siempre solo cómo dónde cuándo qué por".split(" "));
const determiners = new Set("el la los las un una unos unas".split(" "));
const diminutives = new Map<string, string>();
for (const noun of "perro gato conejo pollo pato oso pájaro cerdo caballo vaca rana tortuga casa mesa silla taza plato libro vaso coche carro pelota zapato puerta manzana pastel pez pan ratón niño niña hermano hermana hijo hija amigo amiga abuelo abuela".split(" ")) {
  const vowel = noun.match(/[oa]$/)?.[0];
  const stem = vowel ? noun.slice(0, -1).replace(/c$/, "qu").replace(/g$/, "gu") : noun;
  const base = stem === "pez" ? "pec" : stem === "pan" ? "panec" : stem;
  diminutives.set(normalize(base + "it" + (vowel ?? "o")), noun);
  if (/^(perro|gato|conejo|pollo|pato|oso|pájaro|cerdo)$/.test(noun)) diminutives.set(normalize(base + "ita"), noun);
}
const common = new Set("haber saber hablar cenar desayunar bañar ir venir salir llegar comprar vender hacer jugar leer escribir dormir estudiar comer beber vivir viajar visitar trabajar caminar llamar escuchar bailar cantar nadar cocinar sentir gustar traer dar poner poder buscar pedir decir abrir cerrar volver usar llevar pasar ayudar esperar correr".split(" "));

function nounGloss(raw: string, lang: SignLanguage) {
  const key = normalize(raw);
  if (Object.hasOwn(lang.words, key)) return [raw];
  const singular = key.replace(/s$/, "");
  const noun = diminutives.get(singular);
  if (noun) return [noun, "pequeño", ...(key === singular ? [] : ["plural"])];
  if (singular === "pequeña" || singular === "pequeño") return ["pequeño"];
  if (key !== singular) {
    const base = [singular, key.replace(/es$/, ""), key.replace(/ces$/, "z")]
      .find(w => w.length > 2 && Object.hasOwn(lang.words, w) && !person.has(w));
    if (base) return [base, "plural"];
  }
  return [raw];
}

function verb(words: string[], i: number, expected: number | undefined, lang: SignLanguage, dated: boolean) {
  const raw = words[i]!;
  const next = words[i + 1];
  if (raw.length < 2 || raw.length > 32 || time.has(raw) || person.has(raw) || prefix.has(raw) || determiners.has(raw)) return;
  const key = normalize(raw);
  if (diminutives.has(key.replace(/s$/, ""))) return;
  const signed = Object.hasOwn(lang.words, key);
  if (signed && (words.length === 1 || !/^(cocina|desayuno|desayunó|cena|cenó|baño|bañó|tomo|tomó)$/.test(raw))) return;
  if (raw === "como" && expected !== 0 && (!next || person.has(next) || !Object.hasOwn(lang.words, normalize(next)))) return;
  if (/^(fui|fuiste|fue|fuimos|fueron)$/.test(raw) && next !== "a" && next !== "al") return;
  const score = features(words, i).reduce((sum, key) => sum + (scores[key] ?? 0), 0);
  const before = words[i - 1];
  if (expected === undefined && score <= 0 && raw !== "como" && before && !prefix.has(before) && !time.has(before)) return;
  const known = (v: Reading) => Object.hasOwn(lang.words, normalize(v.lemma)) || common.has(v.lemma);
  let choices = readings(raw);
  if (!choices.length && key === raw && (expected !== undefined || dated || /(?:re|i)$/.test(raw))) {
    // Dictation can lose an acute accent. Recover it only against a known predicate.
    choices = [...raw].flatMap((c, i) => {
      const v = "aeiou".indexOf(c);
      return v < 0 ? [] : readings(raw.slice(0, i) + "áéíóú"[v] + raw.slice(i + 1)).filter(known);
    });
  }
  const candidates = choices.filter(v => v.tense !== "gerund" && v.tense !== "participle" &&
    (expected === undefined || v.person === expected) &&
    (known(v) || expected !== undefined || words.length > 1 && score > 0 || /(?:é|í|aste|iste|aron|ieron|ará|erá|irá|remos|rán)$/.test(raw)));
  const preferred = candidates.filter(known);
  const pool = preferred.length ? preferred : candidates;
  const first = pool[0];
  if (!first || pool.some(v => v.lemma !== first.lemma)) return;
  return { ...first, implicit: pool.every(v => v.person === first.person) ? subjects[first.person] : undefined };
}

export function spanishClause(words: string[], lang: SignLanguage, previous: string[]) {
  const lower = [...previous, ...words].map(w => w.toLowerCase());
  const result: string[] = [];
  const dated = lower.some((w, i) => (time.has(w) && !(w === "mañana" && lower[i - 1] === "la")) ||
    /^(semana|mes|año)$/.test(w) && (/^pasad[oa]$/.test(lower[i + 1] ?? "") || /^próxim[oa]$/.test(lower[i - 1] ?? "")));
  let expected = lower.slice(0, previous.length).map(w => person.get(w)).reverse().find(p => p !== undefined);
  let predicate = false;
  let implicit: string | undefined;
  for (let i = previous.length; i < lower.length; i++) {
    const raw = lower[i]!;
    const before = lower[i - 1];
    const next = lower[i + 1];
    if (person.has(raw)) expected = person.get(raw);
    if (determiners.has(raw) && next && !person.has(next) &&
        (raw === "el" || Object.hasOwn(lang.words, normalize(next)) || nounGloss(next, lang).length > 1)) continue;
    const nominal = before && (determiners.has(before) || /^(al|del|mi|su|nuestro|tu)$/.test(before));
    const v = nominal ? undefined : verb(lower, i, expected, lang, dated);
    if (!v) {
      result.push(...nounGloss(words[i - previous.length]!, lang));
      continue;
    }
    if (!predicate && expected === undefined && v.implicit && [0, 1, 3].includes(v.person) &&
        lower.slice(0, i).every(w => time.has(w) || prefix.has(w)) && !lower.some(w => person.has(w))) {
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
      const form = readings(next).find(r => r.tense === (lemma === "estar" ? "gerund" : "participle"));
      if (form) {
        if (lemma === "haber" && tense === "present") tense = "past";
        lemma = form.lemma;
        i++;
      }
    }
    result.push(lemma);
    if (!dated && (tense === "past" || tense === "future")) result.push(tense === "past" ? "pasado" : "futuro");
    predicate = true;
    expected = undefined;
  }
  if (implicit) result.unshift(implicit);
  return result;
}
