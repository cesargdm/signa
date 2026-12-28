import { normalize } from "./core/translate";
import type { Sign } from "./core/types";
import { languages, type LanguageId } from "./languages";
import { PHRASES } from "./phrases";
import type { PictogramId, PictogramSpec } from "./pictogram-shapes";
import { searchKey } from "./settle";
import { aslCategoryTable, conceptPictogramTable, lsmCategoryTable } from "./taxonomy-data";

export type Tint = readonly [light: string, dark: string];

export type DictionaryItem = {
  id: string;
  title: string;
  say: string | Sign;
  names: string[];
  pictogram: PictogramSpec;
  tint: Tint;
};

export type LexicalNode = {
  id: string;
  /** Spanish title key; pass through `translator(lang)` before displaying. */
  title: string;
  pictogram: PictogramSpec;
  tint: Tint;
  children: LexicalNode[];
  items: DictionaryItem[];
  /** Total playable signs reachable under this node. */
  count: number;
};

type GroupDef = {
  id: string;
  title: string;
  icon: PictogramId;
  tint?: Tint;
  children?: readonly GroupDef[];
};

const icon = (id: PictogramId): PictogramSpec => ({ kind: "icon", id });

export const LEXICAL_SCHEMA: readonly GroupDef[] = [
  {
    id: "phrases",
    title: "Frases comunes",
    icon: "speech",
    tint: ["#2563eb", "#60a5fa"],
    children: [
      { id: "phrases.greetings", title: "Saludos y despedidas", icon: "wave" },
      { id: "phrases.courtesy", title: "Cortesía", icon: "handshake" },
      { id: "phrases.questions", title: "Preguntas útiles", icon: "question" },
      { id: "phrases.needs", title: "Necesidades y ayuda", icon: "help" },
    ],
  },
  {
    id: "people",
    title: "Personas y familia",
    icon: "family",
    tint: ["#d97706", "#fbbf24"],
    children: [
      {
        id: "people.family",
        title: "Familia",
        icon: "parents",
        children: [
          { id: "people.family.close", title: "Familia cercana", icon: "parents" },
          { id: "people.family.extended", title: "Familia extendida", icon: "familyTree" },
        ],
      },
      { id: "people.relationships", title: "Amistad y pareja", icon: "friends" },
      { id: "people.ages", title: "Personas y edades", icon: "person" },
      { id: "people.jobs", title: "Oficios y roles", icon: "briefcase" },
      { id: "people.pronouns", title: "Pronombres", icon: "pointMe" },
    ],
  },
  {
    id: "food",
    title: "Comida y bebida",
    icon: "plateFork",
    tint: ["#ea580c", "#fb923c"],
    children: [
      { id: "food.fruits", title: "Frutas", icon: "apple" },
      { id: "food.vegetables", title: "Verduras y granos", icon: "carrot" },
      { id: "food.meals", title: "Platillos y comidas", icon: "bowl" },
      { id: "food.drinks", title: "Bebidas", icon: "cup" },
      { id: "food.sweets", title: "Pan y dulces", icon: "cake" },
      { id: "food.flavors", title: "Ingredientes y sabores", icon: "salt" },
    ],
  },
  {
    id: "animals",
    title: "Animales",
    icon: "paw",
    tint: ["#059669", "#34d399"],
    children: [
      { id: "animals.pets", title: "Mascotas y granja", icon: "dog" },
      { id: "animals.wild", title: "Animales salvajes", icon: "lion" },
      { id: "animals.birds", title: "Aves", icon: "bird" },
      { id: "animals.sea", title: "Animales acuáticos", icon: "fish" },
      { id: "animals.insects", title: "Insectos y reptiles", icon: "butterfly" },
    ],
  },
  {
    id: "house",
    title: "Casa y objetos",
    icon: "house",
    tint: ["#7c3aed", "#a78bfa"],
    children: [
      { id: "house.rooms", title: "Espacios de la casa", icon: "door" },
      { id: "house.furniture", title: "Muebles y descanso", icon: "bed" },
      { id: "house.kitchen", title: "Cocina y mesa", icon: "pot" },
      { id: "house.bath", title: "Baño y limpieza", icon: "shower" },
      {
        id: "house.clothing",
        title: "Ropa y accesorios",
        icon: "shirt",
        children: [
          { id: "house.clothing.wear", title: "Prendas", icon: "shirt" },
          { id: "house.clothing.acc", title: "Calzado y accesorios", icon: "shoes" },
        ],
      },
      { id: "house.tools", title: "Herramientas y objetos", icon: "wrench" },
    ],
  },
  {
    id: "body",
    title: "Cuerpo y salud",
    icon: "body",
    tint: ["#dc2626", "#f87171"],
    children: [
      { id: "body.face", title: "Cabeza y cara", icon: "face" },
      { id: "body.parts", title: "Partes del cuerpo", icon: "hand" },
      { id: "body.health", title: "Salud y medicina", icon: "medical" },
      { id: "body.care", title: "Sentidos y cuidado", icon: "eye" },
    ],
  },
  {
    id: "school",
    title: "Escuela y sociedad",
    icon: "book",
    tint: ["#0284c7", "#38bdf8"],
    children: [
      {
        id: "school.study",
        title: "Escuela y lenguaje",
        icon: "graduation",
        children: [
          { id: "school.study.school", title: "Escuela y clases", icon: "graduation" },
          { id: "school.study.lang", title: "Lenguaje y señas", icon: "alphabet" },
        ],
      },
      { id: "school.supplies", title: "Útiles y lectura", icon: "pencil" },
      { id: "school.arts", title: "Ciencias, arte y música", icon: "flask" },
      { id: "school.tech", title: "Tecnología y medios", icon: "laptop" },
      {
        id: "school.money",
        title: "Dinero y trabajo",
        icon: "coins",
        children: [
          { id: "school.money.pay", title: "Dinero y compras", icon: "coins" },
          { id: "school.money.work", title: "Trabajo y proyectos", icon: "briefcase" },
        ],
      },
      { id: "school.society", title: "Sociedad, ley y fe", icon: "scale" },
    ],
  },
  {
    id: "places",
    title: "Lugares y viajes",
    icon: "globe",
    tint: ["#0d9488", "#2dd4bf"],
    children: [
      { id: "places.regions", title: "Ciudades y regiones", icon: "mapPin" },
      { id: "places.countries", title: "Países y mundo", icon: "globe" },
      { id: "places.buildings", title: "Ciudad y lugares", icon: "building" },
      { id: "places.transport", title: "Transporte", icon: "car" },
      { id: "places.directions", title: "Ubicación y dirección", icon: "compass" },
    ],
  },
  {
    id: "nature",
    title: "Naturaleza y clima",
    icon: "tree",
    tint: ["#16a34a", "#4ade80"],
    children: [
      { id: "nature.weather", title: "Clima y cielo", icon: "sunCloud" },
      { id: "nature.plants", title: "Plantas y paisajes", icon: "flower" },
      { id: "nature.elements", title: "Elementos y materiales", icon: "fire" },
    ],
  },
  {
    id: "time",
    title: "Tiempo y calendario",
    icon: "clock",
    tint: ["#4f46e5", "#818cf8"],
    children: [
      { id: "time.days", title: "Días de la semana", icon: "calendarDay" },
      { id: "time.months", title: "Meses y fechas", icon: "calendar" },
      { id: "time.moments", title: "Momentos y duración", icon: "hourglass" },
      { id: "time.frequency", title: "Frecuencia y orden", icon: "repeat" },
    ],
  },
  {
    id: "colors",
    title: "Colores y formas",
    icon: "palette",
    tint: ["#db2777", "#f472b6"],
    children: [
      { id: "colors.hues", title: "Colores", icon: "palette" },
      { id: "colors.shapes", title: "Formas y medidas", icon: "shapes" },
    ],
  },
  {
    id: "actions",
    title: "Acciones y deportes",
    icon: "run",
    tint: ["#0891b2", "#22d3ee"],
    children: [
      { id: "actions.move", title: "Movimiento", icon: "walk" },
      { id: "actions.talk", title: "Hablar y saludar", icon: "speak" },
      {
        id: "actions.mind",
        title: "Pensar y querer",
        icon: "brain",
        children: [
          { id: "actions.mind.think", title: "Pensar y saber", icon: "think" },
          { id: "actions.mind.want", title: "Querer y elegir", icon: "heart" },
        ],
      },
      {
        id: "actions.make",
        title: "Hacer y usar",
        icon: "hammer",
        children: [
          { id: "actions.make.create", title: "Crear y cambiar", icon: "idea" },
          { id: "actions.make.handle", title: "Tomar y mover", icon: "give" },
          { id: "actions.make.force", title: "Abrir, cortar y fuerza", icon: "openDoor" },
        ],
      },
      { id: "actions.interact", title: "Dar y convivir", icon: "handshake" },
      { id: "actions.sports", title: "Deportes y juegos", icon: "ball" },
    ],
  },
  {
    id: "qualities",
    title: "Emociones y cualidades",
    icon: "happy",
    tint: ["#9333ea", "#c084fc"],
    children: [
      {
        id: "qualities.emotions",
        title: "Emociones",
        icon: "happy",
        children: [
          { id: "qualities.emotions.joy", title: "Alegría y calma", icon: "happy" },
          { id: "qualities.emotions.hard", title: "Tristeza, enojo y miedo", icon: "sad" },
        ],
      },
      {
        id: "qualities.traits",
        title: "Cualidades",
        icon: "star",
        children: [
          { id: "qualities.traits.positive", title: "Positivas", icon: "thumbsUp" },
          { id: "qualities.traits.negative", title: "Difíciles y opuestas", icon: "thumbsDown" },
          { id: "qualities.traits.physical", title: "Físicas y estado", icon: "clean" },
        ],
      },
      { id: "qualities.quantity", title: "Cantidad y comparación", icon: "bigSmall" },
      { id: "qualities.grammar", title: "Preguntas y conectores", icon: "link" },
    ],
  },
  {
    id: "numbers",
    title: "Números",
    icon: "numbers",
    tint: ["#475569", "#94a3b8"],
    children: [
      { id: "numbers.units", title: "0 al 10", icon: "numbers" },
      { id: "numbers.tens", title: "11 al 99", icon: "numbers" },
      { id: "numbers.large", title: "100 y más", icon: "numbers" },
      { id: "numbers.math", title: "Matemáticas y orden", icon: "math" },
    ],
  },
  {
    id: "letters",
    title: "Abecedario",
    icon: "alphabet",
    tint: ["#334155", "#cbd5e1"],
  },
];

const COLOR_SWATCHES: Record<string, { hex: string; light?: boolean }> = {
  rojo: { hex: "#dc2626" },
  red: { hex: "#dc2626" },
  azul: { hex: "#2563eb" },
  blue: { hex: "#2563eb" },
  verde: { hex: "#16a34a" },
  green: { hex: "#16a34a" },
  amarillo: { hex: "#eab308", light: true },
  yellow: { hex: "#eab308", light: true },
  anaranjado: { hex: "#ea580c" },
  morado: { hex: "#9333ea" },
  purple: { hex: "#9333ea" },
  rosa: { hex: "#ec4899" },
  pink: { hex: "#ec4899" },
  blanco: { hex: "#f8fafc", light: true },
  blanca: { hex: "#f8fafc", light: true },
  white: { hex: "#f8fafc", light: true },
  negro: { hex: "#1e293b" },
  black: { hex: "#1e293b" },
  gris: { hex: "#64748b" },
  gray: { hex: "#64748b" },
  brown: { hex: "#92400e" },
  tan: { hex: "#d2b48c", light: true },
  blond: { hex: "#fde047", light: true },
  oro: { hex: "#d97706" },
  gold: { hex: "#d97706" },
  plata: { hex: "#cbd5e1", light: true },
  silver: { hex: "#cbd5e1", light: true },
  bronce: { hex: "#b45309" },
  claro: { hex: "#e2e8f0", light: true },
  oscuro: { hex: "#0f172a" },
};

const NUMBER_GLYPHS: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  once: "11",
  doce: "12",
  trece: "13",
  catorce: "14",
  quince: "15",
  dieciseis: "16",
  diecisiete: "17",
  dieciocho: "18",
  diecinueve: "19",
  veinte: "20",
  veinticinco: "25",
  treinta: "30",
  cuarenta: "40",
  cincuenta: "50",
  sesenta: "60",
  setenta: "70",
  ochenta: "80",
  noventa: "90",
  cien: "100",
  doscientos: "200",
  trescientos: "300",
  cuatrocientos: "400",
  quinientos: "500",
  seiscientos: "600",
  setecientos: "700",
  ochocientos: "800",
  novecientos: "900",
  mil: "1K",
  millon: "1M",
};

const PHRASE_META: Record<string, { group: string; icon: PictogramId }> = {
  hola: { group: "phrases.greetings", icon: "wave" },
  "buenos dias": { group: "phrases.greetings", icon: "sunrise" },
  "buenas tardes": { group: "phrases.greetings", icon: "sunCloud" },
  "buenas noches": { group: "phrases.greetings", icon: "moon" },
  adios: { group: "phrases.greetings", icon: "wave" },
  "muy bien gracias": { group: "phrases.courtesy", icon: "happy" },
  gracias: { group: "phrases.courtesy", icon: "handshake" },
  "por favor": { group: "phrases.courtesy", icon: "handshake" },
  "mucho gusto": { group: "phrases.courtesy", icon: "friends" },
  "como estas": { group: "phrases.questions", icon: "question" },
  "como te llamas": { group: "phrases.questions", icon: "person" },
  "me puedes ayudar": { group: "phrases.questions", icon: "help" },
  "donde esta el bano": { group: "phrases.questions", icon: "shower" },
  "no entiendo": { group: "phrases.needs", icon: "confused" },
  "necesito ayuda": { group: "phrases.needs", icon: "help" },
  "quiero agua": { group: "phrases.needs", icon: "waterGlass" },
  "tengo hambre": { group: "phrases.needs", icon: "eat" },
  "te quiero": { group: "phrases.needs", icon: "heart" },
  "estoy aprendiendo senas": { group: "phrases.needs", icon: "hand" },

  hello: { group: "phrases.greetings", icon: "wave" },
  "good morning": { group: "phrases.greetings", icon: "sunrise" },
  "good afternoon": { group: "phrases.greetings", icon: "sunCloud" },
  "good night": { group: "phrases.greetings", icon: "moon" },
  goodbye: { group: "phrases.greetings", icon: "wave" },
  "see you tomorrow": { group: "phrases.greetings", icon: "calendarDay" },
  "thank you": { group: "phrases.courtesy", icon: "handshake" },
  please: { group: "phrases.courtesy", icon: "handshake" },
  "youre welcome": { group: "phrases.courtesy", icon: "thumbsUp" },
  sorry: { group: "phrases.courtesy", icon: "sad" },
  "nice to meet you": { group: "phrases.courtesy", icon: "friends" },
  "how are you": { group: "phrases.questions", icon: "question" },
  "what is your name": { group: "phrases.questions", icon: "person" },
  "can you help me": { group: "phrases.questions", icon: "help" },
  "where is the bathroom": { group: "phrases.questions", icon: "shower" },
  "are you deaf": { group: "phrases.questions", icon: "ear" },
  "what time is it": { group: "phrases.questions", icon: "clock" },
  "i need help": { group: "phrases.needs", icon: "help" },
  "i want water": { group: "phrases.needs", icon: "waterGlass" },
  "i am hungry": { group: "phrases.needs", icon: "eat" },
  "i love you": { group: "phrases.needs", icon: "heart" },
  "i am deaf": { group: "phrases.needs", icon: "ear" },
  "call a doctor": { group: "phrases.needs", icon: "doctor" },
};

function unpackMap(table: string, foldKey: (s: string) => string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of table.split("\n")) {
    const sep = line.indexOf(":");
    if (sep <= 0) continue;
    const value = line.slice(0, sep);
    for (const raw of line.slice(sep + 1).split(",")) {
      if (!raw) continue;
      const k = foldKey(raw);
      if (!out.has(k)) out.set(k, value);
    }
  }
  return out;
}

const lsmCategories = unpackMap(lsmCategoryTable, normalize);
const aslCategories = unpackMap(aslCategoryTable, normalize);
const conceptIcons = unpackMap(conceptPictogramTable, searchKey) as Map<string, PictogramId>;

function phraseKey(phrase: string) {
  return phrase
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function pictogramForWord(gloss: string, groupId: string, fallbackIcon: PictogramId): PictogramSpec {
  if (/^\d+$/.test(gloss))
    return { kind: "glyph", text: gloss === "1000" ? "1K" : gloss === "1000000" ? "1M" : gloss, numeric: true };
  const folded = searchKey(gloss);
  const numGlyph = NUMBER_GLYPHS[folded];
  if (numGlyph && groupId.startsWith("numbers.")) return { kind: "glyph", text: numGlyph, numeric: true };
  const swatch = COLOR_SWATCHES[folded];
  if (
    swatch &&
    (groupId === "colors.hues" ||
      folded === "oro" ||
      folded === "plata" ||
      folded === "bronce" ||
      folded === "gold" ||
      folded === "silver")
  ) {
    return { kind: "swatch", ...swatch };
  }
  const concept = conceptIcons.get(folded);
  if (concept) return icon(concept);
  return icon(fallbackIcon);
}

const treeCache = new Map<LanguageId, LexicalNode>();

/** Builds (and memoizes) the full nested lexical pictogram tree for `lang`. */
export function buildLexicalTree(lang: LanguageId): LexicalNode {
  const cached = treeCache.get(lang);
  if (cached) return cached;

  const { letters, words } = languages[lang];
  const categoryOf = lang === "asl" ? aslCategories : lsmCategories;

  const namesBySign = new Map<Sign, string[]>();
  for (const [alias, sign] of Object.entries(words)) {
    const existing = namesBySign.get(sign);
    if (existing) existing.push(alias);
    else namesBySign.set(sign, [sign.gloss, alias]);
  }

  const leafMeta = new Map<string, { tint: Tint; icon: PictogramId }>();
  const register = (defs: readonly GroupDef[], parentTint: Tint) => {
    for (const def of defs) {
      const tint = def.tint ?? parentTint;
      if (def.children?.length) register(def.children, tint);
      else leafMeta.set(def.id, { tint, icon: def.icon });
    }
  };
  register(LEXICAL_SCHEMA, ["#1d4ed8", "#f59e0b"]);

  const buckets = new Map<string, DictionaryItem[]>();
  const push = (groupId: string, item: DictionaryItem) => {
    const list = buckets.get(groupId);
    if (list) list.push(item);
    else buckets.set(groupId, [item]);
  };

  for (const phrase of PHRASES[lang]) {
    const meta = PHRASE_META[phraseKey(phrase)] ?? { group: "phrases.needs", icon: "speech" as PictogramId };
    const { tint } = leafMeta.get(meta.group)!;
    push(meta.group, {
      id: `phrase:${phrase}`,
      title: phrase,
      say: phrase,
      names: [searchKey(phrase)],
      pictogram: icon(meta.icon),
      tint,
    });
  }

  for (const [sign, rawNames] of namesBySign) {
    const norm = normalize(sign.gloss);
    const groupId = categoryOf.get(norm) ?? "qualities.grammar";
    const meta = leafMeta.get(groupId) ?? { tint: ["#475569", "#94a3b8"] as Tint, icon: "speech" as PictogramId };
    push(groupId, {
      id: `word:${sign.gloss}`,
      title: sign.gloss,
      say: sign,
      names: [...new Set(rawNames.map(searchKey))],
      pictogram: pictogramForWord(sign.gloss, groupId, meta.icon),
      tint: meta.tint,
    });
  }

  const letterMeta = leafMeta.get("letters")!;
  for (const sign of Object.values(letters)) {
    push("letters", {
      id: `letter:${sign.gloss}`,
      title: sign.gloss,
      say: sign,
      names: [searchKey(sign.gloss)],
      pictogram: { kind: "glyph", text: sign.gloss },
      tint: letterMeta.tint,
    });
  }

  const DAY_ORDER = [
    "lunes",
    "martes",
    "miercoles",
    "jueves",
    "viernes",
    "sabado",
    "domingo",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ];
  const MONTH_ORDER = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];

  const locale = lang === "asl" ? "en" : "es";
  const sortItems = (groupId: string, items: DictionaryItem[]) => {
    if (groupId.startsWith("phrases.")) return items;
    if (groupId === "time.days" || groupId === "time.months") {
      const order = groupId === "time.days" ? DAY_ORDER : MONTH_ORDER;
      return [...items].sort((a, b) => {
        const ia = order.indexOf(searchKey(a.title));
        const ib = order.indexOf(searchKey(b.title));
        if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return a.title.localeCompare(b.title, locale);
      });
    }
    if (groupId === "numbers.units" || groupId === "numbers.tens" || groupId === "numbers.large") {
      return [...items].sort((a, b) => {
        const na = Number(
          a.pictogram.kind === "glyph" ? a.pictogram.text.replace("K", "000").replace("M", "000000") : NaN,
        );
        const nb = Number(
          b.pictogram.kind === "glyph" ? b.pictogram.text.replace("K", "000").replace("M", "000000") : NaN,
        );
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        return a.title.localeCompare(b.title, locale);
      });
    }
    return [...items].sort((a, b) => a.title.localeCompare(b.title, locale));
  };

  const materialize = (defs: readonly GroupDef[], parentTint: Tint): LexicalNode[] => {
    const nodes: LexicalNode[] = [];
    for (const def of defs) {
      const tint = def.tint ?? parentTint;
      const children = def.children ? materialize(def.children, tint) : [];
      const items = sortItems(def.id, buckets.get(def.id) ?? []);
      const count = items.length + children.reduce((sum, child) => sum + child.count, 0);
      if (count === 0) continue;
      nodes.push({ id: def.id, title: def.title, pictogram: icon(def.icon), tint, children, items, count });
    }
    return nodes;
  };

  const children = materialize(LEXICAL_SCHEMA, ["#1d4ed8", "#f59e0b"]);
  const root: LexicalNode = {
    id: "root",
    title: "Grupos léxicos",
    pictogram: icon("speech"),
    tint: ["#1d4ed8", "#f59e0b"],
    children,
    items: [],
    count: children.reduce((sum, c) => sum + c.count, 0),
  };
  treeCache.set(lang, root);
  return root;
}

/** Resolves a nested path of node IDs into the breadcrumb chain `[root, ...ancestors, current]`. */
export function resolvePath(root: LexicalNode, pathIds: readonly string[]): LexicalNode[] {
  const trail = [root];
  let current = root;
  for (const id of pathIds) {
    const next = current.children.find((child) => child.id === id);
    if (!next) break;
    trail.push(next);
    current = next;
  }
  return trail;
}

export type GroupMatch = { node: LexicalNode; path: string[]; parentTitle?: string };

/** Searches both nested lexical group names and individual signs (including synonyms/inflections). */
export function searchLexicalTree(
  root: LexicalNode,
  query: string,
  t: (es: string) => string,
): { groups: GroupMatch[]; items: DictionaryItem[] } {
  const wanted = searchKey(query);
  if (!wanted) return { groups: [], items: [] };

  const groups: (GroupMatch & { rank: number })[] = [];
  const items: { item: DictionaryItem; rank: number }[] = [];
  const seen = new Set<string>();

  const walk = (node: LexicalNode, path: string[], parentTitle?: string) => {
    for (const child of node.children) {
      const childPath = [...path, child.id];
      const localized = searchKey(t(child.title));
      const spanish = searchKey(child.title);
      if (localized.includes(wanted) || spanish.includes(wanted)) {
        const rank =
          localized === wanted || spanish === wanted
            ? 0
            : localized.startsWith(wanted) || spanish.startsWith(wanted)
              ? 1
              : 2;
        groups.push({ node: child, path: childPath, parentTitle: path.length ? parentTitle : undefined, rank });
      }
      walk(child, childPath, t(child.title));
    }
    for (const item of node.items) {
      if (seen.has(item.id)) continue;
      if (item.names.some((name) => name.includes(wanted))) {
        seen.add(item.id);
        const titleKey = searchKey(item.title);
        const rank = titleKey === wanted ? 0 : titleKey.startsWith(wanted) ? 1 : titleKey.includes(wanted) ? 2 : 3;
        items.push({ item, rank });
      }
    }
  };

  walk(root, []);
  groups.sort((a, b) => a.rank - b.rank || t(a.node.title).localeCompare(t(b.node.title)));
  items.sort((a, b) => a.rank - b.rank || a.item.title.localeCompare(b.item.title));
  return {
    groups: groups.map(({ rank: _rank, ...g }) => g),
    items: items.map((e) => e.item),
  };
}
