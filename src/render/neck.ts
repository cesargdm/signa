import { BufferAttribute, BufferGeometry, MathUtils, Vector3 } from "three";

const prepared = new WeakSet<BufferGeometry>();

/**
 * Smooths the coarse shading of the neck and carries its base down inside the collar,
 * so no gap opens when the head turns.
 */
export function prepareNeck(source: BufferGeometry): BufferGeometry {
  if (prepared.has(source)) return source;
  const pos = source.getAttribute("position");
  const nor = source.getAttribute("normal");
  const col = source.getAttribute("color");
  const index = source.getIndex();
  if (!pos || !nor || !col || !index) return source;

  const n = pos.count;
  const P: number[] = [];
  const N: number[] = [];
  const C: number[] = [];
  for (let i = 0; i < n; i++) {
    P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    N.push(nor.getX(i), nor.getY(i), nor.getZ(i));
    C.push(col.getX(i), col.getY(i), col.getZ(i));
  }
  const I = Array.from(index.array as ArrayLike<number>);

  // Weld split vertices for smoothing.
  const ids = new Map<string, number>();
  const weld = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(P[i * 3]! * 1e4)},${Math.round(P[i * 3 + 1]! * 1e4)},${Math.round(P[i * 3 + 2]! * 1e4)}`;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = i));
    weld[i] = id;
  }
  const edges = new Map<number, { a: number; b: number; count: number }>();
  const near = new Map<number, Set<number>>();
  const link = (a: number, b: number) => (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b);
  for (let t = 0; t < I.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = I[t + e]!;
      const b = I[t + ((e + 1) % 3)]!;
      const wa = weld[a]!;
      const wb = weld[b]!;
      link(wa, wb);
      link(wb, wa);
      const key = Math.min(wa, wb) * n + Math.max(wa, wb);
      const edge = edges.get(key);
      if (edge) edge.count++;
      else edges.set(key, { a, b, count: 1 });
    }
  }
  const open = [...edges.values()].filter((e) => e.count === 1);
  const isBase = (i: number) => P[i * 3 + 1]! < 0.185;
  const pinned = new Set<number>();
  for (const { a, b } of open) {
    if (isBase(a) && isBase(b)) continue;
    pinned.add(weld[a]!);
    pinned.add(weld[b]!);
  }

  const weight = (i: number) => (pinned.has(i) ? 0 : 1 - MathUtils.smoothstep(P[i * 3 + 1]!, 0.2, 0.235));
  const v = new Vector3();
  for (const [data, passes] of [
    [N, 6],
    [C, 3],
  ] as const) {
    for (let pass = 0; pass < passes; pass++) {
      const next = data.slice(0, n * 3);
      for (const [i, around] of near) {
        const w = weight(i) * 0.6;
        if (!w) continue;
        v.set(0, 0, 0);
        for (const j of around) {
          v.x += data[j * 3]!;
          v.y += data[j * 3 + 1]!;
          v.z += data[j * 3 + 2]!;
        }
        v.divideScalar(around.size);
        next[i * 3] = data[i * 3]! + (v.x - data[i * 3]!) * w;
        next[i * 3 + 1] = data[i * 3 + 1]! + (v.y - data[i * 3 + 1]!) * w;
        next[i * 3 + 2] = data[i * 3 + 2]! + (v.z - data[i * 3 + 2]!) * w;
      }
      for (let i = 0; i < n * 3; i++) data[i] = next[i]!;
    }
  }
  for (let i = 0; i < n; i++) {
    const j = weld[i]! * 3;
    v.fromArray(N, j)
      .normalize()
      .toArray(N, i * 3);
    for (let k = 0; k < 3; k++) C[i * 3 + k] = C[j + k]!;
  }

  const skirt = new Map<number, number>();
  const lower = (i: number) => {
    const id = weld[i]!;
    let out = skirt.get(id);
    if (out === undefined) {
      out = P.length / 3;
      skirt.set(id, out);
      P.push(P[i * 3]! * 1.08, P[i * 3 + 1]! - 0.035, P[i * 3 + 2]! * 1.05);
      N.push(N[i * 3]!, N[i * 3 + 1]!, N[i * 3 + 2]!);
      C.push(C[i * 3]! * 0.8, C[i * 3 + 1]! * 0.8, C[i * 3 + 2]! * 0.8);
    }
    return out;
  };
  for (const { a, b } of open) {
    if (!isBase(a) || !isBase(b)) continue;
    const la = lower(a);
    const lb = lower(b);
    I.push(b, a, la, b, la, lb);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(N), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(C), 3));
  geometry.setIndex(I);
  prepared.add(geometry);
  return geometry;
}
