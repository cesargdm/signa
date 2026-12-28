import nlp from "compromise";
import type { SignLanguage } from "./types";

type Term = { id: string; normal: string };
type Predicate = {
  terms: Term[];
  verb: { root: string; infinitive: string; grammar: { tense: string; form: string } };
};

const date = /^(yesterday|tomorrow|today|tonight|now|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
const relative = /^(last|this|next)$/i;
const period = /^(week|month|year|morning|afternoon|evening|night)$/i;

function timeTopic(words: string[]) {
  const i = words.findIndex((w, i) => date.test(w) || (period.test(w) && relative.test(words[i - 1] ?? "")));
  if (i < 0) return;
  const before = words[i - 1] ?? "";
  const start = relative.test(before) ? i - 1 : i;
  const end = /^(morning|afternoon|evening|night)$/i.test(words[i + 1] ?? "") ? i + 2 : i + 1;
  return { start, end };
}

// ASL University, "Time first". Keep time expressions together and preserve modal verbs.
export function englishClause(text: string, previous: string[], language: SignLanguage) {
  const input = text.replaceAll("’", "'").replace(/\bthank you\b/gi, "thanks");
  const doc = nlp(input);
  doc.contractions().expand();
  const terms = doc.json().flatMap((sentence) => sentence.terms);
  const predicates: Predicate[] = doc.verbs().json();
  const output = new Map(terms.map((t) => [t.id, t.text]));
  const time = timeTopic(terms.map((t) => t.normal));
  const topic: string[] = [];
  if (time && predicates.length) {
    for (const term of terms.slice(time.start, time.end)) {
      topic.push(term.text);
      output.delete(term.id);
    }
  }
  const dated = time || timeTopic(previous);
  const question = /^(?:(where|why|how|when|what)\s+)?(did|does|do|will)\b/i.test(text.trim());
  for (const [index, { terms: group, verb }] of predicates.entries()) {
    const head = group.find((t) => t.normal === verb.root.toLowerCase());
    if (!head || !/^[a-z]+$/i.test(verb.infinitive)) continue;
    const { tense, form } = verb.grammar;
    const marker = tense === "PastTense" ? "past" : tense === "FutureTense" ? "will" : undefined;
    if (!dated && marker && !topic.includes(marker)) topic.push(marker);
    const inverted =
      question &&
      index === 0 &&
      predicates.length > 1 &&
      (verb.infinitive === "do" || (dated && verb.infinitive === "will"));
    if (inverted || (verb.infinitive === "be" && terms.length > 2)) output.delete(head.id);
    else output.set(head.id, verb.infinitive);
    if (form === "modal-infinitive") continue;
    for (const aux of group) {
      if (form === "auxiliary-future" && /^(going|to)$/.test(aux.normal)) output.delete(aux.id);
      if (aux !== head && /^(is|am|are|was|were|be|been|do|did|does|have|had|has|will)$/.test(aux.normal))
        output.delete(aux.id);
    }
  }
  for (const [i, term] of terms.entries()) {
    const next = terms[i + 1];
    const before = terms[i - 1]?.normal ?? "";
    if (term.normal === "thanks") output.set(term.id, "thanks");
    if (term.normal === "hi") output.set(term.id, "hello");
    if (term.normal === "bye") output.set(term.id, "goodbye");
    if (term.normal === "us" && term.text !== "US") output.set(term.id, "we");
    if (term.normal === "them") output.set(term.id, "they");
    if (term.normal === "him") output.set(term.id, "he");
    if (term.normal === "her" && !next?.tags.includes("Noun")) output.set(term.id, "she");
    if (term.normal === "puppy") output.set(term.id, "small dog");
    const destination = next?.normal === "the" ? terms[i + 2] : next;
    if (
      term.normal === "to" &&
      i &&
      output.get(terms[i - 1]!.id) === "go" &&
      /^(school|work|bathroom|sleep)$/.test(destination?.normal ?? "")
    )
      output.delete(term.id);
    if (term.normal === "at" && next && /^(school|work)$/.test(next.normal)) output.delete(term.id);
    const count = Object.hasOwn(language.words, before) && /^\d+$/.test(language.words[before]!.gloss);
    if ((count || /^\d+$/.test(before)) && term.tags.includes("Plural") && term.normal.endsWith("s")) {
      const singular = term.normal.slice(0, -1);
      if (Object.hasOwn(language.words, singular)) output.set(term.id, singular);
    }
    if (term.normal === "everyone" || term.normal === "everybody") output.set(term.id, "all");
    // "I'd like a coffee" asks for one.
    if (term.normal === "would" && next?.normal === "like") {
      output.delete(term.id);
      output.set(next.id, "want");
      continue;
    }
    if (term.normal === "like" && before === "would") continue;
    if (term.normal === "of") output.delete(term.id);
    if (term.normal === "i" && terms.length > 1) output.set(term.id, "me");
    if (terms.length > 1 && /^(the|a|an)$/.test(term.normal) && term.tags.includes("Determiner"))
      output.delete(term.id);
    if (
      term.normal === "little" &&
      next?.tags.includes("Noun") &&
      !/^(time|money|water|food|help|pizza)$/.test(next.normal)
    )
      output.set(term.id, "small");
    if (term.normal === "to" && next?.tags.includes("Infinitive") && !term.tags.includes("Particle"))
      output.delete(term.id);
    if (term.normal === "on" && next?.tags.includes("WeekDay")) output.delete(term.id);
    if (term.normal === "right" && next?.normal === "now") output.delete(term.id);
  }
  return [...topic, ...output.values()];
}
