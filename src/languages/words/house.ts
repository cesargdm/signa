// house: word signs from "Manos con voz" (Libre Acceso / CONAPRED, 2011). Cite the page on each sign.
import type { HandPose, HandShape, JointName, Keyframe, Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { bend, claw, nails, shape, shapes, straight, thumb } from "../shapes";

const a = shape(thumb.side, {}, nails);
const e = shape({ at: "pinky-finger-phalanx-proximal", offset: [1.5, -1, 2.2] }, {}, nails);
const s = shape(thumb.overFist);
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const h = shape(thumb.beside, { index: straight(), middle: straight(1) });
const open = shape(thumb.out, { index: straight(10), middle: straight(8), ring: straight(-8), pinky: straight(-10) });
const scissors = shape(thumb.overRing, { index: straight(), middle: straight(1) });
const four = shape(thumb.across, {
  index: straight(10),
  middle: straight(1),
  ring: straight(-8),
  pinky: straight(-17),
});
const horns = shape(thumb.overFist, { index: straight(), pinky: straight() });
const cupped = shape(thumb.beside, {}, bend(20, 25, 20));
const spoon = shape(thumb.onMiddle, { index: bend(45, 40, 25), middle: bend(45, 40, 25) });
const pinch = shape(shapes.o.thumb, { index: shapes.o.index });
const pointer = shape(thumb.overFist, { index: bend(45, 0, 0) });
const hook = shape(thumb.overFist, { index: claw });
// Fingers ripple like flames.
const flicker: HandShape = { ...open, index: bend(45, 30, 20, 10), ring: bend(45, 30, 20, -8) };
const flicker2: HandShape = { ...open, middle: bend(45, 30, 20, 8), pinky: bend(45, 30, 20, -10) };

type Cm = [number, number, number];
/** `touch` joint at [toward the midline, up, front] cm from the chest; the other hand mirrors the first number. */
const at = (
  touch: JointName,
  hand: HandShape,
  palm: HandPose["palm"],
  fingers: HandPose["fingers"],
  offset: Cm,
): HandPose => on("chest", touch, hand, palm, fingers, offset);

/** Two hands, each with its own pose, one entry per frame. */
const pair = (gloss: string, ...frames: [HandPose, HandPose, number?][]): Sign => ({
  gloss,
  frames: frames.map(([hand, other, ms = 260]): Keyframe => ({ ...hand, other, ms })) as Sign["frames"],
});

/** Both hands mirrored, visiting each offset. */
const mirrored = (gloss: string, pose: HandPose, ...offsets: Cm[]): Sign =>
  both(moving(word(gloss, pose), ...offsets.map((offset) => ({ offset, ms: 300 }))));

/** One hand visiting each offset. */
const path = (gloss: string, pose: HandPose, ...offsets: Cm[]): Sign =>
  moving(word(gloss, pose), ...offsets.map((offset) => ({ offset })));

const MID: JointName = "middle-finger-phalanx-proximal";

// p. 97: B on the chest, moving up and down.
const bath = at(MID, shapes.flat, "self", "in", [-4, 3, 4]);
const bano = path("BAÑO", bath, [-4, 9, 4], [-4, 1, 4], [-4, 9, 4], [-4, 1, 4]);

// p. 97: two fists, one higher than the other, sweeping.
const broom = (x: number, dip: number): [HandPose, HandPose, number] => [
  at(MID, s, "in", ["front", "in"], [-8 + x, 8 - dip, 16]),
  at(MID, s, "in", ["front", "in"], [-6 - x, -8 - dip, 18]),
  300,
];
const barrer = pair("BARRER", broom(-3, 0), broom(3, 3), broom(8, 0), broom(3, 3), broom(-3, 0));

// p. 98: one palm over the other without touching, as if holding a jar.
const bote = pair("BOTE", [
  at(MID, shapes.flat, "down", "in", [0, 9, 18]),
  at(MID, shapes.flat, "up", "in", [0, -5, 18]),
]);

// p. 100: cupped palms up, together, then apart and up around the pot.
const pot = at(MID, cupped, "up", "front", [-4, -5, 20]);
const cazuela = both(
  moving(
    word("CAZUELA", pot),
    { offset: [-13, -3, 20], palm: ["up", "in"], ms: 250 },
    { offset: [-16, 7, 20], palm: "in", fingers: ["front", "up"], ms: 300 },
  ),
);

// p. 101: pinched index and thumb, back of the index on the lips, vibrating.
const dummy = on("mouth", "index-finger-phalanx-proximal", pinch, "front", ["up", "in"], [0, 0, 1.5]);
const chupon = path("CHUPÓN", dummy, [0, 0, 2.5], [0, 0, 1.5], [0, 0, 2.5], [0, 0, 1.5]);

// p. 101: hands by the chest pull a blanket up.
const cobertor = mirrored("COBERTOR", at(MID, s, "self", "in", [-12, -6, 7]), [-12, 8, 7]);

// p. 101: open hand facing the other palm, moving forward and back.
const wall: HandPose = at(MID, shapes.flat, "in", ["front", "up"], [-4, 0, 20]);
const stir = (z: number): [HandPose, HandPose] => [at("middle-finger-tip", shapes.flat, "self", "in", [1, 2, z]), wall];
const cocina = pair("COCINA", stir(19), stir(27), stir(19), stir(27), stir(19));

// p. 101: palms up, one resting on the other, both moving up and down.
const sieve = (y: number): [HandPose, HandPose] => [
  at(MID, shapes.flat, "up", ["in", "front"], [1, y + 3, 19]),
  at(MID, shapes.flat, "up", ["in", "front"], [1, y, 17]),
];
const coladera = pair("COLADERA", sieve(-3), sieve(5), sieve(-3), sieve(5));

// p. 102: two C hands facing each other around a griddle.
const comal = both(word("COMAL", at(MID, shapes.c, "in", "front", [-11, 0, 18])));

// p. 103: open hands, palms front, arcing apart and down.
const cortina = mirrored(
  "CORTINA",
  at(MID, open, "front", "up", [-4, 22, 22]),
  [-13, 17, 22],
  [-18, 8, 21],
  [-19, -4, 20],
);

// p. 104: as if holding a spoon, from the other palm up to the mouth.
const plate = at(MID, shapes.flat, "up", ["in", "front"], [-1, -6, 18]);
const cuchara = pair(
  "CUCHARA",
  [at("index-finger-tip", spoon, "up", ["in", "front"], [1, -3, 19]), plate],
  [at("index-finger-tip", spoon, "up", ["in", "front"], [4, -2, 19]), plate],
  [at("index-finger-tip", spoon, ["self", "up"], ["in", "up"], [0, 22, 3]), plate, 500],
);

// p. 104: index and middle of both hands crossed, sliding forward and back.
const blade = (z: number): [HandPose, HandPose] => [
  at("index-finger-phalanx-intermediate", h, ["self", "down"], ["in", "front"], [1, 3, z]),
  at("index-finger-phalanx-intermediate", h, ["self", "down"], ["in", "front"], [1, 0, 18]),
];
const cuchillo = pair("CUCHILLO", blade(16), blade(22), blade(16), blade(22));

// p. 105: two E hands facing each other, rising together.
const edificio = mirrored("EDIFICIO", at(MID, e, "in", "up", [-7, -2, 19]), [-7, 16, 19]);

// p. 105: fists one above the other, climbing in turns.
const rung = (right: number, left: number): [HandPose, HandPose, number] => [
  at(MID, s, "front", "up", [-6, right, 19]),
  at(MID, s, "front", "up", [-6, left, 19]),
  280,
];
const escalera = pair("ESCALERA", rung(6, -2), rung(6, 13), rung(20, 13), rung(20, 27));

// p. 106: open hand facing you, wrist turning side to side.
const mirror = at(MID, shapes.flat, ["self", "in"], "up", [-8, 16, 22]);
const espejo = moving(
  word("ESPEJO", mirror),
  { palm: ["self", "out"] },
  { palm: ["self", "in"] },
  { palm: ["self", "out"] },
  { palm: ["self", "in"] },
);

// p. 106: index fingers outline the stove top and sides, then fingers flicker like fire.
const stove = at("index-finger-tip", shapes.one, "down", "front", [-2, 12, 22]);
const flame = {
  shape: flicker,
  palm: "self" as const,
  fingers: "up" as const,
  at: { place: "chest" as const, touch: MID },
};
const estufa = both(
  moving(
    word("ESTUFA", stove),
    { offset: [-15, 12, 22], ms: 350 },
    { offset: [-15, -5, 22], ms: 350 },
    { ...flame, offset: [-8, 2, 18], ms: 350 },
    { shape: flicker2, offset: [-8, 4, 18] },
    { shape: flicker, offset: [-8, 5, 18] },
    { shape: flicker2, offset: [-8, 7, 18] },
  ),
);

// p. 107: open hands facing you, fingers moving like flames.
const fire = both(
  moving(
    word("FUEGO", at(MID, flicker, "self", "up", [-10, 3, 18])),
    { shape: flicker2 },
    { shape: flicker },
    { shape: flicker2 },
    { shape: flicker },
  ),
);

// p. 107: two H hands joined at the fingertips like a roof.
const hogar = both(word("HOGAR", at("middle-finger-tip", h, ["in", "down"], ["up", "in"], [-0.6, 9, 14])));

// p. 107: one palm over the other, the lower one sliding forward like a tray.
const oven = at(MID, shapes.flat, "down", "in", [0, 8, 18]);
const tray = (z: number): [HandPose, HandPose, number] => [
  at(MID, shapes.flat, "up", ["front", "in"], [-1, -4, z]),
  oven,
  450,
];
const horno = pair("HORNO", tray(13), tray(27));

// p. 107: A hand on the cheek, circling without leaving it.
const soap = on("cheek", "middle-finger-phalanx-proximal", a, ["in", "self"], "up", [-2.5, -4, 2]);
const jabon = path(
  "JABÓN",
  soap,
  [-4, -5.5, 2],
  [-2.5, -7, 2],
  [-1, -5.5, 2],
  [-2.5, -4, 2],
  [-4, -5.5, 2],
  [-2.5, -7, 2],
  [-1, -5.5, 2],
);

// p. 109: closed hand twisting at the wrist, as if opening a door.
const key = at(MID, pinch, "in", "front", [-8, 2, 22]);
const llave = moving(word("LLAVE", key), { palm: "down" }, { palm: "up" }, { palm: "down" }, { palm: "up" });

// p. 109: A with the thumb between the lips, vibrating.
const teat = on("mouth", "thumb-tip", a, "in", "up", [0, 0, 0.3]);
const mamila = path("MAMILA", teat, [0, -0.7, 0.8], [0, 0, 0.3], [0, -0.7, 0.8], [0, 0, 0.3], [0, -0.7, 0.8]);

// p. 109: fists swinging up and out, as if spreading a tablecloth.
const mantel = mirrored("MANTEL", at(MID, s, "front", "up", [-9, -8, 20]), [-20, 18, 20], [-9, -8, 20], [-20, 18, 20]);

// p. 110: fingertips of one hand touch the other palm from below.
const top = at(MID, shapes.flat, "down", "in", [0, 7, 19]);
const leg = (y: number): [HandPose, HandPose] => [at("middle-finger-tip", shapes.flat, "in", "up", [1, y, 19]), top];
const mesa = pair("MESA", leg(1), leg(5.5), leg(2), leg(5.5));

// p. 110: open hand, palm front, straight down.
const pared = path("PARED", at(MID, shapes.flat, "front", "up", [-11, 24, 22]), [-11, -5, 22]);

// p. 111, PISO (1): flat hands side by side, palms down, moving apart.
const piso = mirrored(
  "PISO",
  at("index-finger-phalanx-proximal", shapes.flat, "down", "front", [-0.8, -3, 19]),
  [-13, -3, 19],
);

// p. 112, PUERTA (1): index and little fingers meet at the tips, then part.
const puerta = mirrored("PUERTA", at("index-finger-tip", horns, "self", "in", [-0.3, 8, 18]), [-13, 8, 18]);

// p. 112: hooked index on the cheek, sliding down.
const razor = on("cheek", "index-finger-tip", hook, "in", ["up", "self"], [-1, 1, 1]);
const rasurar = path("RASURAR", razor, [-0.5, -5, 1.5], [-1, 1, 1], [-0.5, -5, 1.5]);

// p. 113: bunched hand above the head, coming down as it opens.
const shower = at("middle-finger-tip", shapes.o, ["self", "down"], ["down", "in"], [-7, 38, 10]);
const regadera = moving(word("REGADERA", shower), { shape: open, offset: [-7, 31, 10], ms: 500 });

// p. 113: two 4 hands facing you, straight down like bars.
const reja = mirrored("REJA", at(MID, four, "self", "up", [-10, 17, 19]), [-10, -5, 19]);

// p. 113: index tip taps the other wrist.
const watch = at("wrist", s, "down", ["in", "front"], [-5, 0, 18]);
const tick = (y: number): [HandPose, HandPose] => [
  at("index-finger-tip", pointer, "down", ["in", "front"], [5, y, 19]),
  watch,
];
const reloj = pair("RELOJ", tick(8), tick(3), tick(6), tick(3));

// p. 114: closed hand holding a pan handle, moving in a circle.
const handle = at(MID, s, "in", "front", [-9, 0, 22]);
const sarten = path("SARTÉN", handle, [-5, 0, 25], [-9, 0, 28], [-13, 0, 25], [-9, 0, 22]);

// p. 115: B at one side of the mouth, wiping across to the other.
const napkin = on("mouth", "middle-finger-tip", shapes.flat, "self", ["up", "in"], [-4, 0, 1.5]);
const servilleta = path("SERVILLETA", napkin, [3, 0, 2]);

// p. 115: index and middle tap crosswise on the other index and middle.
const seat = at("index-finger-phalanx-intermediate", h, "down", ["in", "front"], [1, 0, 18]);
const sit = (y: number): [HandPose, HandPose] => [
  at("index-finger-phalanx-intermediate", h, "down", ["in", "front"], [1, y, 18]),
  seat,
];
const silla = pair("SILLA", sit(7), sit(2.5), sit(6), sit(2.5));

// p. 115: two S hands side by side, moving apart in a straight line.
const sofa = mirrored("SOFÁ", at("index-finger-phalanx-proximal", s, "down", "front", [-1.3, 0, 19]), [-13, 0, 19]);

// p. 116: T hand, side of the middle finger taps the back of the other hand.
const saucer = at(MID, shapes.flat, "down", ["in", "front"], [0, -1, 18]);
const sip = (y: number): [HandPose, HandPose] => [at(MID, t, "in", ["in", "front"], [0, y, 18]), saucer];
const taza = pair("TAZA", sip(8), sip(3), sip(7), sip(3));

// p. 116: index and middle opening and closing.
const openBlades: HandShape = { ...scissors, index: straight(14), middle: straight(-12) };
const tijeras = moving(
  word("TIJERAS", at(MID, openBlades, "self", "in", [-6, 3, 20])),
  { shape: scissors },
  { shape: openBlades },
  { shape: scissors },
  { shape: openBlades },
);

// p. 117: T against the cheek, circling.
const towel = on("cheek", "middle-finger-phalanx-proximal", t, ["self", "in"], "up", [-2.5, -2, 2.5]);
const toalla = path(
  "TOALLA",
  towel,
  [-4, -3.5, 2.5],
  [-2.5, -5, 2.5],
  [-1, -3.5, 2.5],
  [-2.5, -2, 2.5],
  [-4, -3.5, 2.5],
  [-2.5, -5, 2.5],
);

// p. 118: fists one above the other, mopping diagonally.
const mop = (x: number, y: number, z: number): [HandPose, HandPose, number] => [
  at(MID, s, "in", ["front", "down"], [-10 + x, y + 2, z]),
  at(MID, s, "up", ["front", "in"], [-2 - x, y - 12, z + 2]),
  320,
];
const trapeador = pair("TRAPEADOR", mop(0, -2, 15), mop(-6, 4, 24), mop(0, -2, 15), mop(-6, 4, 24));

// p. 119: forearms stacked, palms down, knocking together.
const sill = at("wrist", s, "down", "in", [8, 0, 19]);
const knock = (y: number): [HandPose, HandPose] => [at("wrist", s, "down", "in", [8, y, 21]), sill];
const ventana = pair("VENTANA", knock(16), knock(6), knock(13), knock(6));

export const house: Sign[] = [
  bano,
  barrer,
  bote,
  cazuela,
  chupon,
  cobertor,
  cocina,
  coladera,
  comal,
  cortina,
  cuchara,
  cuchillo,
  edificio,
  escalera,
  espejo,
  estufa,
  fire,
  hogar,
  horno,
  jabon,
  llave,
  mamila,
  mantel,
  mesa,
  pared,
  piso,
  puerta,
  rasurar,
  regadera,
  reja,
  reloj,
  sarten,
  servilleta,
  silla,
  sofa,
  taza,
  tijeras,
  toalla,
  trapeador,
  ventana,
];
