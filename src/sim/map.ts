import { H, W, dist, idx, type Pt } from './grid';

export type Ground = 'snow' | 'mud' | 'trench' | 'hill';
export type PropKind = 'tree' | 'wreck' | 'crates';

export const CORE: Pt = { x: 5, y: 11 };
export const CORE_TILES: Pt[] = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: CORE.x + dx, y: CORE.y + dy })));
/** Drop ships take turns between these two spots, both inside the player's position. */
export const DROP_ZONES: Pt[] = [{ x: 15, y: 7 }, { x: 16, y: 15 }];
/** Troopers can be placed anywhere left of this column before the fight. */
export const DEPLOY_LIMIT = 22;

/** High ground behind the front trench: longer sight and range, but no cover. */
export const HILLS: Pt[] = [{ x: 17, y: 6 }, { x: 17, y: 13 }];

export const GROUND: Ground[] = Array(W * H).fill('snow');
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const n = Math.sin(x * 0.55 + y * 0.3) + Math.sin(y * 0.7 - x * 0.22) + Math.sin(x * 0.31 + 2);
  if (n > 0.55 && x > 7) GROUND[idx(x, y)] = 'mud';
}
const dig = (x: number, y: number) => { GROUND[idx(x, y)] = 'trench'; };
for (const line of [11, 19]) {
  for (let y = 2; y < 20; y++) {
    const jog = (v: number) => line + (((v / 4) | 0) % 2 === 0 ? 0 : 1);
    dig(jog(y), y);
    if (jog(y) !== jog(y - 1) && y > 2) dig(jog(y - 1), y);
  }
}
for (let x = 8; x < 20; x++) dig(x, 11);
for (let x = 12; x < 20; x++) dig(x, 4);

for (const h of HILLS) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) GROUND[idx(h.x + dx, h.y + dy)] = 'hill';

export const WALLS: Pt[] = [];
for (let y = 1; y < 21; y++) if (![6, 7, 14, 15].includes(y)) WALLS.push({ x: 23, y });
for (const y of [8, 9, 13, 14]) WALLS.push({ x: 9, y });

export const PROPS: (Pt & { kind: PropKind })[] = [
  ...([[26, 2], [29, 3], [31, 6], [25, 8], [30, 9], [34, 5], [33, 12], [29, 14], [31, 17], [27, 19], [35, 15], [25, 13], [34, 19], [16, 2], [15, 18], [8, 4], [7, 18], [3, 5], [3, 17], [17, 8], [36, 9], [32, 1], [14, 13], [16, 19]] as const).map(([x, y]) => ({ x, y, kind: 'tree' as const })),
  ...([[28, 7], [32, 15], [30, 12]] as const).map(([x, y]) => ({ x, y, kind: 'wreck' as const })),
  ...([[14, 9], [14, 6], [8, 8], [17, 17]] as const).map(([x, y]) => ({ x, y, kind: 'crates' as const })),
].filter((p) => DROP_ZONES.every((z) => dist(z, p) >= 1.5));
