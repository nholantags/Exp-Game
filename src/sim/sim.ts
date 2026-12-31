import * as C from './config';
import { H, W, dist, distanceField, findPath, idx, inside, neighbours, openTilesNear, tileOf, tilesOnLine, type Pt } from './grid';
import { CORE, CORE_TILES, MAPS, startingPosts, type MapId, type PropKind } from './map';

export type Order =
  | { kind: 'move' }
  | { kind: 'repair'; target: number | 'core' }
  | { kind: 'clear'; prop: number }
  | { kind: 'revive'; id: number }
  | { kind: 'grenade' | 'mortar' | 'sentry'; x: number; y: number };

export interface Unit extends Pt {
  id: number; kind: C.UnitKind; callsign: string; hp: number;
  ammo: number; grenades: number; materials: number;
  cooldown: number; sidearm: number; facing: number; moving: boolean; repairing: boolean; revive: number; pace: number;
  path: Pt[]; order: Order | null;
}
export interface Bug extends Pt { id: number; hp: number; cooldown: number; facing: number; delay: number; vx?: number; vy?: number }
export interface Wall extends Pt { hp: number }
export interface Prop extends Pt { kind: PropKind; hp: number }
export interface Crate extends Pt { id: number; ammo: number; grenades: number; materials: number; health: number }
export interface Grenade extends Pt { fromX: number; fromY: number; t: number; shell: boolean }
export interface Sentry extends Pt { id: number; hp: number; ammo: number; cooldown: number; facing: number }
export interface Fire extends Pt { left: number }

/** Everything decided before a stage starts. */
export interface Setup {
  map: MapId; seconds: number; base: number; growth: number; squad: C.UnitKind[]; mods: C.Mods;
  sentries: number; strikes: number; farDrops: boolean; campaign: boolean;
}
export const QUICK: Setup = {
  map: 'line', seconds: 240, base: 4, growth: 2.6, squad: ['rifleman', 'rifleman', 'sniper', 'engineer', 'bombardier'],
  mods: { accuracy: 1, ammo: 1, dropWait: 1, dropSize: 1 }, sentries: 0, strikes: 0, farDrops: false, campaign: false,
};

/** Plain data only, so a whole stage can be saved as text. */
export interface State {
  version: 3; rules: Setup; time: C.TimeOfDay; weather: C.Weather; phase: 'deploy' | 'fight' | 'won' | 'lost'; t: number; rng: number; nextId: number;
  units: Unit[]; bugs: Bug[]; walls: Wall[]; props: Prop[]; crates: Crate[]; grenades: Grenade[]; fires: Fire[]; sentries: Sentry[]; sentriesLeft: number; strikesLeft: number;
  core: number; wave: number; nextWave: number; drops: number; nextDrop: number; kills: number;
}

/** Things that happened during a step, for drawing and sound. */
export type GameEvent =
  | { kind: 'shot'; by: number; from: Pt; to: Pt; hit: boolean; heavy: boolean }
  | { kind: 'mortar'; by: number; from: Pt }
  | { kind: 'throw'; by: number }
  | { kind: 'blast'; at: Pt; shell: boolean }
  | { kind: 'bugDied'; at: Pt; facing: number }
  | { kind: 'bite'; at: Pt }
  | { kind: 'unitDown' | 'unitUp'; id: number }
  | { kind: 'sentry'; at: Pt }
  | { kind: 'strike'; at: Pt }
  | { kind: 'wallDown' | 'propDown'; at: Pt }
  | { kind: 'crateLanded' | 'supplied'; at: Pt }
  | { kind: 'wave'; size: number };

export function newStage(rules: Setup, seed = 1, time: C.TimeOfDay = 'day', weather: C.Weather = 'clear'): State {
  const map = MAPS[rules.map], posts = startingPosts(map, rules.squad), used: Partial<Record<C.UnitKind, number>> = {};
  return {
    version: 3, rules, time, weather, phase: 'deploy', t: 0, rng: seed >>> 0, nextId: 100,
    units: rules.squad.map((kind, i) => {
      const d = C.UNIT[kind], n = used[kind] ?? 0;
      used[kind] = n + 1;
      return { id: i + 1, kind, callsign: C.CALLSIGNS[kind][n % 3], ...posts[i], hp: d.hp, ammo: Math.round(d.ammo * rules.mods.ammo), grenades: d.grenades, materials: d.materials, cooldown: 0, sidearm: 0, facing: 0, moving: false, repairing: false, revive: 0, pace: 0, path: [], order: null };
    }),
    bugs: [], crates: [], grenades: [], fires: [], sentries: [], sentriesLeft: rules.sentries, strikesLeft: rules.strikes,
    walls: map.walls.map((w) => ({ ...w, hp: C.WALL_HP })),
    props: map.props.map((p) => ({ ...p, hp: C.PROP_HP[p.kind] })),
    core: C.CORE_HP, wave: 0, nextWave: C.WAVE.first, drops: 0, nextDrop: C.DROP.first, kills: 0,
  };
}
/** A one-off battle with the standard squad. */
export const newGame = (seed = 1, time: C.TimeOfDay = 'day', weather: C.Weather = 'clear') => newStage(QUICK, seed, time, weather);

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
  for (const g of s.sentries) if (alive(g)) solid.add(idx(g.x, g.y));
  return solid;
}
const propTiles = (s: State) => new Map(s.props.filter((p) => p.hp > 0).map((p) => [idx(p.x, p.y), p]));
export const alive = (u: { hp: number }) => u.hp > 0;
export const groundAt = (s: State, p: Pt) => { const t = tileOf(p); return MAPS[s.rules.map].ground[idx(t.x, t.y)]; };
/** Where the next crate lands. Harder stages put every other one out in the open. */
export function dropZone(s: State): Pt {
  const { drops: [a, b], farDrops: [c, d] } = MAPS[s.rules.map];
  const zones = s.rules.farDrops ? [a, c, b, d] : [a, b];
  return zones[s.drops % zones.length];
}
export const ammoCap = (s: State, u: Unit) => Math.round(C.UNIT[u.kind].ammo * s.rules.mods.ammo);
/** How far a trooper sees, and the lit spots around fires and the base. */
export function sightOf(s: State, u: Unit): number {
  return C.UNIT[u.kind].sight * C.TIME[s.time].sight * C.WEATHER[s.weather].sight + (groundAt(s, u) === 'hill' ? C.HILL.sight : 0);
}
export function isSeen(s: State, p: Pt): boolean {
  return dist(p, CORE) < 4.5 || s.units.some((u) => alive(u) && dist(u, p) <= sightOf(s, u)) || s.fires.some((f) => dist(f, p) <= C.FIRE.light);
}
export const rangeOf = (s: State, u: Unit) => C.UNIT[u.kind].range * (groundAt(s, u) === 'hill' ? C.HILL.range : 1);
export const dropEvery = (s: State) => C.DROP.every * s.rules.mods.dropWait * C.WEATHER[s.weather].drops;
export const timeLeft = (s: State) => Math.max(0, s.rules.seconds - s.t);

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
  const limit = s.phase === 'deploy' ? MAPS[s.rules.map].deployLimit : W;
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
  approach(s, u, [s.props[prop]], C.UNIT[u.kind].range - 1.5, { kind: 'clear', prop });
}

export function orderGrenade(s: State, id: number, at: Pt) {
  const u = find(s, id);
  if (!u || u.grenades < 1 || s.phase !== 'fight') return;
  approach(s, u, [at], C.GRENADE.range - 0.5, { kind: 'grenade', x: at.x, y: at.y });
}

/** Sends a medic to a downed trooper. */
export function orderRevive(s: State, id: number, target: number) {
  const u = find(s, id), v = s.units.find((o) => o.id === target);
  if (!u || u.kind !== 'medic' || !v || alive(v) || s.phase !== 'fight') return;
  approach(s, u, [v], C.MEDIC.reach - 0.4, { kind: 'revive', id: target });
}

/** Sends an engineer to set up a sentry gun. False if the spot is blocked. */
export function orderSentry(s: State, id: number, at: Pt): boolean {
  const u = find(s, id), t = tileOf(at);
  if (!u || u.kind !== 'engineer' || s.sentriesLeft < 1 || s.phase !== 'fight' || solidTiles(s).has(idx(t.x, t.y))) return false;
  // Stand beside the spot, not on it.
  const solid = solidTiles(s), spots = openTilesNear((i) => !solid.has(i) && i !== idx(t.x, t.y), t, 8).filter((p) => dist(p, t) <= C.SENTRY.reach);
  if (!spots.length) return false;
  const here = tileOf(u);
  if (dist(u, t) <= C.SENTRY.reach && dist(here, t) >= 1) { u.path = []; u.order = { kind: 'sentry', ...t }; }
  else approach(s, u, spots, 0.3, { kind: 'sentry', ...t });
  return true;
}

/** Calls supporting fire: a row of shells across the swarm's path, after a short wait. */
export function callStrike(s: State, at: Pt): GameEvent[] {
  if (s.strikesLeft < 1 || s.phase !== 'fight') return [];
  s.strikesLeft--;
  for (let k = 0; k < C.STRIKE.shells; k++) {
    const y = at.y + (k - (C.STRIKE.shells - 1) / 2) * C.STRIKE.spacing;
    s.grenades.push({ x: at.x + (k % 2 ? 0.5 : -0.5), y, fromX: at.x - 12, fromY: y, t: -C.STRIKE.delay - k * C.STRIKE.stagger, shell: true });
  }
  return [{ kind: 'strike', at }];
}

/** Has a bombardier put one shell on a spot. */
export function orderMortar(s: State, id: number, at: Pt) {
  const u = find(s, id);
  if (!u || u.kind !== 'bombardier' || u.ammo < 1 || s.phase !== 'fight' || dist(u, at) < C.MORTAR.min) return;
  approach(s, u, [at], C.UNIT.bombardier.range - 0.5, { kind: 'mortar', x: at.x, y: at.y });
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
  stepSentries(s, ev);
  stepGrenades(s, ev);
  stepFires(s, ev);
  stepBugs(s, ev);
  s.bugs = s.bugs.filter((b) => {
    if (alive(b)) return true;
    s.kills++;
    ev.push({ kind: 'bugDied', at: { x: b.x, y: b.y }, facing: b.facing });
    return false;
  });
  if (s.core <= 0 || !s.units.some(alive)) s.phase = 'lost';
  else if (s.t >= s.rules.seconds) s.phase = 'won';
  return ev;
}

function spawn(s: State, ev: GameEvent[]) {
  if (s.t < s.nextWave) return;
  const size = Math.round((s.rules.base + s.rules.growth * s.wave) * C.TIME[s.time].swarm * C.WEATHER[s.weather].swarm);
  const lane = 2 + random(s) * (H - 5);
  for (let k = 0; k < size; k++) {
    const y = Math.min(H - 2, Math.max(1, lane + (random(s) - 0.5) * 2 * C.WAVE.spread));
    s.bugs.push({ id: s.nextId++, x: W - 1, y, hp: C.BUG.hp, cooldown: 0, facing: Math.PI, delay: random(s) * 4 });
  }
  s.wave++;
  s.nextWave += C.WAVE.every;
  ev.push({ kind: 'wave', size });
}

const bigger = (c: typeof C.CRATE, by: number) => ({ ammo: Math.round(c.ammo * by), grenades: Math.round(c.grenades * by), materials: Math.round(c.materials * by), health: Math.round(c.health * by) });

function supply(s: State, ev: GameEvent[]) {
  if (s.t >= s.nextDrop) {
    const at = dropZone(s);
    s.crates.push({ id: s.nextId++, ...at, ...bigger(C.CRATE, s.rules.mods.dropSize) });
    s.drops++;
    s.nextDrop += dropEvery(s);
    ev.push({ kind: 'crateLanded', at });
  }
  for (const c of s.crates) for (const u of s.units) {
    if (!alive(u) || dist(u, c) > C.DROP.reach) continue;
    const max = C.UNIT[u.kind];
    const take = (have: number, cap: number, left: number) => Math.max(0, Math.min(cap - have, left));
    const ammo = take(u.ammo, ammoCap(s, u), Math.floor(c.ammo / max.ammoCost)), grenades = take(u.grenades, max.grenades, c.grenades);
    const materials = take(u.materials, max.materials, c.materials), health = take(u.hp, max.hp, c.health);
    if (ammo + grenades + materials + health < 1) continue;
    u.ammo += ammo; c.ammo -= ammo * max.ammoCost;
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
  u.sidearm = Math.max(0, u.sidearm - C.DT);
  walk(s, u, def.speed * C.WEATHER[s.weather].speed);
  if (!u.moving) followOrder(s, u, ev);
  if (u.kind === 'engineer') repair(s, u);
  if (u.kind === 'medic') heal(s, u, ev);
  if ((u.kind === 'sniper' || u.kind === 'bombardier' || u.kind === 'medic') && fireHandgun(s, u, ev)) return;
  if (u.kind === 'medic') return;
  if (u.cooldown > 0) return;
  if (u.kind === 'bombardier') { fireAtGroups(s, u, ev); return; }

  const range = rangeOf(s, u);
  const cover = propTiles(s);
  const inWay = (to: Pt) => tilesOnLine(u, to).map((i) => cover.get(i)).find((p) => p);
  const near = s.bugs.filter((b) => alive(b) && b.delay <= 0 && dist(u, b) <= range && isSeen(s, b)).sort((a, b) => dist(u, a) - dist(u, b));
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
  const chance = def.accuracy * s.rules.mods.accuracy * (u.moving ? C.MOVING_ACCURACY : 1) * (1 - (0.35 * dist(u, aim)) / range);
  const hit = !!blocker || random(s) < chance;
  if (blocker) damageProp(blocker, def.damage, ev);
  else if (hit && target && u.kind === 'sniper') pierce(s, u, target, range, def.damage, cover);
  else if (hit && target) target.hp -= def.damage;
  const end: Pt = blocker ?? aim, miss = hit ? 0 : 0.9;
  ev.push({ kind: 'shot', by: u.id, from: { x: u.x, y: u.y }, to: { x: end.x + (hit ? 0 : miss), y: end.y + (hit ? 0 : u.id % 2 ? miss : -miss) }, hit, heavy: u.kind === 'sniper' });
}

/** Snipers and bombardiers defend themselves up close. True while the handgun is out. */
function fireHandgun(s: State, u: Unit, ev: GameEvent[]): boolean {
  const target = s.bugs.filter((b) => alive(b) && b.delay <= 0 && dist(u, b) <= C.HANDGUN.range).sort((a, b) => dist(u, a) - dist(u, b))[0];
  if (!target) return false;
  u.facing = Math.atan2(target.y - u.y, target.x - u.x);
  if (u.sidearm > 0) return true;
  u.sidearm = C.HANDGUN.interval;
  const hit = random(s) < C.HANDGUN.accuracy;
  if (hit) target.hp -= C.HANDGUN.damage;
  ev.push({ kind: 'shot', by: u.id, from: { x: u.x, y: u.y }, to: { x: target.x + (hit ? 0 : 0.7), y: target.y }, hit, heavy: false });
  return true;
}

/** The round carries on through the target and hits everything behind it, until cover stops it. */
function pierce(s: State, u: Unit, target: Bug, range: number, damage: number, cover: Map<number, Prop>) {
  const l = dist(u, target) || 1, dx = (target.x - u.x) / l, dy = (target.y - u.y) / l;
  const far = { x: u.x + dx * range, y: u.y + dy * range };
  const stop = tilesOnLine(u, far).find((i) => cover.has(i));
  const reach = stop === undefined ? range : dist(u, { x: stop % W, y: (stop / W) | 0 });
  for (const b of s.bugs) {
    const along = (b.x - u.x) * dx + (b.y - u.y) * dy, off = Math.abs((b.x - u.x) * dy - (b.y - u.y) * dx);
    if (b.delay <= 0 && along > 0 && along <= reach && off <= C.PIERCE_WIDTH) b.hp -= damage;
  }
}

/** Drops a shell ahead of the biggest visible group, never near our own people. */
function fireAtGroups(s: State, u: Unit, ev: GameEvent[]) {
  if (u.moving || u.ammo < 1) return;
  const solid = solidTiles(s);
  let best: Pt | null = null, most = C.MORTAR.group - 1;
  const ahead = s.bugs.filter((b) => alive(b) && b.delay <= 0 && isSeen(s, b)).map((b) => {
    const lead = b.cooldown > 0 ? 0 : Math.max(Math.hypot(b.vx ?? 0, b.vy ?? 0), C.BUG.speed * C.WEATHER[s.weather].speed * C.BUG_SPEED_ON[groundAt(s, b)] * 0.9) * C.MORTAR.flight * 0.9;
    const at = (d: number) => ({ x: b.x + Math.cos(b.facing) * d, y: b.y + Math.sin(b.facing) * d });
    // A wall or cover on the way will hold them up.
    const block = tilesOnLine(b, at(lead)).find((i) => solid.has(i));
    return at(block === undefined ? lead : Math.max(0, dist(b, { x: block % W, y: (block / W) | 0 }) - 1.2));
  });
  for (const p of ahead) {
    const d = dist(u, p);
    if (d < C.MORTAR.min || d > rangeOf(s, u) || s.units.some((o) => alive(o) && dist(o, p) < C.MORTAR.radius + 0.4)) continue;
    const n = ahead.filter((o) => dist(o, p) <= C.MORTAR.radius * 0.7).length;
    if (n > most) { most = n; best = p; }
  }
  if (best) fireShell(s, u, best, ev);
}
function fireShell(s: State, u: Unit, at: Pt, ev: GameEvent[]) {
  u.ammo--;
  u.cooldown = C.UNIT.bombardier.interval;
  u.facing = Math.atan2(at.y - u.y, at.x - u.x);
  s.grenades.push({ x: at.x, y: at.y, fromX: u.x, fromY: u.y, t: 0, shell: true });
  ev.push({ kind: 'mortar', by: u.id, from: { x: u.x, y: u.y } });
}

/** Troopers get up to speed, round their corners, step around each other and slow down to stop. */
function walk(s: State, u: Unit, speed: number) {
  u.moving = u.path.length > 0;
  if (!u.moving) { u.pace = 0; return; }
  const solid = solidTiles(s), blocked = (p: Pt) => { const t = tileOf(p); return solid.has(idx(t.x, t.y)); };
  const stuck = blocked(u), last = u.path.length === 1, next = u.path[0], d = dist(u, next);
  if (blocked(next)) { u.path = []; u.pace = 0; return; }
  const slowing = last ? Math.min(1, 0.35 + d / 0.7) : 1;
  u.pace = Math.min(slowing, (u.pace ?? 0) + C.DT / C.SPEED_UP);
  const left = speed * u.pace * C.SPEED_ON[groundAt(s, u)] * C.DT;
  if (d <= left) { u.x = next.x; u.y = next.y; u.path.shift(); return; }
  if (!last && d < C.CORNER) { u.path.shift(); return walk(s, u, speed); }
  let dx = (next.x - u.x) / d, dy = (next.y - u.y) / d;
  if (d > 0.8) for (const o of s.units) {
    const near = dist(o, u);
    if (o === u || !alive(o) || near > 0.8 || near < 0.01) continue;
    const ahead = ((o.x - u.x) * dx + (o.y - u.y) * dy) / near;
    if (ahead < 0) continue;
    // Pass on the side that is already open, or on the right when head on.
    const side = Math.sign((o.x - u.x) * dy - (o.y - u.y) * dx) || 1, push = (0.8 - near) * 1.1 * side;
    [dx, dy] = [dx - dy * push, dy + dx * push];
  }
  const n = Math.hypot(dx, dy) || 1, to = { x: u.x + (dx / n) * left, y: u.y + (dy / n) * left };
  if (blocked(to) && !stuck) { to.x = u.x + ((next.x - u.x) / d) * left; to.y = u.y + ((next.y - u.y) / d) * left; }
  u.facing = Math.atan2(to.y - u.y, to.x - u.x);
  u.x = to.x; u.y = to.y;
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
    s.grenades.push({ x: o.x, y: o.y, fromX: u.x, fromY: u.y, t: 0, shell: false });
    ev.push({ kind: 'throw', by: u.id });
  } else if (o.kind === 'sentry') {
    u.order = null;
    const t = tileOf(o), taken = solidTiles(s).has(idx(t.x, t.y)) || [...s.units, ...s.bugs].some((v) => alive(v) && dist(v, t) < 0.7);
    if (s.sentriesLeft < 1 || taken || dist(u, t) > C.SENTRY.reach + 0.6) return;
    s.sentriesLeft--;
    s.sentries.push({ id: s.nextId++, ...t, hp: C.SENTRY.hp, ammo: C.SENTRY.ammo, cooldown: 0.8, facing: 0 });
    ev.push({ kind: 'sentry', at: t });
  } else if (o.kind === 'revive' && s.units.find((v) => v.id === o.id)!.hp > 0) u.order = null;
  else if (o.kind === 'mortar' && u.cooldown <= 0) {
    u.order = null;
    if (u.ammo >= 1 && dist(u, o) <= rangeOf(s, u) && dist(u, o) >= C.MORTAR.min) fireShell(s, u, o, ev);
  }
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

/** A medic standing still revives the fallen first, then treats whoever is worst off nearby. */
function heal(s: State, u: Unit, ev: GameEvent[]) {
  u.repairing = false;
  if (u.moving || u.materials <= 0) return;
  const near = s.units.filter((v) => dist(u, v) <= C.MEDIC.reach);
  const fallen = near.find((v) => !alive(v));
  if (fallen && u.materials >= C.MEDIC.reviveKits) {
    fallen.revive += C.DT; u.repairing = true;
    if (fallen.revive >= C.MEDIC.reviveSeconds) {
      fallen.revive = 0; fallen.hp = C.MEDIC.reviveHp; u.materials -= C.MEDIC.reviveKits; u.order = null;
      ev.push({ kind: 'unitUp', id: fallen.id });
    }
    return;
  }
  const share = (v: Unit) => v.hp / C.UNIT[v.kind].hp;
  const hurt = near.filter((v) => alive(v) && share(v) < 0.98).sort((a, b) => share(a) - share(b))[0];
  if (!hurt) return;
  const hp = Math.min(C.MEDIC.perSecond * C.DT, C.UNIT[hurt.kind].hp - hurt.hp, u.materials * C.MEDIC.hpPerKit);
  hurt.hp += hp; u.materials = Math.max(0, u.materials - hp / C.MEDIC.hpPerKit); u.repairing = true;
}

function stepSentries(s: State, ev: GameEvent[]) {
  for (const g of s.sentries) {
    g.cooldown = Math.max(0, g.cooldown - C.DT);
    if (!alive(g) || g.ammo < 1 || g.cooldown > 0) continue;
    const cover = propTiles(s);
    const target = s.bugs.filter((b) => alive(b) && b.delay <= 0 && dist(g, b) <= C.SENTRY.range && isSeen(s, b) && !tilesOnLine(g, b).some((i) => cover.has(i))).sort((a, b) => dist(g, a) - dist(g, b))[0];
    if (!target) continue;
    g.ammo--; g.cooldown = C.SENTRY.interval; g.facing = Math.atan2(target.y - g.y, target.x - g.x);
    const hit = random(s) < C.SENTRY.accuracy;
    if (hit) target.hp -= C.SENTRY.damage;
    ev.push({ kind: 'shot', by: g.id, from: { x: g.x, y: g.y }, to: { x: target.x, y: target.y + (hit ? 0 : 0.8) }, hit, heavy: false });
  }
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
function damageUnit(s: State, u: Unit, amount: number, ev: GameEvent[]) {
  if (!alive(u)) return;
  u.hp = Math.max(0, u.hp - amount * (groundAt(s, u) === 'trench' ? C.TRENCH_DAMAGE_TAKEN : 1));
  if (u.hp === 0) { u.path = []; u.order = null; u.moving = u.repairing = false; ev.push({ kind: 'unitDown', id: u.id }); }
}

function stepGrenades(s: State, ev: GameEvent[]) {
  for (const g of s.grenades) {
    g.t += C.DT;
    if (g.t < flightOf(g)) continue;
    const damage = g.shell ? C.UNIT.bombardier.damage : C.GRENADE.damage, radius = g.shell ? C.MORTAR.radius : C.GRENADE.radius;
    const power = (p: Pt) => (dist(g, p) <= radius ? damage * (1 - (0.6 * dist(g, p)) / radius) : 0);
    if (g.shell) {
      s.fires.push({ x: g.x, y: g.y, left: C.FIRE.crater });
      for (const p of s.props) if (p.hp > 0 && power(p) && random(s) < C.FIRE.catchChance) ignite(s, p);
    }
    for (const b of s.bugs) b.hp -= power(b);
    for (const u of s.units) if (power(u)) damageUnit(s, u, power(u) * 0.5, ev);
    for (const p of s.props) if (power(p)) damageProp(p, power(p), ev);
    for (const w of s.walls) if (power(w)) damageWall(w, power(w) * 0.25, ev);
    ev.push({ kind: 'blast', at: { x: g.x, y: g.y }, shell: g.shell });
  }
  s.grenades = s.grenades.filter((g) => g.t < flightOf(g));
}
export const flightOf = (g: Grenade) => (g.shell ? C.MORTAR.flight : C.GRENADE.flight);

function ignite(s: State, p: Pt) {
  if (!s.fires.some((f) => dist(f, p) < 0.1)) s.fires.push({ x: p.x, y: p.y, left: C.FIRE.prop });
}

/** Fire eats cover, hurts whoever stands in it, and jumps to things nearby. */
function stepFires(s: State, ev: GameEvent[]) {
  if (!s.fires.length) return;
  const hurt = C.FIRE.damage * C.DT, spread = C.FIRE.spreadPerSecond * C.WEATHER[s.weather].spread * C.DT;
  for (const f of [...s.fires]) {
    f.left -= C.DT;
    for (const b of s.bugs) if (b.delay <= 0 && dist(b, f) <= C.FIRE.radius) b.hp -= hurt;
    for (const u of s.units) if (dist(u, f) <= C.FIRE.radius) damageUnit(s, u, hurt, ev);
    for (const p of s.props) {
      if (p.hp <= 0) continue;
      const d = dist(p, f);
      if (d < 0.6) damageProp(p, C.FIRE.propDamage * C.DT, ev);
      else if (d <= C.FIRE.spreadRadius && random(s) < spread) ignite(s, p);
    }
  }
  s.fires = s.fires.filter((f) => f.left > 0);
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
  const walls = new Map<number, Wall>([...s.walls, ...s.sentries].filter(alive).map((w) => [idx(w.x, w.y), w]));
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
      b.vx = b.vy = 0;
      hurt();
      ev.push({ kind: 'bite', at: { x: at.x, y: at.y } });
    };

    let goal: Pt;
    if (prey) {
      if (dist(prey, b) <= C.BUG.reach) { bite(prey, () => damageUnit(s, prey, C.BUG.damage, ev)); continue; }
      // Come in from different sides, so a pack closes around its prey.
      const spread = ((b.id * 2.4) % 6.283), wide = Math.min(1.1, Math.max(0, dist(prey, b) - 1.4) * 0.6);
      goal = { x: prey.x + Math.cos(spread) * wide, y: prey.y + Math.sin(spread) * wide };
    } else {
      const chunk = CORE_TILES.find((p) => dist(p, b) <= C.BUG.reach + 0.1);
      if (chunk) { bite(chunk, () => { s.core = Math.max(0, s.core - C.BUG.damage); }); continue; }
      const down = (p: Pt) => neighbours(p.x, p.y, (i) => !cover.has(i)).reduce<Pt>((best, n) => (field[idx(n.x, n.y)] < field[idx(best.x, best.y)] ? n : best), p);
      goal = down(tileOf(b));
      const wall = walls.get(idx(goal.x, goal.y));
      if (wall && dist(b, wall) <= C.BUG.reach + 0.3) { bite(wall, () => damageWall(wall, C.BUG.damage, ev)); continue; }
      // Look a few tiles ahead, so the swarm flows instead of stepping from tile to tile.
      for (let k = 0, far = goal; k < 3 && !wall; k++) {
        far = down(far);
        if (!tilesOnLine(b, far).every((i) => !cover.has(i) && !walls.has(i) && !coreTiles.has(i))) break;
        goal = far;
      }
    }

    // Head for the goal while keeping clear of the rest of the swarm.
    let dx = goal.x - b.x, dy = goal.y - b.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    for (const o of s.bugs) {
      const d = o === b ? 9 : dist(o, b);
      if (d < 0.75 && o.delay <= 0) { const push = (0.75 - d) * 1.6; dx += ((b.x - o.x) / (d || 1)) * push; dy += ((b.y - o.y) / (d || 1)) * push; }
    }
    // Each bug has its own pace and weave, and cannot turn on the spot.
    const own = 0.9 + ((b.id * 7) % 11) * 0.02, weave = Math.sin(s.t * 2.2 + b.id * 1.7) * 0.22;
    const v = C.BUG.speed * own * C.WEATHER[s.weather].speed * C.BUG_SPEED_ON[groundAt(s, b)], n = Math.max(1, Math.hypot(dx, dy));
    const turn = Math.min(1, C.DT * C.BUG.agility);
    b.vx = (b.vx ?? 0) + (((dx - dy * weave) / n) * v - (b.vx ?? 0)) * turn;
    b.vy = (b.vy ?? 0) + (((dy + dx * weave) / n) * v - (b.vy ?? 0)) * turn;
    if (Math.hypot(b.vx, b.vy) > 0.2) b.facing = Math.atan2(b.vy, b.vx);
    const stuck = solid(b), mx = b.vx * C.DT, my = b.vy * C.DT;
    const go = (x: number, y: number) => { if (inside(Math.round(x), Math.round(y)) && (stuck || !solid({ x, y }))) { b.x = x; b.y = y; return true; } return false; };
    if (go(b.x + mx, b.y + my)) continue;
    if (go(b.x + mx, b.y)) b.vy = 0; else if (go(b.x, b.y + my)) b.vx = 0; else { b.vx = 0; b.vy = 0; }
  }
}
