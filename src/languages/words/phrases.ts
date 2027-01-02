import type { HandPose, Sign } from "../../core/types";
import { both, moving, on, word } from "../build";
import { bend, nails, shape, shapes, straight, thumb } from "../shapes";

// Manos con voz, Libre Acceso / CONAPRED (2011), pp. 14, 82, 93, 218.
// https://libreacceso.org/wp-content/uploads/2020/12/diccionario-de-senas-ManosVoz.pdf
const a = shape(thumb.side, {}, nails);
const bud = shape({ at: "middle-finger-tip", offset: [1, -2, 2] }, {}, bend(55, 45, 30));
const close = shape(
  { at: "index-finger-tip", offset: [1, -2, 2] },
  { index: bend(50, 40, 30), middle: bend(50, 40, 30) },
);
const time = on("temple", "index-finger-tip", shapes.flat, "in", "up", [-9, 2, 2]);

// Diccionario de Lengua de Señas Mexicana de la Ciudad de México, pp. 186, 382–383.
// https://pdh.cdmx.gob.mx/storage/app/media/banner/Dic_LSM%202.pdf
const small = word("PEQUEÑO", on("chest", "wrist", shape(thumb.out, {}, straight()), "in", "up", [-18, 0, 12]));
const tomorrow = word("MAÑANA", on("cheek", "thumb-tip", shapes.l, "in", "up", [-3, 0, 3]));
const pinch = shape({ at: "index-finger-tip", offset: [1, -1, 1.5] }, { index: bend(55, 45, 30) });

// Puebla, Sistema Municipal DIF, Manual de Lengua de Señas Mexicana, pp. 248, 253, 256, 259.
// https://www.utsem-morelos.edu.mx/files/2022/inclusion_universitaria/discapacidad_auditiva/Manual%20LSM.pdf
const arms = (gloss: string, high: HandPose, low: HandPose) =>
  moving(
    { gloss, frames: [{ ...high, other: low }] },
    ...[low, high, low, high].map((pose, i) => ({ ...pose, other: i % 2 ? low : high, ms: 185 })),
  );
const run = (y: number, z: number) => on("chest", "wrist", shapes.fist, "in", "up", [-14, y, z]);
const study = (y: number) => on("chest", "wrist", shapes.flat, "self", "up", [-9, y, 16]);

// Transcribed from Carlos Gonzalez, CC BY 3.0. https://www.youtube.com/watch?v=B0SiH792pHQ
const level = (y: number) => on("chest", "wrist", shape(thumb.out, {}, straight()), "down", "front", [-18, y, 16]);
const sometimes = arms("A VECES", level(7), level(-8));

// https://www.youtube.com/watch?v=U40386y9DLQ
const paired = on("chest", "index-finger-tip", shapes.u, "self", "in", [4, 3, 18]);
const later = moving(
  word("HASTA LUEGO", { ...paired, offset: [4, 10, 18], other: paired }),
  { offset: [4, 5, 18] },
  { ...on("chest", "wrist", shapes.l, "front", "up", [4, 1, 24]), other: undefined },
  { offset: [-8, 9, 29], fingers: ["up", "out"] },
  { offset: [-20, 2, 23], shape: a },
);

export const phrases: Sign[] = [
  sometimes,
  later,
  both(moving(small, { offset: [-4, 0, 12], ms: 350 })),
  moving(tomorrow, { shape: pinch }, { shape: shapes.l }, { shape: pinch }, { shape: shapes.l }),
  moving(word("COMER", on("mouth", "middle-finger-tip", bud, ["self", "in"], "up", [-2, -4, 10])), {
    offset: [0, 0, 1],
    ms: 330,
  }),
  moving(
    word("HOY", on("cheek", "thumb-tip", a, "front", "up", [-3, -1, 3])),
    { offset: [-6, -6, 6] },
    { offset: [-12, -8, 7], palm: ["in", "down"] },
  ),
  moving(word("PASADO", time), { offset: [-13, 9, -4] }, { offset: [-14, 8, -11] }),
  moving(word("FUTURO", time), { offset: [-9, 4, 9] }, { offset: [-9, 2, 16] }),
  moving(
    word("NO", {
      shape: shape(thumb.out, { index: straight(), middle: straight() }),
      palm: ["front", "down"],
      fingers: "in",
    }),
    { shape: close },
  ),
  moving(word("PLURAL", { shape: bud, palm: "front", fingers: "up" }), { shape: shapes.spread, offset: [0, -10, 0] }),
  arms("CORRER", run(12, 12), run(-14, 6)),
  moving(
    word("CAMINAR", { shape: shapes.v, palm: "self", fingers: "down" }),
    { offset: [6, 2, 0] },
    { offset: [12, 0, 0] },
    { offset: [18, 2, 0] },
    { offset: [24, 0, 0] },
  ),
  arms("ESTUDIAR", study(5), study(-6)),
  both(
    moving(
      word("TRABAJAR", on("chest", "wrist", shapes.flat, "down", "front", [-6, 2, 10])),
      { offset: [-15, -8, 10], fingers: ["front", "down"] },
      { offset: [-6, 2, 10], fingers: "front" },
      { offset: [-15, -8, 10], fingers: ["front", "down"] },
    ),
  ),
];
