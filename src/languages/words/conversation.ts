import type { Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { bend, curved, nails, shape, shapes, straight, thumb } from "../shapes";
import { lift, move, twice } from "./motion";

const a = shape(thumb.side, {}, nails);
const open = shape(thumb.out, {}, straight());
const curvedHand = shape(thumb.out, {}, bend(20, 15, 5));
const t = shape(thumb.between, { index: bend(70, 95, 55, 5) });
const raised = shape(thumb.out, { index: straight(), middle: straight() });
const hook = shape(thumb.overFist, { index: bend(10, 80, 30) });
const over = bend(25, 12, 5);
const n = shape({ at: "ring-finger-phalanx-proximal", offset: [0, -0.5, 1] }, { index: over, middle: over });
const f = shape(
  { at: "index-finger-phalanx-intermediate", offset: [0.8, 0, 1] },
  { index: bend(45, 75, 30) },
  straight(),
);
const forearm = on("chest", "wrist", shapes.fist, "down", "in", [4, -7, 15]);
const base = on("chest", "middle-finger-phalanx-proximal", shapes.flat, "up", "in", [0, -5, 15]);

export const conversation: Sign[] = [
  // Puebla DIF, Manual de Lengua de Señas Mexicana, pp. 222–223, 92–93, 237, 247, 254.
  // https://www.utsem-morelos.edu.mx/files/2022/inclusion_universitaria/discapacidad_auditiva/Manual%20LSM.pdf
  moving(
    word("HOLA", on("temple", "index-finger-tip", raised, "front", ["in", "up"], [-1, 1, 5])),
    { offset: [-8, 7, 8] },
    { offset: [-17, 9, 9], fingers: "up" },
  ),
  moving(
    word("GRACIAS", { ...on("chest", "middle-finger-phalanx-proximal", open, "down", "in", [4, 1, 15]), other: base }),
    { offset: [0, -2, 15] },
    { offset: [-9, 2, 18], palm: "in", fingers: "front" },
    { offset: [-21, 1, 19], palm: "up", fingers: ["out", "front"], shape: shapes.spread },
  ),
  both(
    move(
      "CÓMO",
      { shape: shape(thumb.beside, {}, bend(75, 10, 5)), palm: "down", fingers: "front", offset: [5, 0, 0] },
      [10, 4, 0],
      [14, 5, 0],
    ),
  ),
  moving(
    word("QUÉ", { shape: shapes.i, palm: "front", fingers: "up" }),
    { palm: "in", offset: [3, 2, 0] },
    { palm: "self", offset: [8, 0, 0] },
  ),
  twice("CUÁNDO", { shape: hook, palm: "front", fingers: ["up", "out"] }, { fingers: ["up", "in"], offset: [5, 0, 0] }),
  moving(word("CUÁNTO", { shape: shapes.fist, palm: "self", fingers: "up", offset: [4, -6, 0] }), {
    shape: shapes.spread,
    offset: [-2, 7, 0],
  }),
  move(
    "DÓNDE",
    {
      ...on("chest", "index-finger-tip", shapes.one, "down", "in", [-4, 5, 14]),
      other: on("chest", "index-finger-tip", shapes.one, "self", "up", [-7, -3, 14]),
    },
    [4, 6, 14],
    [7, -1, 14],
  ),
  twice(
    "QUIÉN",
    {
      ...on("chest", "index-finger-tip", shapes.one, "down", ["in", "up"], [-1, 7, 14]),
      other: on("chest", "index-finger-tip", shapes.one, "down", "in", [0, -6, 14]),
    },
    { fingers: "in", offset: [0, -4, 14] },
  ),
  word("HABER", on("chest", "middle-finger-phalanx-proximal", open, "down", "in", [1, 6, 8])),
  move("PODER", on("chest", "middle-finger-phalanx-proximal", open, "down", "in", [0, 6, 6]), [1, -4, 17]),
  moving(
    word("BEBER", on("mouth", "thumb-tip", shapes.y, "self", ["in", "up"], [-8, -9, 12])),
    { offset: [-4, -2, 6] },
    { offset: [-1, 0, 2], fingers: ["in", "down"] },
  ),
  move("DECIR", on("chin", "index-finger-tip", shapes.one, "self", ["in", "up"], [0, 0, 2]), [8, 3, 8], [14, 0, 10]),

  // Manos con voz (Libre Acceso / CONAPRED, 2011), pp. 22, 69–72, 78, 81–86, 94–96, 199, 209–211, 217.
  // https://libreacceso.org/wp-content/uploads/2020/12/diccionario-de-senas-ManosVoz.pdf
  move(
    "EN",
    {
      ...on("chest", "index-finger-tip", shapes.u, "down", ["in", "in", "in", "down"], [-5, 5, 16]),
      other: on("chest", "index-finger-phalanx-proximal", shapes.o, "self", "in", [-4, -3, 16]),
    },
    [4, -2, 16],
  ),
  move("BIEN", on("chin", "middle-finger-tip", shapes.flat, "self", "up", [0, 0, 2]), [-2, 0, 17]),
  moving(word("BUENO", on("chest", "middle-finger-phalanx-proximal", shapes.flat, "self", ["in", "up"], [5, 6, 4])), {
    offset: [0, 6, 19],
    fingers: "up",
  }),
  move("DÍA", { shape: shapes.d, palm: "front", fingers: "up", offset: [-5, 1, 0] }, [6, 8, 0], [17, 9, 3], [26, 2, 5]),
  move(
    "TARDE",
    { ...on("chest", "pinky-finger-phalanx-proximal", t, "self", "in", [4, -2, 15]), other: forearm },
    [12, -2, 10],
  ),
  both(move("CON", { shape: a, palm: "in", fingers: "front", offset: [4, 0, 0] }, [15, 0, 0])),
  both(move("DAR", { shape: shapes.d, palm: "self", fingers: "up", offset: [6, 2, -7] }, [6, 5, 1], [6, -5, 9])),
  both(move("GRANDE", { shape: open, palm: "in", fingers: "up", offset: [14, 0, 0] }, [-5, 0, 0])),
  move(
    "MÁS",
    {
      ...on("chest", "middle-finger-phalanx-proximal", shapes.flat, "down", ["in", "front"], [0, 5, 15]),
      other: { ...base, palm: "down" },
    },
    [0, -1, 15],
  ),
  word("MUCHO", {
    shape: shape({ at: "middle-finger-tip", offset: [1, -2, 2] }, {}, bend(55, 45, 30)),
    palm: "up",
    fingers: "front",
  }),
  moving(word("POCO", { shape: shape(thumb.across), palm: "in", fingers: "front" }), { shape: a }),
  move("NUNCA", { shape: n, palm: "in", fingers: "front", offset: [3, 9, 0] }, [7, 4, 0], [0, -2, 0], [5, -8, 0]),
  move("SABER", on("temple", "index-finger-tip", shapes.flat, "down", "in", [5, 1, 7]), [5, -7, 17], [5, -18, 19]),
  twice("SÍ", { shape: shapes.i, palm: "front", fingers: "up" }, { shape: shape(thumb.overFist, { pinky: curved }) }),
  move("SIEMPRE", on("cheek", "middle-finger-phalanx-proximal", a, "front", "up", [-3, 0, 5]), [-3, 0, 18]),
  lift("AYUDAR", a, 7),
  both(twice("FRÍO", { shape: f, palm: "in", fingers: "up", offset: [7, 0, 0] }, { offset: [7, 3, 0], ms: 110 })),
  twice("HACER", { shape: curvedHand, palm: "up", fingers: "front", offset: [4, 0, 0] }, { offset: [15, 0, 0] }),
  moving(
    word("JUGAR", {
      shape: shapes.i,
      palm: "down",
      fingers: "front",
      offset: [9, 4, 0],
      other: { shape: shapes.i, palm: "down", fingers: "front", offset: [9, -4, 0] },
    }),
    ...[1, 2, 3, 0, 1, 2, 3, 0].map((i) => {
      const y = 4 * Math.cos((i * Math.PI) / 2);
      const z = 4 * Math.sin((i * Math.PI) / 2);
      return {
        offset: [9, y, z] as [number, number, number],
        ms: 135,
        other: on("space", "wrist", shapes.i, "down", "front", [9, -y, -z - 6]),
      };
    }),
  ),
  moving(word("PERO", { shape: shapes.k, palm: "down", fingers: "in" }), { palm: "front", fingers: "up" }),

  // Diccionario de LSM de la Ciudad de México, pp. 171, 180, 271, 367.
  // https://pdh.cdmx.gob.mx/storage/app/media/banner/Dic_LSM%202.pdf
  moving(
    word("IR", {
      ...on("chest", "middle-finger-phalanx-proximal", open, "in", "front", [-2, -1, 13]),
      other: on("chest", "middle-finger-phalanx-proximal", open, "in", "front", [-2, -1, 13]),
    }),
    { offset: [-4, 9, 18], fingers: ["front", "up"] },
    { offset: [-6, 13, 25], fingers: "front" },
  ),
  move(
    "MUY",
    {
      ...on("chest", "middle-finger-phalanx-proximal", open, "up", "front", [-9, -6, 12]),
      other: on("chest", "middle-finger-phalanx-proximal", shapes.fist, "down", "in", [9, -12, 12]),
    },
    [-9, 11, 12],
  ),
  move("NADA", on("chin", "thumb-tip", a, "out", ["front", "up"], [0, -5, 6]), [0, -4, 13], [0, -7, 17]),
  move(
    "GUSTAR",
    on("chest", "index-finger-phalanx-proximal", shapes.l, "self", "in", [0, 5, 4]),
    [5, 0, 4],
    [0, -5, 4],
    [-5, 0, 4],
    [0, 5, 4],
  ),
];
