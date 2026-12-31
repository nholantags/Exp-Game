import { describe, expect, it } from 'vitest';
import * as C from '../src/sim/config';
import { dist, findPath, idx } from '../src/sim/grid';
import { play } from './bot';
import { decode, encode } from '../src/sim/save';
import { newGame, orderClear, isSeen, orderGrenade, orderMortar, orderMove, orderRepair, startFight, step, type Bug, type State } from '../src/sim/sim';

const run = (s: State, seconds: number) => { const ev = []; for (let k = 0; k < seconds / C.DT; k++) ev.push(...step(s)); return ev; };
const quiet = (time: C.TimeOfDay = 'day', weather: C.Weather = 'clear') => { const s = newGame(1, time, weather); startFight(s); s.nextWave = s.nextDrop = 1e9; return s; };
const bug = (x: number, y: number, hp: number = C.BUG.hp): Bug => ({ id: 999, x, y, hp, cooldown: 0, facing: Math.PI, delay: 0 });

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
    orderMove(s, [1, 2, 3, 4, 5], { x: 16, y: 10 }); run(s, 9);
    expect(new Set(s.units.map((u) => `${u.x},${u.y}`)).size).toBe(5);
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

describe('moving naturally', () => {
  it('speeds up from a standstill and slows down to stop', () => {
    const s = quiet(); s.units[0].x = 14; s.units[0].y = 1; orderMove(s, [1], { x: 8, y: 1 });
    const gaps: number[] = []; let x = s.units[0].x;
    while (s.units[0].path.length) { step(s); gaps.push(Math.abs(s.units[0].x - x)); x = s.units[0].x; }
    expect(gaps[0]).toBeLessThan(gaps[20] * 0.3); expect(gaps[gaps.length - 3]).toBeLessThan(gaps[20] * 0.9);
  });
  it('lets two troopers pass each other in the open without overlapping', () => {
    const s = quiet(); s.units.slice(2).forEach((u) => { u.x = 1; u.y = 20; });
    Object.assign(s.units[0], { x: 1, y: 2 }); Object.assign(s.units[1], { x: 7, y: 2 });
    orderMove(s, [1], { x: 7, y: 2 }); orderMove(s, [2], { x: 1, y: 2 });
    let closest = 9; for (let k = 0; k < 150; k++) { step(s); closest = Math.min(closest, dist(s.units[0], s.units[1])); }
    expect(closest).toBeGreaterThan(0.3); expect(s.units[0].path).toEqual([]); expect(s.units[1].path).toEqual([]);
  });
  it('closes in on a trooper from several sides', () => {
    const s = quiet(); s.units.forEach((u) => { u.ammo = 0; u.hp = 1e6; }); s.units.slice(1).forEach((u) => { u.x = 1; u.y = 20; }); Object.assign(s.units[0], { x: 30, y: 10.5 }); s.props = s.props.map((p) => ({ ...p, hp: 0 }));
    s.bugs = Array.from({ length: 6 }, (_, k) => ({ ...bug(34, 9.5 + k * 0.4, 1e6), id: 700 + k })); run(s, 5);
    const angles = s.bugs.map((b) => Math.atan2(b.y - 10.5, b.x - 30)).sort((a, b) => a - b);
    expect(angles[5] - angles[0]).toBeGreaterThan(1.3);
  });
});

describe('fighting', () => {
  it('spends ammo to kill a bug', () => {
    const s = quiet(); s.units[2].hp = 0; s.bugs = [bug(26, 5)]; run(s, 4);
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

describe('sniper and bombardier', () => {
  const only = (s: State, id: number, x: number, y: number) => { s.units.forEach((u) => { if (u.id !== id) u.hp = 0; }); return Object.assign(s.units[id - 1], { x, y }); };
  it('puts one sniper round through a whole line of bugs', () => {
    const s = quiet(); const u = only(s, 3, 10, 1); s.bugs = [bug(16, 1), bug(17, 1), bug(18, 1)]; run(s, 0.1);
    expect(s.kills).toBe(3); expect(u.ammo).toBe(C.UNIT.sniper.ammo - 1);
  });
  it('switches to the handgun up close and saves rifle rounds', () => {
    const s = quiet(); const u = only(s, 3, 10, 2); s.bugs = [bug(13, 2)]; run(s, 9);
    expect(s.kills).toBe(1); expect(u.ammo).toBe(C.UNIT.sniper.ammo);
  });
  it('sees further from high ground', () => {
    const s = quiet(); only(s, 3, 17, 13); expect(isSeen(s, { x: 35, y: 13 })).toBe(true);
    only(s, 3, 17, 17); expect(isSeen(s, { x: 35, y: 17 })).toBe(false);
  });
  it('shells a group from far away but spares a lone bug', () => {
    const s = quiet(); const u = only(s, 5, 14, 11); s.units[2].hp = 80; Object.assign(s.units[2], { x: 14, y: 12, ammo: 0 });
    s.bugs = [bug(24, 11, 60)]; run(s, 0.2); expect(u.ammo).toBe(C.UNIT.bombardier.ammo);
    s.bugs = [bug(26, 10, 35), bug(26.5, 10.5, 35), bug(26, 11, 35), bug(26.6, 11, 35)]; run(s, 2);
    expect(u.ammo).toBe(C.UNIT.bombardier.ammo - 1); expect(s.kills).toBeGreaterThanOrEqual(2);
  });
  it('lands an ordered shell, but refuses one that is too close', () => {
    const s = quiet(); const u = only(s, 5, 14, 11);
    orderMortar(s, 5, { x: 16, y: 11 }); run(s, 0.2); expect(u.ammo).toBe(C.UNIT.bombardier.ammo);
    orderMortar(s, 5, { x: 25, y: 11 }); run(s, 0.2); expect(u.ammo).toBe(C.UNIT.bombardier.ammo - 1);
  });
});

describe('fire, night and weather', () => {
  it('sets trees alight with a shell and burns them down', () => {
    const s = quiet(); const tree = s.props.find((p) => p.x === 25 && p.y === 13)!;
    orderMortar(s, 5, { x: 25.8, y: 13.8 }); run(s, 1.6); expect(s.fires.length).toBeGreaterThan(0);
    s.fires.push({ x: 25, y: 13, left: C.FIRE.prop }); run(s, 14); expect(tree.hp).toBeLessThanOrEqual(0);
    run(s, 60); expect(s.fires).toEqual([]);
  });
  it('hurts anyone standing in it', () => {
    const s = quiet(); s.fires = [{ x: 20, y: 5, left: 3 }]; run(s, 2); expect(s.units[0].hp).toBeLessThan(100);
  });
  it('hides bugs at night until something lights them', () => {
    const spot = { x: 29, y: 5 };
    expect(isSeen(quiet('day'), spot)).toBe(true);
    const s = quiet('night'); s.units[2].hp = 0; expect(isSeen(s, spot)).toBe(false);
    s.fires = [{ x: 28, y: 6, left: 5 }]; expect(isSeen(s, spot)).toBe(true);
  });
  it('slows troopers and delays drops in a blizzard', () => {
    const walk = (w: C.Weather) => { const s = quiet('day', w); orderMove(s, [1], { x: 5, y: 2 }); run(s, 2); return s.units[0].x; };
    expect(walk('blizzard')).toBeGreaterThan(walk('clear'));
    const s = quiet('day', 'blizzard'); s.nextDrop = 0.1; run(s, 0.2); expect(s.nextDrop).toBeCloseTo(0.1 + C.DROP.every * 1.2);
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
  it('is won when the countdown ends', () => { const s = quiet(); s.t = s.rules.seconds - 0.1; run(s, 1); expect(s.phase).toBe('won'); });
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
    expect(decode(encode({ ...newGame(), version: 2 as 3 }))).toBeNull();
    expect(decode(encode({ ...newGame(), phase: 'won' }))).toBeNull();
  });
});

describe('balance', () => {
  const seeds = Array.from({ length: 16 }, (_, k) => k + 1);
  it('punishes standing still and rewards playing', () => {
    const idle = seeds.map((n) => play(n, false)), busy = seeds.map((n) => play(n, true));
    const line = (r: State[]) => r.map((s) => `${s.phase}@${s.t.toFixed(0)}s core${s.core.toFixed(0)} up${s.units.filter((u) => u.hp > 0).length} kills${s.kills}`).join(' | ');
    console.log('idle:', line(idle)); console.log('busy:', line(busy));
    expect(idle.filter((s) => s.phase === 'won').length).toBeLessThanOrEqual(1);
    expect(busy.filter((s) => s.phase === 'won').length).toBeGreaterThanOrEqual(4);
  }, 60000);
  it.each([['dusk', 'snow'], ['dawn', 'fog'], ['night', 'clear'], ['night', 'blizzard']] as const)('can be won at %s in %s', (time, weather) => {
    const won = seeds.filter((n) => play(n, true, time, weather).phase === 'won').length;
    console.log(time, weather, `${won}/${seeds.length}`);
    expect(won).toBeGreaterThanOrEqual(1);
  }, 60000);
});
