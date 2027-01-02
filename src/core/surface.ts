// Front surface depth (mm) of the figure in src/render/figure.ts, measured on a 2 cm grid.
// Rows run from y = -0.36 m upward; columns run from the midline outward. Both sides are mirrored.
const COLUMNS = 11;
const ROWS = 40;
const BOTTOM = -0.36;
const OUTSIDE = -0.04;
// prettier-ignore
const DEPTH = [
  101, 104, 104, 99, 92, 87, 79, 65, 31, -29, -40,
  101, 104, 104, 99, 92, 87, 79, 65, 31, -29, -40,
  99, 103, 104, 103, 97, 91, 79, 64, 44, -16, -40,
  98, 104, 103, 104, 101, 93, 80, 62, 38, -22, -40,
  100, 103, 102, 102, 99, 93, 79, 60, 30, -30, -40,
  101, 102, 102, 100, 96, 86, 72, 50, 14, -40, -40,
  99, 99, 102, 98, 91, 80, 64, 41, -7, -40, -40,
  96, 99, 102, 98, 93, 79, 62, 39, -13, -40, -40,
  96, 101, 103, 100, 95, 79, 61, 38, -15, -40, -40,
  101, 104, 105, 102, 94, 80, 62, 37, -11, -40, -40,
  105, 107, 107, 103, 92, 79, 62, 37, -11, -40, -40,
  105, 106, 107, 104, 94, 82, 62, 36, -11, -40, -40,
  106, 108, 108, 105, 97, 83, 62, 36, -4, -40, -40,
  109, 111, 109, 107, 99, 84, 64, 41, 4, -40, -40,
  112, 114, 111, 109, 102, 87, 67, 46, 12, -40, -40,
  114, 116, 115, 114, 105, 90, 70, 51, 18, -40, -40,
  118, 119, 119, 116, 107, 94, 77, 58, 25, -35, -40,
  119, 120, 122, 117, 110, 101, 86, 66, 42, -18, -40,
  117, 118, 121, 118, 113, 108, 96, 78, 56, -4, -40,
  113, 116, 118, 117, 113, 108, 100, 85, 68, 8, -40,
  109, 113, 115, 114, 109, 104, 98, 88, 73, 25, -35,
  102, 105, 106, 106, 105, 100, 92, 82, 73, 25, -35,
  94, 94, 95, 95, 96, 91, 83, 76, 71, 25, -35,
  83, 83, 84, 84, 83, 80, 74, 69, 66, 25, -35,
  77, 76, 79, 74, 69, 64, 61, 59, 55, 25, -35,
  57, 61, 60, 60, 55, 47, 44, 43, 39, 25, -35,
  47, 45, 40, 38, 31, 24, 16, -3, -40, -40, -40,
  37, 33, 19, -2, -40, -40, -40, -40, -40, -40, -40,
  77, 65, 16, -40, -40, -40, -40, -40, -40, -40, -40,
  96, 88, 58, -2, -40, -40, -40, -40, -40, -40, -40,
  100, 93, 77, 34, -40, -40, -40, -40, -40, -40, -40,
  98, 91, 85, 54, -40, -40, -40, -40, -40, -40, -40,
  108, 89, 86, 60, -40, -40, -40, -40, -40, -40, -40,
  95, 86, 82, 60, -40, -40, -40, -40, -40, -40, -40,
  97, 94, 89, 54, -40, -40, -40, -40, -40, -40, -40,
  96, 94, 83, 42, -40, -40, -40, -40, -40, -40, -40,
  88, 86, 73, 26, -40, -40, -40, -40, -40, -40, -40,
  68, 64, 50, -10, -40, -40, -40, -40, -40, -40, -40,
  24, 12, -40, -40, -40, -40, -40, -40, -40, -40, -40,
  -40, -40, -40, -40, -40, -40, -40, -40, -40, -40, -40,
];

/** Furthest forward the body reaches. */
export const BODY_FRONT = Math.max(...DEPTH) / 1000;

// Collision layers use a 1 cm grid so that thin fingers still grow the surface sideways.
const FINE = 0.01;
const FINE_COLUMNS = COLUMNS * 2 - 1;
const FINE_ROWS = ROWS * 2 - 1;
const fine = new Float32Array(FINE_COLUMNS * FINE_ROWS);
const coarse = (c: number, r: number) => DEPTH[Math.min(r, ROWS - 1) * COLUMNS + Math.min(c, COLUMNS - 1)]! / 1000;
for (let r = 0; r < FINE_ROWS; r++) {
  for (let c = 0; c < FINE_COLUMNS; c++) {
    const c0 = c >> 1;
    const r0 = r >> 1;
    const c1 = c0 + (c & 1);
    const r1 = r0 + (r & 1);
    fine[r * FINE_COLUMNS + c] = (coarse(c0, r0) + coarse(c1, r0) + coarse(c0, r1) + coarse(c1, r1)) / 4;
  }
}

const layers: (Float32Array | undefined)[] = [];

// Grow the surface by a sphere of this radius once, so each lookup is one bilinear sample.
function layer(radius: number) {
  const slot = Math.round(radius * 1000);
  let grown = layers[slot];
  if (grown) return grown;
  grown = new Float32Array(FINE_COLUMNS * FINE_ROWS);
  const span = Math.floor(radius / FINE);
  for (let row = 0; row < FINE_ROWS; row++) {
    for (let col = 0; col < FINE_COLUMNS; col++) {
      let top = OUTSIDE;
      for (let dr = -span; dr <= span; dr++) {
        const r = row + dr;
        if (r < 0 || r >= FINE_ROWS) continue;
        for (let dc = -span; dc <= span; dc++) {
          const c = Math.abs(col + dc);
          const d2 = (dr * dr + dc * dc) * FINE * FINE;
          if (c >= FINE_COLUMNS || d2 > radius * radius) continue;
          const depth = fine[r * FINE_COLUMNS + c]!;
          if (depth > OUTSIDE + 1e-4) top = Math.max(top, depth + Math.sqrt(radius * radius - d2));
        }
      }
      grown[row * FINE_COLUMNS + col] = top;
    }
  }
  layers[slot] = grown;
  return grown;
}

/** How far a sphere at (x, y, z) must move forward to rest on the body surface. */
export function clearance(x: number, y: number, z: number, radius: number) {
  if (z >= BODY_FRONT + radius) return 0;
  const u = Math.abs(x) / FINE;
  const v = (y - BOTTOM) / FINE;
  if (u >= FINE_COLUMNS - 1 || v < 0 || v >= FINE_ROWS - 1) return 0;
  const grown = layer(radius);
  const c = Math.floor(u);
  const r = Math.floor(v);
  const fu = u - c;
  const i = r * FINE_COLUMNS + c;
  const low = grown[i]! + (grown[i + 1]! - grown[i]!) * fu;
  const high = grown[i + FINE_COLUMNS]! + (grown[i + FINE_COLUMNS + 1]! - grown[i + FINE_COLUMNS]!) * fu;
  const depth = low + (high - low) * (v - r);
  return depth > OUTSIDE + 1e-4 && depth > z ? depth - z : 0;
}
