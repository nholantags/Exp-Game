import * as C from './config';
import { H, W, dist, distanceField, findPath, idx, inside, neighbours, openTilesNear, tileOf, tilesOnLine, type Pt } from './grid';
import { CORE, CORE_TILES, DEPLOY_LIMIT, DROP_ZONES, GROUND, PROPS, WALLS, type PropKind } from './map';

export type Order =
  | { kind: 'move' }
  | { kind: 'repair'; target: number | 'core' }
  | { kind: 'clear'; prop: number }
  | { kind: 'grenade'; x: number; y: number };

export interface Unit extends Pt {
  id: number; kind: C.UnitKind; callsign: string; hp: number;
  ammo: number; grenades: number; materials: number;
  cooldown: number; facing: number; moving: boolean; repairing: boolean;
  path: Pt[]; order: Order | null;
}
export interface Bug extends Pt { id: number; hp: number; cooldown: number; facing: number; delay: number }
export interface Wall extends Pt { hp: number }
export interface Prop extends Pt { kind: PropKind; hp: number }
export interface Crate extends Pt { id: number; ammo: number; grenades: number; materials: number; health: number }
export interface Grenade extends Pt { fromX: number; fromY: number; t: number }

/** Plain data only, so a whole stage can be saved as text. */
export interface State {
  version: 1; phase: 'deploy' | 'fight' | 'won' | 'lost'; t: number; rng: number; nextId: number;
  units: Unit[]; bugs: Bug[]; walls: Wall[]; props: Prop[]; crates: Crate[]; grenades: Grenade[];
  core: number; wave: number; nextWave: number; drops: number; nextDrop: number; kills: number;
}

/** Things that happened during a step, for drawing and sound. */
export type GameEvent =
  | { kind: 'shot'; by: number; from: Pt; to: Pt; hit: boolean }
  | { kind: 'blast'; at: Pt }
  | { kind: 'bugDied'; at: Pt; facing: number }
  | { kind: 'bite'; at: Pt }
  | { kind: 'unitDown'; id: number }
  | { kind: 'wallDown' | 'propDown'; at: Pt }
  | { kind: 'crateLanded' | 'supplied'; at: Pt }
  | { kind: 'wave'; size: number };

export function newGame(seed = 1): State {
  let id = 1;
  return {
    version: 1, phase: 'deploy', t: 0, rng: seed >>> 0, nextId: 100,
    units: C.SQUAD.map((s) => {
      const d = C.UNIT[s.kind];
      return { id: id++, kind: s.kind, callsign: s.callsign, x: s.x, y: s.y, hp: d.hp, ammo: d.ammo, grenades: d.grenades, materials: d.materials, cooldown: 0, facing: 0, moving: false, repairing: false, path: [], order: null };
    }),
    bugs: [], crates: [], grenades: [],
    walls: WALLS.map((w) => ({ ...w, hp: C.WALL_HP })),
    props: PROPS.map((p) => ({ ...p, hp: C.PROP_HP[p.kind] })),
    core: C.CORE_HP, wave: 0, nextWave: C.WAVE.first, drops: 0, nextDrop: C.DROP.first, kills: 0,
  };
}

function random(s: State): number {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---- what stands where -------------------------------------------------------------------------

const coreTiles = new Set(CORE_TILES.map((p) => idx(p.x, p.y)));

function solidTiles(s: State): Set<number> {
  const solid = new Set(coreTiles);
  for (const w of s.walls) if (w.hp > 0) solid.add(idx(w.x, w.y));
  for (const p of s.props) if (p.hp > 0) solid.add(idx(p.x, p.y));
  return solid;
}
const propTiles = (s: State) => new Map(s.props.filter((p) => p.hp > 0).map((p) => [idx(p.x, p.y), p]));
export const alive = (u: { hp: number }) => u.hp > 0;
export const groundAt = (p: Pt) => { const t = tileOf(p); return GROUND[idx(t.x, t.y)]; };
export const dropZone = (s: State): Pt => DROP_ZONES[s.drops % DROP_ZONES.length];
export const timeLeft = (s: State) => Math.max(0, C.STAGE_SECONDS - s.t);

// ---- orders --------------------------------------------------------------------------------------

const find = (s: State, id: number) => s.units.find((u) => u.id === id && alive(u));

function send(s: State, u: Unit, to: Pt, order: Order) {
  const solid = solidTiles(s);
  const open = (i: number) => !solid.has(i);
  u.path = findPath(open, u, openTilesNear(open, to, 1)[0]);
  u.order = order;
  u.repairing = false;
}

/** Sends troopers to a spot, each to their own tile. Before the fight it places them instead. */
export function orderMove(s: State, ids: number[], to: Pt) {
  const units = ids.map((id) => find(s, id)).filter((u) => !!u);
  const solid = solidTiles(s);
  const taken = new Set(s.units.filter((u) => alive(u) && !units.includes(u)).map((u) => {
    const end = tileOf(u.path[u.path.length - 1] ?? u);
    return idx(end.x, end.y);
  }));
  const limit = s.phase === 'deploy' ? DEPLOY_LIMIT : W;
  const open = (i: number) => !solid.has(i) && i % W <= limit;
  const spots = openTilesNear(open, to, units.length, taken);
  units.forEach((u, k) => {
    if (s.phase === 'deploy') Object.assign(u, spots[k]);
    else send(s, u, spots[k], { kind: 'move' });
  });
}

/** Sends an engineer to fix a wall (by its place in `walls`) or the base. */
export function orderRepair(s: State, id: number, target: number | 'core') {
  const u = find(s, id);
  if (!u || u.kind !== 'engineer' || s.phase !== 'fight') return;
  approach(s, u, target === 'core' ? CORE_TILES : [s.walls[target]], C.REPAIR.reach - 0.2, { kind: 'repair', target });
}

/** Has a trooper shoot a tree or other cover apart. */
export function orderClear(s: State, id: number, prop: number) {
  const u = find(s, id);
  if (!u || s.phase !== 'fight' || s.props[prop].hp <= 0) return;
  approach(s, u, [s.props[prop]], C.UNIT[u.kind].range - 1, { kind: 'clear', prop });
}

export function orderGrenade(s: State, id: number, at: Pt) {
  const u = find(s, id);
  if (!u || u.grenades < 1 || s.phase !== 'fight') return;
  approach(s, u, [at], C.GRENADE.range - 0.5, { kind: 'grenade', x: at.x, y: at.y });
}

/** Walks to the closest reachable tile within `reach` of any target; stays put if already there. */
function approach(s: State, u: Unit, targets: Pt[], reach: number, order: Order) {
  if (targets.some((p) => dist(u, p) <= reach)) { u.path = []; u.order = order; return; }
  const solid = solidTiles(s), here = tileOf(u);
  const field = distanceField((i) => (solid.has(i) && i !== idx(here.x, here.y) ? Infinity : 1), [here]);
  let best: Pt | null = null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const near = targets.some((p) => dist({ x, y }, p) <= reach);
    if (near && field[idx(x, y)] < (best ? field[idx(best.x, best.y)] : Infinity)) best = { x, y };
  }
  if (best) send(s, u, best, order);
}

export function startFight(s: State) { if (s.phase === 'deploy') s.phase = 'fight'; }

// ---- one tick --------------------------------------------------------------------------------------

export function step(s: State): GameEvent[] {
  const ev: GameEvent[] = [];
  if (s.phase !== 'fight') return ev;
  s.t += C.DT;
  spawn(s, ev);
  supply(s, ev);
  for (const u of s.units) if (alive(u)) stepUnit(s, u, ev);
  stepGrenades(s, ev);
  stepBugs(s, ev);
  s.bugs = s.bugs.filter((b) => {
    if (alive(b)) return true;
    s.kills++;
    ev.push({ kind: 'bugDied', at: { x: b.x, y: b.y }, facing: b.facing });
    return false;
  });
  if (s.core <= 0 || !s.units.some(alive)) s.phase = 'lost';
  else if (s.t >= C.STAGE_SECONDS) s.phase = 'won';
  return ev;
}

function spawn(s: State, ev: GameEvent[]) {
  if (s.t < s.nextWave) return;
  const size = Math.round(C.WAVE.base + C.WAVE.growth * s.wave);
  const lane = 2 + random(s) * (H - 5);
  for (let k = 0; k < size; k++) {
    const y = Math.min(H - 2, Math.max(1, lane + (random(s) - 0.5) * 2 * C.WAVE.spread));
    s.bugs.push({ id: s.nextId++, x: W - 1, y, hp: C.BUG.hp, cooldown: 0, facing: Math.PI, delay: random(s) * 4 });
  }
  s.wave++;
  s.nextWave += C.WAVE.every;
  ev.push({ kind: 'wave', size });
}

function supply(s: State, ev: GameEvent[]) {
  if (s.t >= s.nextDrop) {
    const at = dropZone(s);
    s.crates.push({ id: s.nextId++, ...at, ...C.CRATE });
    s.drops++;
    s.nextDrop += C.DROP.every;
    ev.push({ kind: 'crateLanded', at });
  }
  for (const c of s.crates) for (const u of s.units) {
    if (!alive(u) || dist(u, c) > C.DROP.reach) continue;
    const max = C.UNIT[u.kind];
    const take = (have: number, cap: number, left: number) => Math.max(0, Math.min(cap - have, left));
    const ammo = take(u.ammo, max.ammo, c.ammo), grenades = take(u.grenades, max.grenades, c.grenades);
    const materials = take(u.materials, max.materials, c.materials), health = take(u.hp, max.hp, c.health);
    if (ammo + grenades + materials + health < 1) continue;
    u.ammo += ammo; c.ammo -= ammo;
    u.grenades += grenades; c.grenades -= grenades;
    u.materials += materials; c.materials -= materials;
    u.hp += health; c.health -= health;
    ev.push({ kind: 'supplied', at: { x: c.x, y: c.y } });
  }
  s.crates = s.crates.filter((c) => c.ammo + c.grenades + c.materials + c.health >= 1);
}

function stepUnit(s: State, u: Unit, ev: GameEvent[]) {
  const def = C.UNIT[u.kind];
  u.cooldown = Math.max(0, u.cooldown - C.DT);
  walk(s, u, def.speed);
  if (!u.moving) followOrder(s, u, ev);
  if (u.kind === 'engineer') repair(s, u);
  if (u.cooldown > 0) return;

  const cover = propTiles(s);
  const inWay = (to: Pt) => tilesOnLine(u, to).map((i) => cover.get(i)).find((p) => p);
  const near = s.bugs.filter((b) => alive(b) && b.delay <= 0 && dist(u, b) <= def.range).sort((a, b) => dist(u, a) - dist(u, b));
  // Prefer a bug in the open; otherwise shoot through whatever hides the closest one.
  const target = near.find((b) => !inWay(b)) ?? near[0];
  const clearing = u.order?.kind === 'clear' && !u.moving ? s.props[u.order.prop] : null;
  const aim: Pt | null = target ?? clearing;
  if (!aim || (u.repairing && dist(u, aim) > 3)) return;

  u.facing = Math.atan2(aim.y - u.y, aim.x - u.x);
  if (u.ammo < 1) {
    if (target && dist(u, target) <= C.MELEE.range) { target.hp -= C.MELEE.damage; u.cooldown = C.MELEE.interval; ev.push({ kind: 'bite', at: { x: target.x, y: target.y } }); }
    return;
  }
  u.ammo--;
  u.cooldown = def.interval;
  const blocker = inWay(aim);
  const chance = def.accuracy * (u.moving ? C.MOVING_ACCURACY : 1) * (1 - (0.35 * dist(u, aim)) / def.range);
  const hit = !!blocker || random(s) < chance;
  if (blocker) damageProp(blocker, def.damage, ev);
  else if (hit && target) target.hp -= def.damage;
  const end: Pt = blocker ?? aim, miss = hit ? 0 : 0.9;
  ev.push({ kind: 'shot', by: u.id, from: { x: u.x, y: u.y }, to: { x: end.x + (hit ? 0 : miss), y: end.y + (hit ? 0 : u.id % 2 ? miss : -miss) }, hit });
}

function walk(s: State, u: Unit, speed: number) {
  u.moving = u.path.length > 0;
  if (!u.moving) return;
  let left = speed * C.SPEED_ON[groundAt(u)] * C.DT;
  const solid = solidTiles(s);
  while (left > 0 && u.path.length) {
    const next = u.path[0], d = dist(u, next), t = tileOf(next);
    if (solid.has(idx(t.x, t.y))) { u.path = []; break; }
    if (d > 0.01) u.facing = Math.atan2(next.y - u.y, next.x - u.x);
    if (d <= left) { u.x = next.x; u.y = next.y; u.path.shift(); left -= d; }
    else { u.x += ((next.x - u.x) / d) * left; u.y += ((next.y - u.y) / d) * left; left = 0; }
  }
}

function followOrder(s: State, u: Unit, ev: GameEvent[]) {
  const o = u.order;
  if (!o) return;
  if (o.kind === 'move') u.order = null;
  else if (o.kind === 'clear' && s.props[o.prop].hp <= 0) u.order = null;
  else if (o.kind === 'grenade') {
    u.order = null;
    if (u.grenades < 1 || dist(u, o) > C.GRENADE.range) return;
    u.grenades--;
    u.cooldown = 0.7;
    u.facing = Math.atan2(o.y - u.y, o.x - u.x);
    s.grenades.push({ x: o.x, y: o.y, fromX: u.x, fromY: u.y, t: 0 });
  }
  void ev;
}

/** An engineer standing still fixes what they were sent to, then anything else within reach. */
function repair(s: State, u: Unit) {
  u.repairing = false;
  if (u.moving || u.materials <= 0) return;
  const inReach = (p: Pt) => dist(u, p) <= C.REPAIR.reach;
  const occupied = (w: Wall) => [...s.units, ...s.bugs].some((o) => alive(o) && dist(o, w) < 0.7);
  const fixable = (w: Wall | undefined) => !!w && w.hp < C.WALL_HP && inReach(w) && (w.hp > 0 || !occupied(w));
  const sent = u.order?.kind === 'repair' ? u.order.target : null;
  const core = s.core < C.CORE_HP && CORE_TILES.some(inReach);
  const wall = typeof sent === 'number' && fixable(s.walls[sent]) ? s.walls[sent] : s.walls.find(fixable);
  const amount = C.REPAIR.perSecond * C.DT;
  if (wall && !(sent === 'core' && core)) {
    const hp = Math.min(amount, C.WALL_HP - wall.hp, u.materials * C.REPAIR.wallHpPerMaterial);
    wall.hp += hp; u.materials -= hp / C.REPAIR.wallHpPerMaterial;
    u.facing = Math.atan2(wall.y - u.y, wall.x - u.x);
  } else if (core) {
    const hp = Math.min(amount, C.CORE_HP - s.core, u.materials * C.REPAIR.coreHpPerMaterial);
    s.core += hp; u.materials -= hp / C.REPAIR.coreHpPerMaterial;
    u.facing = Math.atan2(CORE.y - u.y, CORE.x - u.x);
  } else { if (u.order?.kind === 'repair') u.order = null; return; }
  if (u.materials < 0.01) u.materials = 0;
  u.repairing = true;
}

function damageProp(p: Prop, amount: number, ev: GameEvent[]) {
  if (p.hp <= 0) return;
  p.hp -= amount;
  if (p.hp <= 0) ev.push({ kind: 'propDown', at: { x: p.x, y: p.y } });
}
function damageWall(w: Wall, amount: number, ev: GameEvent[]) {
  if (w.hp <= 0) return;
  w.hp = Math.max(0, w.hp - amount);
  if (w.hp === 0) ev.push({ kind: 'wallDown', at: { x: w.x, y: w.y } });
}
function damageUnit(u: Unit, amount: number, ev: GameEvent[]) {
  if (!alive(u)) return;
  u.hp = Math.max(0, u.hp - amount * (groundAt(u) === 'trench' ? C.TRENCH_DAMAGE_TAKEN : 1));
  if (u.hp === 0) { u.path = []; u.order = null; u.moving = u.repairing = false; ev.push({ kind: 'unitDown', id: u.id }); }
}

function stepGrenades(s: State, ev: GameEvent[]) {
  for (const g of s.grenades) {
    g.t += C.DT;
    if (g.t < C.GRENADE.flight) continue;
    const power = (p: Pt) => C.GRENADE.damage * Math.max(0, 1 - (0.6 * dist(g, p)) / C.GRENADE.radius) * (dist(g, p) <= C.GRENADE.radius ? 1 : 0);
    for (const b of s.bugs) b.hp -= power(b);
    for (const u of s.units) if (power(u)) damageUnit(u, power(u) * 0.5, ev);
    for (const p of s.props) if (power(p)) damageProp(p, power(p), ev);
    for (const w of s.walls) if (power(w)) damageWall(w, power(w) * 0.5, ev);
    ev.push({ kind: 'blast', at: { x: g.x, y: g.y } });
  }
  s.grenades = s.grenades.filter((g) => g.t < C.GRENADE.flight);
}

let cached: { key: string; field: Float64Array } | null = null;

/** The swarm's way to the base, worked out again only when something is built or destroyed. */
function swarmField(cover: Map<number, Prop>, walls: Map<number, Wall>): Float64Array {
  const key = `${[...cover.keys()]}|${[...walls.keys()]}`;
  // Walls cost extra, so bugs take a gap when one is near and chew through when it is not.
  if (cached?.key !== key) cached = { key, field: distanceField((i) => (cover.has(i) ? Infinity : walls.has(i) ? 5 : 1), CORE_TILES) };
  return cached.field;
}

function stepBugs(s: State, ev: GameEvent[]) {
  if (!s.bugs.length) return;
  const cover = propTiles(s);
  const walls = new Map(s.walls.filter(alive).map((w) => [idx(w.x, w.y), w]));
  const field = swarmField(cover, walls);
  const solid = (p: Pt) => { const t = tileOf(p), i = idx(t.x, t.y); return cover.has(i) || walls.has(i) || coreTiles.has(i); };

  for (const b of s.bugs) {
    if (!alive(b)) continue;
    if (b.delay > 0) { b.delay -= C.DT; continue; }
    b.cooldown = Math.max(0, b.cooldown - C.DT);
    const prey = s.units.filter((u) => alive(u) && dist(u, b) <= C.BUG.notice && tilesOnLine(b, u).every((i) => !cover.has(i) && !walls.has(i)))
      .sort((p, q) => dist(p, b) - dist(q, b))[0];
    const bite = (at: Pt, hurt: () => void) => {
      b.facing = Math.atan2(at.y - b.y, at.x - b.x);
      if (b.cooldown > 0) return;
      b.cooldown = C.BUG.interval;
      hurt();
      ev.push({ kind: 'bite', at: { x: at.x, y: at.y } });
    };

    let goal: Pt;
    if (prey) {
      if (dist(prey, b) <= C.BUG.reach) { bite(prey, () => damageUnit(prey, C.BUG.damage, ev)); continue; }
      goal = prey;
    } else {
      const chunk = CORE_TILES.find((p) => dist(p, b) <= C.BUG.reach + 0.1);
      if (chunk) { bite(chunk, () => { s.core = Math.max(0, s.core - C.BUG.damage); }); continue; }
      const t = tileOf(b);
      goal = neighbours(t.x, t.y, (i) => !cover.has(i))
        .reduce<Pt>((best, n) => (field[idx(n.x, n.y)] < field[idx(best.x, best.y)] ? n : best), t);
      const wall = walls.get(idx(goal.x, goal.y));
      if (wall && dist(b, wall) <= C.BUG.reach + 0.3) { bite(wall, () => damageWall(wall, C.BUG.damage, ev)); continue; }
    }

    // Head for the goal while keeping clear of the rest of the swarm.
    let dx = goal.x - b.x, dy = goal.y - b.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    for (const o of s.bugs) {
      const d = o === b ? 9 : dist(o, b);
      if (d < 0.75 && o.delay <= 0) { const push = (0.75 - d) * 1.6; dx += ((b.x - o.x) / (d || 1)) * push; dy += ((b.y - o.y) / (d || 1)) * push; }
    }
    const v = C.BUG.speed * C.BUG_SPEED_ON[groundAt(b)] * C.DT, n = Math.max(1, Math.hypot(dx, dy));
    b.facing = Math.atan2(dy, dx);
    const stuck = solid(b);
    const go = (x: number, y: number) => { if (inside(Math.round(x), Math.round(y)) && (stuck || !solid({ x, y }))) { b.x = x; b.y = y; return true; } return false; };
    const mx = (dx / n) * v, my = (dy / n) * v;
    if (!go(b.x + mx, b.y + my) && !go(b.x + mx, b.y)) go(b.x, b.y + my);
  }
}
