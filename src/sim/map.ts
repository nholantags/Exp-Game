import type { UnitKind } from './config';
import { H, W, dist, idx, type Pt } from './grid';

export type Ground = 'snow' | 'mud' | 'trench' | 'hill';
export type PropKind = 'tree' | 'wreck' | 'crates';
export type MapId = 'line' | 'bulge' | 'redoubts';

export interface Battlefield {
  ground: Ground[];
  /** High ground: longer sight and range, but no cover. */
  hills: Pt[];
  walls: Pt[];
  props: (Pt & { kind: PropKind })[];
  /** Two landing spots inside the position, and two out in the open for harder stages. */
  drops: Pt[];
  farDrops: Pt[];
  /** Where troopers start: at the front, on high ground, and behind the line. */
  posts: { front: Pt[]; high: Pt[]; rear: Pt[] };
  /** Troopers can be placed anywhere left of this column before the fight. */
  deployLimit: number;
}

export const CORE: Pt = { x: 5, y: 11 };
export const CORE_TILES: Pt[] = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: CORE.x + dx, y: CORE.y + dy })));

type Spot = readonly [number, number];
const pts = (list: readonly Spot[]): Pt[] => list.map(([x, y]) => ({ x, y }));

function build(o: {
  mud: number; trenches: Spot[][]; hills: Spot[]; walls: Spot[]; drops: Spot[]; farDrops: Spot[];
  trees: Spot[]; wrecks: Spot[]; crates: Spot[]; front: Spot[]; rear: Spot[]; deployLimit: number;
}): Battlefield {
  const ground: Ground[] = Array(W * H).fill('snow');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = Math.sin(x * 0.55 + y * 0.3 + o.mud) + Math.sin(y * 0.7 - x * 0.22 + o.mud) + Math.sin(x * 0.31 + 2);
    if (n > 0.55 && x > 7) ground[idx(x, y)] = 'mud';
  }
  // Each trench runs through its corners, across first and then down.
  for (const line of o.trenches) for (let k = 1; k < line.length; k++) {
    let [x, y] = line[k - 1];
    const [tx, ty] = line[k];
    ground[idx(x, y)] = 'trench';
    while (x !== tx) { x += Math.sign(tx - x); ground[idx(x, y)] = 'trench'; }
    while (y !== ty) { y += Math.sign(ty - y); ground[idx(x, y)] = 'trench'; }
  }
  for (const [x, y] of o.hills) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (ground[idx(x + dx, y + dy)] !== 'trench') ground[idx(x + dx, y + dy)] = 'hill';
  const kept = pts([...o.drops, ...o.farDrops]);
  const free = (p: Pt) => ground[idx(p.x, p.y)] !== 'trench' && ground[idx(p.x, p.y)] !== 'hill' && kept.every((z) => dist(z, p) >= 1.5) && !o.walls.some(([x, y]) => x === p.x && y === p.y);
  const props = ([['tree', o.trees], ['wreck', o.wrecks], ['crates', o.crates]] as const).flatMap(([kind, list]) => pts(list).filter(free).map((p) => ({ ...p, kind })));
  return { ground, hills: pts(o.hills), walls: pts(o.walls), props, drops: pts(o.drops), farDrops: pts(o.farDrops), posts: { front: pts(o.front), high: pts(o.hills), rear: pts(o.rear) }, deployLimit: o.deployLimit };
}

const column = (x: number, from: number, to: number, gaps: number[] = []): Spot[] => Array.from({ length: to - from + 1 }, (_, k) => from + k).filter((y) => !gaps.includes(y)).map((y) => [x, y] as const);
const inner = [...column(9, 8, 9), ...column(9, 13, 14)];

export const MAPS: Record<MapId, Battlefield> = {
  /** Two long lines joined by crossings. */
  line: build({
    mud: 0,
    trenches: [
      [[11, 2], [11, 4], [12, 7], [11, 8], [11, 12], [12, 12], [12, 15], [11, 16], [11, 19]],
      [[19, 2], [19, 4], [20, 7], [19, 8], [19, 12], [20, 12], [20, 15], [19, 16], [19, 19]],
      [[8, 11], [19, 11]], [[12, 4], [19, 4]],
    ],
    hills: [[17, 6], [17, 13]], walls: [...column(23, 1, 20, [6, 7, 14, 15]), ...inner],
    drops: [[15, 7], [16, 15]], farDrops: [[27, 11], [26, 17]],
    trees: [[26, 2], [29, 3], [31, 6], [25, 8], [30, 9], [34, 5], [33, 12], [29, 14], [31, 17], [27, 19], [35, 15], [25, 13], [34, 19], [16, 2], [15, 18], [8, 4], [7, 18], [3, 5], [3, 17], [17, 8], [36, 9], [32, 1], [14, 13], [16, 19]],
    wrecks: [[28, 7], [32, 15], [30, 12]], crates: [[14, 9], [14, 6], [8, 8], [17, 17]],
    front: [[20, 5], [20, 14], [19, 10], [19, 18]], rear: [[17, 11], [14, 11], [12, 7], [12, 15]], deployLimit: 22,
  }),
  /** The front bends out toward the swarm, so bugs reach the middle first. */
  bulge: build({
    mud: 1.7,
    trenches: [[[15, 2], [15, 5], [18, 5], [18, 8], [21, 8], [21, 14], [18, 14], [18, 17], [15, 17], [15, 20]], [[8, 11], [21, 11]], [[12, 4], [12, 18]], [[12, 5], [15, 5]], [[12, 17], [15, 17]]],
    hills: [[17, 9], [16, 14]],
    walls: [...column(19, 1, 3), ...column(22, 4, 6, [5]), ...column(25, 7, 15, [11]), ...column(22, 16, 18, [17]), ...column(19, 19, 20), ...inner],
    drops: [[15, 8], [14, 13]], farDrops: [[29, 8], [28, 16]],
    trees: [[24, 2], [27, 4], [30, 5], [33, 3], [28, 11], [31, 10], [35, 8], [32, 13], [30, 18], [26, 19], [34, 17], [36, 12], [23, 20], [9, 3], [7, 17], [3, 6], [2, 15], [18, 11], [36, 3], [10, 19], [29, 1]],
    wrecks: [[28, 6], [33, 7], [27, 13], [31, 15]], crates: [[14, 10], [10, 8], [18, 13], [10, 15]],
    front: [[21, 9], [21, 13], [18, 6], [18, 16]], rear: [[17, 11], [13, 11], [12, 7], [12, 15]], deployLimit: 24,
  }),
  /** Two strongpoints out front with open ground between them. */
  redoubts: build({
    mud: 3.4,
    trenches: [[[20, 3], [23, 3], [23, 7], [20, 7], [20, 3]], [[20, 15], [23, 15], [23, 19], [20, 19], [20, 15]], [[13, 3], [13, 19]], [[13, 5], [20, 5]], [[13, 17], [20, 17]], [[8, 11], [16, 11]]],
    hills: [[18, 9], [18, 13]],
    walls: [...column(26, 2, 8, [5]), ...column(26, 14, 20, [17]), ...column(21, 9, 13, [11]), ...inner],
    drops: [[16, 7], [16, 15]], farDrops: [[26, 11], [30, 6]],
    trees: [[28, 1], [31, 3], [34, 6], [29, 9], [33, 10], [30, 13], [35, 14], [29, 18], [32, 20], [36, 18], [24, 1], [24, 21], [10, 4], [9, 18], [3, 4], [3, 18], [17, 2], [16, 20], [37, 8], [15, 13]],
    wrecks: [[28, 4], [28, 15], [32, 16], [31, 8]], crates: [[21, 5], [21, 17], [11, 8], [15, 9]],
    front: [[23, 5], [23, 17], [21, 7], [21, 15]], rear: [[15, 11], [12, 11], [13, 7], [13, 15]], deployLimit: 25,
  }),
};

const POST: Record<UnitKind, (keyof Battlefield['posts'])[]> = {
  rifleman: ['front', 'high', 'rear'], heavy: ['front', 'rear', 'high'], sniper: ['high', 'rear', 'front'],
  engineer: ['rear', 'front', 'high'], bombardier: ['rear', 'high', 'front'], medic: ['rear', 'front', 'high'],
};
/** A sensible starting spot for each trooper, one per tile. */
export function startingPosts(map: Battlefield, squad: UnitKind[]): Pt[] {
  const left = { front: [...map.posts.front], high: [...map.posts.high], rear: [...map.posts.rear] };
  return squad.map((k) => left[POST[k].find((p) => left[p].length)!].shift()!);
}
