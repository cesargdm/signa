// Alphabet and numbers as described in "Manos con voz. Diccionario de Lengua de Señas Mexicana"
// (Libre Acceso / CONAPRED, 2011), pp. 15-19 and 172-173. Not yet reviewed by Deaf signers.
import { normalize } from "../core/translate";
import type { Sign, SignLanguage } from "../core/types";
import { lazyWords } from "./phonology";
import { lsmSynonymTable } from "./synonyms-lsm";
import { eagerGroups } from "./words";
import { cdmxAliasTable, cdmxTable } from "./words/cdmx";
import { manosTable } from "./words/manos";
import { both, drawn, moving, on, still, trace, word } from "./build";
import { bend, claw, fist, nails, shape, shapes, straight, thumb } from "./shapes";

const a = shape(thumb.side, {}, nails);
const e = shape({ at: "pinky-finger-phalanx-proximal", offset: [1.5, -1, 2.2] }, {}, nails);
const f = shape(
  { at: "index-finger-phalanx-intermediate", offset: [0.8, 0, 1] },
  { index: bend(45, 75, 30) },
  straight(),
);
const h = shape(thumb.out, { index: straight(), middle: straight(1) });
const over = bend(25, 12, 5);
const m = shape(
  { at: "pinky-finger-phalanx-proximal", offset: [0.5, -0.5, 1] },
  { index: over, middle: over, ring: over },
);
const n = shape({ at: "ring-finger-phalanx-proximal", offset: [0, -0.5, 1] }, { index: over, middle: over });
const s = shape(thumb.overFist);
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const nine = shape(thumb.across, {}, bend(80, 45, 30));

const gShape = shape(thumb.out, { index: straight() });
const i = still("I", shapes.i, "in");
const k = still("K", shapes.k, ["in", "front"]);
const enie = still("Ñ", n, "self", "down");
const q = still("Q", shape({ at: "index-finger-tip", offset: [0.5, -2.6, 1.8] }, { index: claw }), "down", [
  "front",
  "down",
]);
const x = still("X", shapes.claw, ["in", "self", "down"], ["in", "in", "front"]);
const z = still("Z", shapes.one);
const five = still("5", shapes.spread);

export const lsm: SignLanguage = {
  id: "lsm",
  name: "Lengua de Señas Mexicana",
  locale: "es-MX",
  letters: {
    a: still("A", a),
    b: still("B", shapes.flat),
    c: still("C", shapes.c, "in"),
    d: still("D", shapes.d),
    e: still("E", e),
    f: still("F", f, "in"),
    g: still("G", gShape, "self", "in"),
    h: still("H", h, "self", "in"),
    i,
    j: drawn(trace({ ...i, gloss: "J" }, [0, -7, 0], [-2.5, -10, 0], [-5.5, -9, 0], [-6.5, -4, 0]), "pinky-finger-tip"),
    k: drawn(moving(k, { offset: [0, 3.5, 0], fingers: ["up", "self"], ms: 350 })),
    l: still("L", shapes.l),
    m: still("M", m, "self", "down"),
    n: still("N", n, "self", "down"),
    ñ: drawn(
      moving(enie, { fingers: ["down", "in"] }, { fingers: ["down", "out"], ms: 300 }, { fingers: "down" }),
      "middle-finger-tip",
    ),
    o: still("O", shapes.o, ["in", "front"]),
    p: still("P", shapes.k, ["in", "front"]),
    q: drawn(
      moving(
        q,
        { fingers: ["front", "down", "in"], ms: 200 },
        { fingers: ["front", "down", "out"], ms: 280 },
        { fingers: ["front", "down"], ms: 200 },
      ),
    ),
    r: still("R", shapes.r),
    s: still("S", s),
    t: still("T", t),
    u: still("U", shapes.u),
    v: still("V", shapes.v),
    w: still("W", shapes.w),
    x: drawn(moving({ ...x, view: 40 }, { offset: [0, 0, 11], ms: 350 }, { offset: [0, 0, 0], ms: 300 })),
    y: still("Y", shapes.y, "self", "in"),
    z: drawn(trace({ ...z, frames: [{ ...z.frames[0], offset: [-4, 3, 0] }] }, [4, 3, 0], [-4, -4, 0], [4, -4, 0])),
  },
  words: {
    "1": still("1", shapes.one),
    "2": still("2", shapes.v),
    "3": still("3", shapes.w),
    "4": still(
      "4",
      shape(thumb.across, { index: straight(10), middle: straight(1), ring: straight(-8), pinky: straight(-17) }, fist),
    ),
    "5": five,
    "6": still("6", a, "self", "in"),
    "7": still("7", gShape, "self", ["in", "in", "up"]),
    "8": still("8", shape(thumb.out, { index: straight(8), middle: straight(-8) }), "self", "in"),
    "9": moving(still("9", shapes.flat, "self"), { shape: nine, ms: 450 }),
    "10": moving(still("10", shapes.spread, ["up", "front"], ["front", "down"]), {
      palm: ["down", "front"],
      fingers: ["front", "up"],
      ms: 300,
    }),
  },
};

// Words, transcribed from the same dictionary's photos (pp. 26, 99, 131, 146, 148, 149, 151).
const mama = word("MAMÁ", on("chin", "middle-finger-phalanx-intermediate", m, "front", ["up", "in"], [0, 0, 1.5]));
const papa = word("PAPÁ", on("chin", "thumb-phalanx-distal", shapes.k, ["in", "front"], ["up", "in"], [-1, -1, 2]));
const tap = (sign: typeof mama) => {
  const [x, y, z] = sign.frames[0].offset!;
  const away = { offset: [x, y, z + 3] as [number, number, number], ms: 180 };
  const back = { offset: [x, y, z] as [number, number, number], ms: 180 };
  return moving(sign, away, back, away, back);
};
const woman = word("MUJER", on("cheek", "index-finger-tip", shapes.one, "in", ["up", "in"], [-0.5, 0, 0]));
const pinched = shape(thumb.onMiddle, { index: bend(45, 40, 25), middle: bend(45, 40, 25) });
const man = word("HOMBRE", on("chin", "index-finger-tip", h, "in", ["self", "self", "up"], [-1, 0, 1]));
const bed = word("CAMA", on("temple", "middle-finger-tip", shapes.c, "in", ["up", "up", "up", "in"], [-1, -1, 0]));
const school = word("ESCUELA", on("mouth", "middle-finger-phalanx-proximal", e, "front", "up", [-3, 0, 8]));
const water = word("AGUA", on("cheek", "index-finger-metacarpal", shapes.one, ["front", "in"], "up", [-9, -3, 5]));
const hooked = shape(thumb.overFist, { index: bend(25, 90, 60) });
const house = both(
  word("CASA", on("chest", "middle-finger-tip", shapes.flat, ["in", "down"], ["up", "in"], [-0.3, 9, 14])),
);
const open = on("chest", "pinky-finger-phalanx-proximal", shapes.flat, ["up", "self"], ["front", "up"], [-0.8, 0, 15]);
const shut = { ...open, palm: "in" as const };
const book = both(
  moving(word("LIBRO", open), { ...shut, ms: 400 }, { ...open, ms: 400 }, { ...shut, ms: 400 }, { ...open, ms: 400 }),
);

const eagerWords: Record<string, Sign> = {
  ...lsm.words,
  mama: tap(mama),
  papa: tap(papa),
  mujer: drawn(moving(woman, { offset: [-0.5, -5, 1], ms: 450 })),
  hombre: moving(man, { shape: pinched, offset: [-1, -0.5, 5], ms: 450 }),
  cama: bed,
  casa: house,
  libro: book,
  escuela: drawn(
    moving(school, { offset: [-6, 0, 8] }, { offset: [-6, -3, 8] }, { offset: [-3, -3, 8] }, { offset: [-3, 0, 8] }),
    "middle-finger-phalanx-proximal",
  ),
  agua: moving(water, { shape: hooked }, { shape: shapes.one }, { shape: hooked }, { shape: shapes.one }),
};

// A sign already defined above wins over a later one with the same spelling.
for (const sign of Object.values(eagerGroups).flat()) eagerWords[normalize(sign.gloss)] ??= sign;

eagerWords.ayuda = eagerWords.ayudar!;

const NUMBER_WORDS = ["uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];
const numberOverrides: Record<string, Sign> = {};
NUMBER_WORDS.forEach((w, index) => (numberOverrides[w] = eagerWords[String(index + 1)]!));

// Digit aliases for higher numbers already transcribed from "Manos con voz" pp. 172-184.
const EXTRA_NUMBER_DIGITS: Record<string, string> = {
  "11": "once",
  "12": "doce",
  "13": "trece",
  "14": "catorce",
  "15": "quince",
  "16": "dieciseis",
  "17": "diecisiete",
  "18": "dieciocho",
  "19": "diecinueve",
  "20": "veinte",
  "30": "treinta",
  "40": "cuarenta",
  "50": "cincuenta",
  "60": "sesenta",
  "70": "setenta",
  "80": "ochenta",
  "90": "noventa",
  "100": "cien",
  "200": "doscientos",
  "300": "trescientos",
  "400": "cuatrocientos",
  "500": "quinientos",
  "600": "seiscientos",
  "700": "setecientos",
  "800": "ochocientos",
  "900": "novecientos",
  "1000": "mil",
  "1000000": "millon",
};

lsm.words = lazyWords(
  eagerWords,
  [manosTable, cdmxTable],
  [EXTRA_NUMBER_DIGITS, cdmxAliasTable, lsmSynonymTable],
  numberOverrides,
);

// Manos con voz, p. 94. Each greeting starts with BUENO, then the time of day.
// https://libreacceso.org/wp-content/uploads/2020/12/diccionario-de-senas-ManosVoz.pdf
const compound = (gloss: string, first: Sign, second: Sign): Sign => ({
  gloss,
  frames: [...first.frames, ...second.frames],
});
const words = lsm.words;
words["buenos dias"] = compound("BUENOS DÍAS", words.bueno!, words.dia!);
words["buenas tardes"] = compound("BUENAS TARDES", words.bueno!, words.tarde!);
words["buenas noches"] = compound("BUENAS NOCHES", words.bueno!, words.noche!);

// Transcribed from the LSM reader samples by Carlos Gonzalez (CC BY 3.0).
// https://www.youtube.com/watch?v=a-u1XEufCM8
words["ayer noche"] = compound("AYER NOCHE", words.ayer!, words.noche!);
// https://www.youtube.com/watch?v=keA_6TSnvTo
words["semana pasada"] = compound("SEMANA PASADA", words.semana!, words.pasado!);
// https://www.youtube.com/watch?v=QIFhpVwNRGA
words["año pasado"] = compound(
  "AÑO PASADO",
  moving(word("UNO", on("cheek", "index-finger-phalanx-proximal", shapes.one, "in", "up", [-1, -3, 8])), {
    shape: a,
    palm: "front",
    offset: [-1, -6, 5],
  }),
  words.año!,
);
