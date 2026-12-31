export interface Pt { x: number; y: number }

export const W = 40;
export const H = 22;
export const idx = (x: number, y: number) => y * W + x;
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** Tile centres sit on whole numbers. */
export const tileOf = (p: Pt): Pt => ({
  x: Math.min(W - 1, Math.max(0, Math.round(p.x))),
  y: Math.min(H - 1, Math.max(0, Math.round(p.y))),
});

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Neighbouring tiles that can be stepped to without cutting a blocked corner. */
export function neighbours(x: number, y: number, open: (i: number) => boolean): Pt[] {
  const out: Pt[] = [];
  for (const [dx, dy] of STEPS) {
    const nx = x + dx, ny = y + dy;
    if (!inside(nx, ny) || !open(idx(nx, ny))) continue;
    if (dx && dy && (!open(idx(nx, y)) || !open(idx(x, ny)))) continue;
    out.push({ x: nx, y: ny });
  }
  return out;
}

/** Travel cost from every tile to the nearest goal. `cost(i)` is the price of entering a tile; Infinity blocks it. */
export function distanceField(cost: (i: number) => number, goals: Pt[]): Float64Array {
  const d = new Float64Array(W * H).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (v: number, i: number) => {
    heap.push([v, i]);
    for (let c = heap.length - 1; c > 0;) {
      const p = (c - 1) >> 1;
      if (heap[p][0] <= heap[c][0]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let p = 0; ;) {
        let c = 2 * p + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[p][0] <= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        p = c;
      }
    }
    return top;
  };
  for (const g of goals) { d[idx(g.x, g.y)] = 0; push(0, idx(g.x, g.y)); }
  const open = (i: number) => cost(i) < Infinity;
  while (heap.length) {
    const [v, i] = pop();
    if (v > d[i]) continue;
    const x = i % W, y = (i / W) | 0;
    for (const n of neighbours(x, y, open)) {
      const j = idx(n.x, n.y);
      const nv = v + cost(j) * (n.x !== x && n.y !== y ? Math.SQRT2 : 1);
      if (nv < d[j]) { d[j] = nv; push(nv, j); }
    }
  }
  return d;
}

/** Every tile a straight line passes through, in order. */
export function tilesOnLine(a: Pt, b: Pt): number[] {
  const n = Math.ceil(dist(a, b) * 4) || 1;
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    const t = tileOf({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    const i = idx(t.x, t.y);
    if (out[out.length - 1] !== i) out.push(i);
  }
  return out;
}

/** The nearest open tiles to a point, closest first, skipping any in `taken`. */
export function openTilesNear(open: (i: number) => boolean, p: Pt, count: number, taken: Set<number> = new Set()): Pt[] {
  const all: Pt[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (open(idx(x, y)) && !taken.has(idx(x, y))) all.push({ x, y });
  return all.sort((a, b) => dist(a, p) - dist(b, p)).slice(0, count);
}

/** Waypoints from `from` to an open tile, straightened where the way is clear. Empty if there is no route. */
export function findPath(open: (i: number) => boolean, from: Pt, to: Pt): Pt[] {
  const start = tileOf(from);
  const si = idx(start.x, start.y);
  const passable = (i: number) => i === si || open(i);
  const field = distanceField((i) => (passable(i) ? 1 : Infinity), [to]);
  if (field[si] === Infinity) return [];
  const tiles: Pt[] = [];
  let at = start;
  while (at.x !== to.x || at.y !== to.y) {
    at = neighbours(at.x, at.y, passable).reduce((b, n) => (field[idx(n.x, n.y)] < field[idx(b.x, b.y)] ? n : b), at);
    tiles.push(at);
  }
  const out: Pt[] = [];
  let anchor: Pt = from;
  for (let k = 0; k < tiles.length; k++) {
    const next = tiles[k + 1];
    if (!next || !wideLineOpen(passable, anchor, next)) { out.push(tiles[k]); anchor = tiles[k]; }
  }
  return out.length ? out : [to];
}

/** Like a straight line check, but leaves room for shoulders so nobody clips a corner. */
function wideLineOpen(open: (i: number) => boolean, a: Pt, b: Pt): boolean {
  const l = dist(a, b) || 1, ox = (-(b.y - a.y) / l) * 0.35, oy = ((b.x - a.x) / l) * 0.35;
  return [1, -1].every((s) =>
    tilesOnLine({ x: a.x + ox * s, y: a.y + oy * s }, { x: b.x + ox * s, y: b.y + oy * s }).every(open));
}
