// Lightweight, zero-dependency Spanish and English morphological lemmatization for sign lookup.
// Resolves inflected word forms (verb conjugations, plurals, gender, comparatives, participles, enclitics)
// to base lemmas already present in the cited sign dictionary.

const dict = <T>(entries: Record<string, T>): Record<string, T> => Object.assign(Object.create(null), entries);

const EN_CONTRACTIONS: Record<string, string[]> = dict({
  "i'm": ["i", "am"],
  "i've": ["i", "have"],
  "i'll": ["i", "will"],
  "i'd": ["i", "would"],
  "you're": ["you", "are"],
  "you've": ["you", "have"],
  "you'll": ["you", "will"],
  "you'd": ["you", "would"],
  "he's": ["he", "is"],
  "he'll": ["he", "will"],
  "he'd": ["he", "would"],
  "she's": ["she", "is"],
  "she'll": ["she", "will"],
  "she'd": ["she", "would"],
  "it's": ["it", "is"],
  "it'll": ["it", "will"],
  "we're": ["we", "are"],
  "we've": ["we", "have"],
  "we'll": ["we", "will"],
  "we'd": ["we", "would"],
  "they're": ["they", "are"],
  "they've": ["they", "have"],
  "they'll": ["they", "will"],
  "they'd": ["they", "would"],
  "that's": ["that", "is"],
  "there's": ["there", "is"],
  "here's": ["here", "is"],
  "what's": ["what", "is"],
  "who's": ["who", "is"],
  "where's": ["where", "is"],
  "let's": ["let", "us"],
  "don't": ["do", "not"],
  "doesn't": ["does", "not"],
  "didn't": ["did", "not"],
  "can't": ["can", "not"],
  cannot: ["can", "not"],
  "won't": ["will", "not"],
  "wouldn't": ["would", "not"],
  "couldn't": ["could", "not"],
  "shouldn't": ["should", "not"],
  "mustn't": ["must", "not"],
  "isn't": ["is", "not"],
  "aren't": ["are", "not"],
  "wasn't": ["was", "not"],
  "weren't": ["were", "not"],
  "haven't": ["have", "not"],
  "hasn't": ["has", "not"],
  "hadn't": ["had", "not"],
});

const EN_IRREGULAR: Record<string, string> = dict({
  // Irregular verbs
  am: "be",
  is: "be",
  are: "be",
  was: "be",
  were: "be",
  been: "be",
  being: "be",
  has: "have",
  had: "have",
  having: "have",
  does: "do",
  did: "do",
  done: "do",
  went: "go",
  gone: "go",
  goes: "go",
  came: "come",
  coming: "come",
  saw: "see",
  seen: "see",
  ate: "eat",
  eaten: "eat",
  drank: "drink",
  drunk: "drink",
  gave: "give",
  given: "give",
  took: "take",
  taken: "take",
  made: "make",
  making: "make",
  said: "say",
  got: "get",
  gotten: "get",
  knew: "know",
  known: "know",
  thought: "think",
  bought: "buy",
  brought: "bring",
  caught: "catch",
  taught: "teach",
  fought: "fight",
  sought: "seek",
  found: "find",
  told: "tell",
  sold: "sell",
  felt: "feel",
  left: "leave",
  kept: "keep",
  slept: "sleep",
  swept: "sweep",
  wept: "weep",
  met: "meet",
  fed: "feed",
  led: "lead",
  bled: "bleed",
  sped: "speed",
  built: "build",
  sent: "send",
  spent: "spend",
  lent: "lend",
  bent: "bend",
  held: "hold",
  stood: "stand",
  understood: "understand",
  sat: "sit",
  ran: "run",
  swam: "swim",
  swum: "swim",
  sang: "sing",
  sung: "sing",
  rang: "ring",
  rung: "ring",
  began: "begin",
  begun: "begin",
  sank: "sink",
  sunk: "sink",
  shrank: "shrink",
  shrunk: "shrink",
  spoke: "speak",
  spoken: "speak",
  broke: "break",
  broken: "break",
  chose: "choose",
  chosen: "choose",
  stole: "steal",
  stolen: "steal",
  woke: "wake",
  woken: "wake",
  froze: "freeze",
  frozen: "freeze",
  drove: "drive",
  driven: "drive",
  rode: "ride",
  ridden: "ride",
  wrote: "write",
  written: "write",
  rose: "rise",
  risen: "rise",
  bit: "bite",
  bitten: "bite",
  hid: "hide",
  hidden: "hide",
  fell: "fall",
  fallen: "fall",
  blew: "blow",
  blown: "blow",
  grew: "grow",
  grown: "grow",
  threw: "throw",
  thrown: "throw",
  flew: "fly",
  flown: "fly",
  drew: "draw",
  drawn: "draw",
  wore: "wear",
  worn: "wear",
  tore: "tear",
  torn: "tear",
  swore: "swear",
  sworn: "swear",
  won: "win",
  lost: "lose",
  heard: "hear",
  meant: "mean",
  paid: "pay",
  laid: "lay",
  dug: "dig",
  hung: "hang",
  stuck: "stick",
  struck: "strike",
  swung: "swing",
  stung: "sting",
  lit: "light",
  shot: "shoot",
  slid: "slide",
  shook: "shake",
  shaken: "shake",
  forgave: "forgive",
  forgiven: "forgive",
  forgot: "forget",
  forgotten: "forget",
  // Irregular plurals & comparatives
  men: "man",
  women: "woman",
  children: "child",
  people: "person",
  feet: "foot",
  teeth: "tooth",
  geese: "goose",
  mice: "mouse",
  lice: "louse",
  oxen: "ox",
  knives: "knife",
  wives: "wife",
  lives: "life",
  leaves: "leaf",
  wolves: "wolf",
  halves: "half",
  loaves: "loaf",
  shelves: "shelf",
  thieves: "thief",
  calves: "calf",
  better: "good",
  best: "good",
  worse: "bad",
  worst: "bad",
  farther: "far",
  farthest: "far",
  further: "far",
  furthest: "far",
  elder: "old",
  eldest: "old",
});

const ES_IRREGULAR: Record<string, string> = dict({
  // ser / ir
  soy: "ser",
  eres: "ser",
  es: "ser",
  somos: "ser",
  son: "ser",
  era: "ser",
  eras: "ser",
  eramos: "ser",
  eran: "ser",
  sea: "ser",
  sean: "ser",
  siendo: "ser",
  sido: "ser",
  voy: "ir",
  vas: "ir",
  va: "ir",
  vamos: "ir",
  van: "ir",
  iba: "ir",
  ibas: "ir",
  ibamos: "ir",
  iban: "ir",
  vaya: "ir",
  vayan: "ir",
  yendo: "ir",
  fui: "ir",
  fue: "ir",
  fuimos: "ir",
  fueron: "ir",
  ire: "ir",
  ira: "ir",
  // estar
  estoy: "estar",
  estas: "estar",
  esta: "estar",
  estamos: "estar",
  estan: "estar",
  estuve: "estar",
  estuvo: "estar",
  estuvimos: "estar",
  estuvieron: "estar",
  este: "estar",
  esten: "estar",
  // tener
  tengo: "tener",
  tienes: "tener",
  tiene: "tener",
  tenemos: "tener",
  tienen: "tener",
  tuve: "tener",
  tuvo: "tener",
  tuvimos: "tener",
  tuvieron: "tener",
  tendre: "tener",
  tendra: "tener",
  tendria: "tener",
  tenga: "tener",
  tengan: "tener",
  // hacer
  hago: "hacer",
  haces: "hacer",
  hace: "hacer",
  hacemos: "hacer",
  hacen: "hacer",
  hice: "hacer",
  hizo: "hacer",
  hicimos: "hacer",
  hicieron: "hacer",
  hare: "hacer",
  hara: "hacer",
  haria: "hacer",
  haga: "hacer",
  hagan: "hacer",
  hecho: "hacer",
  // poder
  puedo: "poder",
  puedes: "poder",
  puede: "poder",
  podemos: "poder",
  pueden: "poder",
  pude: "poder",
  pudo: "poder",
  pudimos: "poder",
  pudieron: "poder",
  podre: "poder",
  podra: "poder",
  podria: "poder",
  pueda: "poder",
  puedan: "poder",
  pudiendo: "poder",
  // querer
  quiero: "querer",
  quieres: "querer",
  quiere: "querer",
  queremos: "querer",
  quieren: "querer",
  quise: "querer",
  quiso: "querer",
  quisimos: "querer",
  quisieron: "querer",
  querre: "querer",
  querra: "querer",
  quiera: "querer",
  quieran: "querer",
  // saber / conocer
  se: "saber",
  sabes: "saber",
  sabe: "saber",
  sabemos: "saber",
  saben: "saber",
  supe: "saber",
  supo: "saber",
  supimos: "saber",
  supieron: "saber",
  sabre: "saber",
  sabra: "saber",
  sepa: "saber",
  sepan: "saber",
  conozco: "conocer",
  conozca: "conocer",
  conozcan: "conocer",
  // decir
  digo: "decir",
  dices: "decir",
  dice: "decir",
  decimos: "decir",
  dicen: "decir",
  dije: "decir",
  dijo: "decir",
  dijimos: "decir",
  dijeron: "decir",
  dire: "decir",
  dira: "decir",
  diria: "decir",
  diga: "decir",
  digan: "decir",
  diciendo: "decir",
  dicho: "decir",
  // venir
  vengo: "venir",
  vienes: "venir",
  viene: "venir",
  venimos: "venir",
  vienen: "venir",
  vine: "venir",
  vino: "venir",
  vinimos: "venir",
  vinieron: "venir",
  vendre: "venir",
  vendra: "venir",
  venga: "venir",
  vengan: "venir",
  viniendo: "venir",
  // ver / dar / poner / salir / traer / oir / caer
  veo: "ver",
  ves: "ver",
  ve: "ver",
  vemos: "ver",
  ven: "ver",
  vi: "ver",
  vio: "ver",
  vimos: "ver",
  vieron: "ver",
  veia: "ver",
  veian: "ver",
  visto: "ver",
  doy: "dar",
  das: "dar",
  da: "dar",
  damos: "dar",
  dan: "dar",
  di: "dar",
  dio: "dar",
  dimos: "dar",
  dieron: "dar",
  de: "dar",
  den: "dar",
  pongo: "poner",
  pones: "poner",
  pone: "poner",
  puse: "poner",
  puso: "poner",
  pusimos: "poner",
  pusieron: "poner",
  pondre: "poner",
  pondra: "poner",
  ponga: "poner",
  puesto: "poner",
  salgo: "salir",
  sales: "salir",
  sale: "salir",
  saldre: "salir",
  saldra: "salir",
  salga: "salir",
  traigo: "traer",
  traje: "traer",
  trajo: "traer",
  trajimos: "traer",
  trajeron: "traer",
  traiga: "traer",
  oigo: "oir",
  oyes: "oir",
  oye: "oir",
  oyen: "oir",
  oyo: "oir",
  oyeron: "oir",
  oyendo: "oir",
  oiga: "oir",
  caigo: "caer",
  cayo: "caer",
  cayeron: "caer",
  cayendo: "caer",
  caiga: "caer",
  // Common stem-changers
  duermo: "dormir",
  duermes: "dormir",
  duerme: "dormir",
  duermen: "dormir",
  durmio: "dormir",
  durmieron: "dormir",
  durmiendo: "dormir",
  muero: "morir",
  mueres: "morir",
  muere: "morir",
  mueren: "morir",
  murio: "morir",
  murieron: "morir",
  muriendo: "morir",
  muerto: "morir",
  pienso: "pensar",
  piensas: "pensar",
  piensa: "pensar",
  piensan: "pensar",
  piense: "pensar",
  piensen: "pensar",
  entiendo: "entender",
  entiendes: "entender",
  entiende: "entender",
  entienden: "entender",
  empiezo: "empezar",
  empiezas: "empezar",
  empieza: "empezar",
  empiezan: "empezar",
  comienzo: "comenzar",
  comienzas: "comenzar",
  comienza: "comenzar",
  comienzan: "comenzar",
  juego: "jugar",
  juegas: "jugar",
  juega: "jugar",
  juegan: "jugar",
  juegue: "jugar",
  encuentro: "encontrar",
  encuentras: "encontrar",
  encuentra: "encontrar",
  encuentran: "encontrar",
  vuelvo: "volver",
  vuelves: "volver",
  vuelve: "volver",
  vuelven: "volver",
  vuelto: "volver",
  pido: "pedir",
  pides: "pedir",
  pide: "pedir",
  piden: "pedir",
  pidio: "pedir",
  pidieron: "pedir",
  pidiendo: "pedir",
  sigo: "seguir",
  sigues: "seguir",
  sigue: "seguir",
  siguen: "seguir",
  siguio: "seguir",
  siguiendo: "seguir",
  siento: "sentir",
  sientes: "sentir",
  siente: "sentir",
  sienten: "sentir",
  sintio: "sentir",
  sintiendo: "sentir",
  abierto: "abrir",
  abierta: "abrir",
  escrito: "escribir",
  escrita: "escribir",
  roto: "romper",
  rota: "romper",
  leo: "leer",
  lees: "leer",
  lee: "leer",
  leen: "leer",
  leyo: "leer",
  leyeron: "leer",
  leyendo: "leer",
  creo: "creer",
  crees: "creer",
  cree: "creer",
  creen: "creer",
  creyo: "creer",
  creyendo: "creer",
  // Common irregular adjectives/comparatives
  mejores: "mejor",
  peores: "peor",
  mayores: "mayor",
  menores: "menor",
});

// Ordered longest-first so `-ábamos` matches before `-mos`, `-ieron` before `-on`, etc.
const ES_VERB_AR = [
  "abamos",
  "ariamos",
  "aramos",
  "aremos",
  "arian",
  "arias",
  "asteis",
  "abais",
  "areis",
  "ando",
  "aron",
  "amos",
  "aban",
  "abas",
  "aria",
  "aran",
  "aras",
  "aste",
  "ados",
  "adas",
  "ado",
  "ada",
  "aba",
  "are",
  "ara",
  "ais",
  "eis",
  "an",
  "as",
  "en",
  "es",
  "o",
  "a",
  "e",
];
const ES_VERB_ER_IR = [
  "ieramos",
  "iesemos",
  "eriamos",
  "iriamos",
  "eremos",
  "iremos",
  "iamos",
  "iendo",
  "ieron",
  "erian",
  "irian",
  "erias",
  "irias",
  "isteis",
  "imos",
  "emos",
  "ian",
  "ias",
  "eria",
  "iria",
  "eran",
  "iran",
  "eras",
  "iras",
  "iste",
  "idos",
  "idas",
  "ido",
  "ida",
  "ia",
  "ere",
  "ire",
  "era",
  "ira",
  "io",
  "en",
  "es",
  "an",
  "as",
  "o",
  "e",
  "a",
  "i",
];
const ES_ENCLITICS = [
  "melos",
  "melas",
  "telos",
  "telas",
  "selos",
  "selas",
  "noslo",
  "nosla",
  "melo",
  "mela",
  "telo",
  "tela",
  "selo",
  "sela",
  "los",
  "las",
  "les",
  "nos",
  "me",
  "te",
  "se",
  "lo",
  "la",
  "le",
];

/** Expands English contractions while preserving each token's original source-word index. */
export function expandEnglishWithSpans(
  tokens: string[],
  hasWord: (w: string) => boolean,
): { text: string; word: number }[] {
  const out: { text: string; word: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i]!;
    if (raw.includes("'")) {
      const collapsed = raw.replace(/'/g, "");
      if (i + 1 < tokens.length && hasWord(`${collapsed} ${tokens[i + 1]}`)) {
        out.push({ text: collapsed, word: i });
        continue;
      }
      const expanded = EN_CONTRACTIONS[raw];
      if (expanded) {
        for (const part of expanded) out.push({ text: part, word: i });
        continue;
      }
      if (raw.endsWith("'s") && raw.length > 2) {
        out.push({ text: raw.slice(0, -2), word: i });
        continue;
      }
      out.push({ text: collapsed, word: i });
      continue;
    }
    const expanded = EN_CONTRACTIONS[raw];
    if (expanded && !hasWord(raw)) {
      for (const part of expanded) out.push({ text: part, word: i });
    } else {
      out.push({ text: raw, word: i });
    }
  }
  return out;
}

/** Expands English contractions (e.g. "don't" -> ["do", "not"]) when a multi-word form like "dont know" isn't matched. */
export function expandEnglishContractions(tokens: string[], hasWord: (w: string) => boolean): string[] {
  return expandEnglishWithSpans(tokens, hasWord).map((t) => t.text);
}

/** Finds a dictionary base lemma for an inflected English word, or undefined if none matches. */
export function lemmatizeEn(word: string, has: (w: string) => boolean): string | undefined {
  if (word.length < 2) return undefined;
  const irr = EN_IRREGULAR[word];
  if (irr && has(irr)) return irr;

  const tryBase = (cand: string) => (cand.length >= 2 && has(cand) ? cand : undefined);

  // Plurals & 3rd-person singular (-ies, -ves, -es, -s)
  if (word.endsWith("ies") && word.length > 4) {
    const hit = tryBase(word.slice(0, -3) + "y");
    if (hit) return hit;
  }
  if (word.endsWith("ves") && word.length > 4) {
    const hit = tryBase(word.slice(0, -3) + "f") ?? tryBase(word.slice(0, -3) + "fe");
    if (hit) return hit;
  }
  if (word.endsWith("es") && word.length > 3) {
    const hit = tryBase(word.slice(0, -2)) ?? tryBase(word.slice(0, -1));
    if (hit) return hit;
  }
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) {
    const hit = tryBase(word.slice(0, -1));
    if (hit) return hit;
  }

  // English CVC stems double before vowel suffixes (hop -> hopping, hat -> hatted),
  // so an undoubled CVC stem prefers silent-e restoration (hoping -> hope, hated -> hate, cared -> care).
  const matchVowelSuffixStem = (stem: string) => {
    const prefersSilentE = stem.length >= 2 && /(?:^|[^aeiou])[aeiou][bcdfghjklmnpqrstvz]$/.test(stem);
    return (
      (prefersSilentE ? (tryBase(stem + "e") ?? tryBase(stem)) : (tryBase(stem) ?? tryBase(stem + "e"))) ??
      (stem.length >= 3 && stem.at(-1) === stem.at(-2) ? tryBase(stem.slice(0, -1)) : undefined)
    );
  };

  // Past / participle (-ied, -ed)
  if (word.endsWith("ied") && word.length > 4) {
    const hit = tryBase(word.slice(0, -3) + "y");
    if (hit) return hit;
  }
  if (word.endsWith("ed") && word.length > 4) {
    const hit = matchVowelSuffixStem(word.slice(0, -2));
    if (hit) return hit;
  }

  // Gerund / present participle (-ing)
  if (word.endsWith("ing") && word.length > 5) {
    const stem = word.slice(0, -3);
    const hit = matchVowelSuffixStem(stem) ?? (stem.endsWith("y") ? tryBase(stem.slice(0, -1) + "ie") : undefined);
    if (hit) return hit;
  }

  // Comparatives / superlatives (-ier, -iest, -er, -est)
  if (word.endsWith("ier") && word.length > 4) {
    const hit = tryBase(word.slice(0, -3) + "y");
    if (hit) return hit;
  }
  if (word.endsWith("iest") && word.length > 5) {
    const hit = tryBase(word.slice(0, -4) + "y");
    if (hit) return hit;
  }
  if (word.endsWith("er") && word.length > 4) {
    const hit = matchVowelSuffixStem(word.slice(0, -2));
    if (hit) return hit;
  }
  if (word.endsWith("est") && word.length > 5) {
    const hit = matchVowelSuffixStem(word.slice(0, -3));
    if (hit) return hit;
  }

  // Adverbs (-ily, -ly)
  if (word.endsWith("ily") && word.length > 5) {
    const hit = tryBase(word.slice(0, -3) + "y");
    if (hit) return hit;
  }
  if (word.endsWith("ly") && word.length > 4) {
    const hit = tryBase(word.slice(0, -2)) ?? tryBase(word.slice(0, -2) + "le");
    if (hit) return hit;
  }
  return undefined;
}

function tryEsStem(word: string, has: (w: string) => boolean): string | undefined {
  const tryBase = (cand: string) => (cand.length >= 2 && has(cand) ? cand : undefined);

  // Irregular Spanish verb & adjective forms
  const irr = ES_IRREGULAR[word];
  if (irr && has(irr)) return irr;

  // Plurals (-ces -> -z, -es, -s)
  if (word.endsWith("ces") && word.length > 4) {
    const hit = tryBase(word.slice(0, -3) + "z");
    if (hit) return hit;
  }
  if (word.endsWith("es") && word.length > 3) {
    const hit = tryBase(word.slice(0, -2));
    if (hit) return hit;
  }
  if (word.endsWith("s") && word.length > 3) {
    const sing = word.slice(0, -1);
    const hit = tryBase(sing);
    if (hit) return hit;
    // Feminine plural -> masculine singular (e.g. "rojas" -> "rojo", "niñas" -> "niña"/"niño")
    if (sing.endsWith("a")) {
      const m = tryBase(sing.slice(0, -1) + "o");
      if (m) return m;
    }
  }

  // Gender agreement (-a <-> -o)
  if (word.endsWith("a") && word.length > 3) {
    const hit = tryBase(word.slice(0, -1) + "o");
    if (hit) return hit;
  }
  if (word.endsWith("o") && word.length > 3) {
    const hit = tryBase(word.slice(0, -1) + "a");
    if (hit) return hit;
  }

  // Diminutives & superlatives (-ito/-ita/-itos/-itas/-isimo/-isima/-mente)
  for (const suf of [
    "isimos",
    "isimas",
    "isimo",
    "isima",
    "citos",
    "citas",
    "cito",
    "cita",
    "itos",
    "itas",
    "ito",
    "ita",
  ]) {
    if (word.endsWith(suf) && word.length > suf.length + 2) {
      const stem = word.slice(0, -suf.length);
      const hit = tryBase(stem) ?? tryBase(stem + "o") ?? tryBase(stem + "a") ?? tryBase(stem + "e");
      if (hit) return hit;
    }
  }
  if (word.endsWith("mente") && word.length > 7) {
    const stem = word.slice(0, -5);
    const hit = tryBase(stem) ?? (stem.endsWith("a") ? tryBase(stem.slice(0, -1) + "o") : undefined);
    if (hit) return hit;
  }

  // Regular Spanish verb conjugations (-ar, -er, -ir)
  for (let i = 0; i < ES_VERB_AR.length; i++) {
    const suf = ES_VERB_AR[i]!;
    if (word.endsWith(suf) && word.length > suf.length + 1) {
      const stem = word.slice(0, -suf.length);
      const hit =
        tryBase(stem + "ar") ??
        (stem.endsWith("qu") ? tryBase(stem.slice(0, -2) + "car") : undefined) ??
        (stem.endsWith("gu") ? tryBase(stem.slice(0, -2) + "gar") : undefined) ??
        (stem.endsWith("c") ? tryBase(stem.slice(0, -1) + "zar") : undefined);
      if (hit) return hit;
    }
  }
  for (let i = 0; i < ES_VERB_ER_IR.length; i++) {
    const suf = ES_VERB_ER_IR[i]!;
    if (word.endsWith(suf) && word.length > suf.length + 1) {
      const stem = word.slice(0, -suf.length);
      const hit = tryBase(stem + "er") ?? tryBase(stem + "ir");
      if (hit) return hit;
    }
  }
  return undefined;
}

/** Finds a dictionary base lemma for an inflected Spanish word (including enclitic pronouns). */
export function lemmatizeEs(word: string, has: (w: string) => boolean): string | undefined {
  if (word.length < 2) return undefined;
  const direct = tryEsStem(word, has);
  if (direct) return direct;

  // Enclitic pronouns attached to infinitives, gerunds, or imperatives (e.g. "ayudame", "verlo", "diciendome")
  const isVerbLemma = (w: string) => w.endsWith("ar") || w.endsWith("er") || w.endsWith("ir");
  for (let i = 0; i < ES_ENCLITICS.length; i++) {
    const clitic = ES_ENCLITICS[i]!;
    if (word.endsWith(clitic) && word.length > clitic.length + 2) {
      const base = word.slice(0, -clitic.length);
      if (isVerbLemma(base) && has(base)) return base;
      const hit = tryEsStem(base, has);
      if (hit && isVerbLemma(hit)) return hit;
    }
  }
  return undefined;
}

export function lemmatize(word: string, languageId: string, has: (w: string) => boolean): string | undefined {
  return languageId === "asl" ? lemmatizeEn(word, has) : lemmatizeEs(word, has);
}
