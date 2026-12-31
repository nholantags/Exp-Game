import { describe, expect, it } from 'vitest';
import * as C from '../src/sim/config';
import { dist, findPath, idx } from '../src/sim/grid';
import { decode, encode } from '../src/sim/save';
import { newGame, orderClear, orderGrenade, orderMove, orderRepair, startFight, step, type Bug, type State } from '../src/sim/sim';

const run = (s: State, seconds: number) => { const ev = []; for (let k = 0; k < seconds / C.DT; k++) ev.push(...step(s)); return ev; };
const quiet = () => { const s = newGame(); startFight(s); s.nextWave = s.nextDrop = 1e9; return s; };
const bug = (x: number, y: number, hp: number = C.BUG.hp): Bug => ({ id: 999, x, y, hp, cooldown: 0, facing: 0, delay: 0 });

describe('moving', () => {
  it('routes around blocked tiles', () => {
    const blocked = new Set([4, 5, 6].map((y) => idx(5, y)));
    const path = findPath((i) => !blocked.has(i), { x: 3, y: 5 }, { x: 7, y: 5 });
    expect(path[path.length - 1]).toEqual({ x: 7, y: 5 });
    expect(path.length).toBeGreaterThan(1);
  });
  it('walks a trooper to the ordered spot', () => {
    const s = quiet();
    orderMove(s, [1], { x: 16, y: 6 }); run(s, 6);
    expect(dist(s.units[0], { x: 16, y: 6 })).toBeLessThan(0.1);
  });
  it('gives each trooper their own tile', () => {
    const s = quiet();
    orderMove(s, [1, 2, 3, 4], { x: 16, y: 10 }); run(s, 9);
    expect(new Set(s.units.map((u) => `${u.x},${u.y}`)).size).toBe(4);
  });
  it('uses the nearest open tile for blocked or off-map spots', () => {
    const s = quiet();
    orderMove(s, [1], { x: 5, y: 11 }); run(s, 15);
    expect(dist(s.units[0], { x: 5, y: 11 })).toBeLessThan(3);
    orderMove(s, [1], { x: -50, y: 900 }); run(s, 15);
    expect(s.units[0]).toMatchObject({ x: 0, y: 21 });
  });
  it('ignores orders to a downed trooper', () => {
    const s = quiet(); s.units[0].hp = 0;
    orderMove(s, [1], { x: 10, y: 10 }); orderGrenade(s, 1, { x: 24, y: 5 }); run(s, 2);
    expect(s.units[0]).toMatchObject({ x: 20, y: 5, path: [] });
  });
  it('places troopers behind the line before the fight', () => {
    const s = newGame(); orderMove(s, [1], { x: 35, y: 8 });
    expect(s.units[0].x).toBeLessThanOrEqual(22);
    expect(s.t).toBe(0);
  });
});

describe('fighting', () => {
  it('spends ammo to kill a bug', () => {
    const s = quiet(); s.bugs = [bug(26, 5)]; run(s, 4);
    expect(s.kills).toBe(1);
    expect(s.units[0].ammo).toBeLessThan(90);
  });
  it('fights up close without ammo', () => {
    const s = quiet(); s.units[0].ammo = 0; s.bugs = [bug(21, 5)]; run(s, 6);
    expect(s.kills).toBe(1);
  });
  it('shoots cover apart when it hides a bug', () => {
    const s = quiet(); const tree = s.props.find((p) => p.x === 25 && p.y === 8)!;
    Object.assign(s.units[0], { x: 22, y: 8 }); s.units.slice(1).forEach((u) => { u.x = 2; u.y = 2; });
    s.bugs = [bug(30, 8, 900)]; run(s, 2.5);
    expect(tree.hp).toBeLessThanOrEqual(0);
  });
  it('clears cover on order', () => {
    const s = quiet(); const k = s.props.findIndex((p) => p.x === 17 && p.y === 8);
    orderClear(s, 1, k); run(s, 6);
    expect(s.props[k].hp).toBeLessThanOrEqual(0);
    expect(s.units[0].order).toBeNull();
  });
  it('throws a grenade that hits a group', () => {
    const s = quiet(); s.units.forEach((u) => { u.ammo = 0; });
    s.bugs = [bug(26, 5), bug(26.4, 5.4)];
    orderGrenade(s, 1, { x: 24.9, y: 5.2 }); run(s, 1.2);
    expect(s.kills).toBe(2);
    expect(s.units[0].grenades).toBe(1);
  });
});

describe('base and supplies', () => {
  it('rebuilds a destroyed wall and spends materials', () => {
    const s = quiet(); s.walls[8].hp = 0;
    orderRepair(s, 4, 8); run(s, 14);
    expect(s.walls[8].hp).toBe(C.WALL_HP);
    expect(s.units[3].materials).toBeCloseTo(45, 0);
  });
  it('stops repairing when materials run out', () => {
    const s = quiet(); s.walls[8].hp = 0; s.units[3].materials = 5;
    orderRepair(s, 4, 8); run(s, 14);
    expect(s.walls[8].hp).toBeCloseTo(50, 0);
  });
  it('always lands supplies at the same two spots, behind the front trench', () => {
    const s = quiet(); s.nextDrop = 1;
    const landed = run(s, C.DROP.every * 5).flatMap((e) => (e.kind === 'crateLanded' ? [e.at] : []));
    expect(landed.length).toBe(5);
    expect(new Set(landed.map((p) => `${p.x},${p.y}`)).size).toBe(2);
    expect(landed.every((p) => p.x < 19)).toBe(true);
  });
  it('refills from a crate up to the limit', () => {
    const s = quiet(); s.nextDrop = 0.1; s.units[0].ammo = 10;
    Object.assign(s.units[0], { x: 15, y: 7 }); run(s, 0.3);
    expect(s.units[0].ammo).toBe(90);
    expect(s.crates[0].ammo).toBe(C.CRATE.ammo - 80);
  });
});

describe('ending', () => {
  it('is won when the countdown ends', () => { const s = quiet(); s.t = C.STAGE_SECONDS - 0.1; run(s, 1); expect(s.phase).toBe('won'); });
  it('is lost when the base falls', () => { const s = quiet(); s.core = 0; run(s, 0.1); expect(s.phase).toBe('lost'); });
  it('is lost when the squad is down', () => { const s = quiet(); s.units.forEach((u) => { u.hp = 0; }); run(s, 0.1); expect(s.phase).toBe('lost'); });
});

describe('saving', () => {
  it('resumes exactly where it stopped', () => {
    const a = newGame(7); startFight(a); run(a, 40);
    const b = decode(encode(a))!; run(a, 40); run(b, 40);
    expect(b).toEqual(a);
  });
  it('rejects damaged, old or finished saves', () => {
    expect(decode(null)).toBeNull(); expect(decode('{oops')).toBeNull(); expect(decode('null')).toBeNull();
    expect(decode('{"version":1,"phase":"fight"}')).toBeNull();
    expect(decode(encode({ ...newGame(), version: 0 as 1 }))).toBeNull();
    expect(decode(encode({ ...newGame(), phase: 'won' }))).toBeNull();
  });
});

/** A plain but sensible player: fetches supplies when short, patches walls, grenades groups. */
export function play(seed: number, active: boolean): State {
  const s = newGame(seed); startFight(s);
  const posts = C.SQUAD.map((q) => ({ x: q.x, y: q.y }));
  while (s.phase === 'fight') {
    run(s, 0.5);
    if (!active) continue;
    let fetching = s.units.some((u) => u.hp > 0 && u.order?.kind === 'move' && s.crates.some((c) => dist(u.path[u.path.length - 1] ?? u, c) < 1.5));
    for (const u of s.units) {
      if (u.hp <= 0 || u.path.length) continue;
      const crate = s.crates.filter((c) => (u.kind === 'engineer' ? c.materials > 0 : c.ammo > 0)).sort((a, b) => dist(a, u) - dist(b, u))[0];
      const short = u.kind === 'engineer' ? u.materials < 20 : u.ammo < 40;
      const pack = s.bugs.find((b) => dist(b, u) < 7 && dist(b, u) > 3 && s.bugs.filter((o) => dist(o, b) < 1.8).length >= 4);
      if (u.grenades && pack) orderGrenade(s, u.id, pack);
      else if (short && crate && !fetching) { orderMove(s, [u.id], crate); fetching = true; }
      else if (u.kind === 'engineer') {
        const w = s.walls.findIndex((v) => v.hp < C.WALL_HP * 0.6 && !s.bugs.some((b) => dist(b, v) < 4));
        if (w >= 0 && u.materials > 5) { if (!u.repairing) orderRepair(s, u.id, w); }
      } else if (dist(u, posts[u.id - 1]) > 1) orderMove(s, [u.id], posts[u.id - 1]);
    }
  }
  return s;
}

describe('balance', () => {
  const seeds = Array.from({ length: 16 }, (_, k) => k + 1);
  it('punishes standing still and rewards playing', () => {
    const idle = seeds.map((n) => play(n, false)), busy = seeds.map((n) => play(n, true));
    const line = (r: State[]) => r.map((s) => `${s.phase}@${s.t.toFixed(0)}s core${s.core.toFixed(0)} up${s.units.filter((u) => u.hp > 0).length} kills${s.kills}`).join(' | ');
    console.log('idle:', line(idle)); console.log('busy:', line(busy));
    expect(idle.filter((s) => s.phase === 'won').length).toBeLessThanOrEqual(1);
    expect(busy.filter((s) => s.phase === 'won').length).toBeGreaterThanOrEqual(4);
  }, 60000);
});
