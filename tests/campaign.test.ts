import { describe, expect, it } from 'vitest';
import { STAGES, addTrooper, dropTrooper, finishStage, newCampaign, nextCost, payFor, readCampaign, recruit, slots, startStage, upgrade, type Campaign, type UpgradeId } from '../src/sim/campaign';
import * as C from '../src/sim/config';
import { W, H, distanceField, idx } from '../src/sim/grid';
import { CORE_TILES, MAPS, startingPosts } from '../src/sim/map';
import { decode, encode } from '../src/sim/save';
import { QUICK, callStrike, dropZone, newStage, orderRevive, orderSentry, startFight, step, type Setup, type State } from '../src/sim/sim';
import { playOut } from './bot';

const run = (s: State, seconds: number) => { const ev = []; for (let k = 0; k < seconds / C.DT; k++) ev.push(...step(s)); return ev; };
const quiet = (o: Partial<Setup> = {}) => { const s = newStage({ ...QUICK, ...o }); startFight(s); s.nextWave = s.nextDrop = 1e9; return s; };
const bug = (x: number, y: number, hp = 40) => ({ id: 900 + x, x, y, hp, cooldown: 0, facing: Math.PI, delay: 0 });

describe.each(Object.entries(MAPS))('the %s battlefield', (_, m) => {
  const solid = new Set([...m.walls, ...m.props, ...CORE_TILES].map((p) => idx(p.x, p.y)));
  const field = distanceField((i) => (solid.has(i) && !CORE_TILES.some((p) => idx(p.x, p.y) === i) ? Infinity : 1), CORE_TILES);
  it('lets bugs and troopers reach everything without breaking walls', () => {
    for (let y = 1; y < H - 1; y++) expect(field[idx(W - 1, y)]).toBeLessThan(Infinity);
    for (const p of [...m.drops, ...m.farDrops, ...m.posts.front, ...m.posts.high, ...m.posts.rear]) { expect(solid.has(idx(p.x, p.y)), `${p.x},${p.y}`).toBe(false); expect(field[idx(p.x, p.y)]).toBeLessThan(Infinity); }
  });
  it('gives six troopers their own starting tile inside the position', () => {
    const posts = startingPosts(m, ['rifleman', 'rifleman', 'rifleman', 'heavy', 'heavy', 'heavy']);
    expect(new Set(posts.map((p) => idx(p.x, p.y))).size).toBe(6);
    expect(posts.every((p) => p.x <= m.deployLimit)).toBe(true);
  });
});

describe('new troopers and support', () => {
  it('lets a medic revive a downed trooper, then spends kits', () => {
    const s = quiet({ squad: ['rifleman', 'medic'] }); s.units[0].hp = 0;
    orderRevive(s, 2, 1); run(s, 14);
    expect(s.units[0].hp).toBeGreaterThanOrEqual(C.MEDIC.reviveHp); expect(s.units[1].materials).toBeLessThan(50);
  });
  it('sets up a sentry that shoots, blocks its tile and runs dry', () => {
    const s = quiet({ squad: ['engineer'], sentries: 1 });
    expect(orderSentry(s, 1, { x: 21, y: 11 })).toBe(true); run(s, 6);
    expect(s.sentries.length).toBe(1); expect(s.sentriesLeft).toBe(0);
    s.bugs = [bug(26, 11)]; run(s, 3); expect(s.kills).toBe(1); expect(s.sentries[0].ammo).toBeLessThan(C.SENTRY.ammo);
    expect(orderSentry(s, 1, { x: 21, y: 12 })).toBe(false);
  });
  it('will not set up a sentry on a wall', () => { expect(orderSentry(quiet({ squad: ['engineer'], sentries: 1 }), 1, { x: 23, y: 10 })).toBe(false); });
  it('drops a row of shells after a wait, once per call bought', () => {
    const s = quiet({ strikes: 1, squad: ['rifleman'] }); s.bugs = [bug(33, 9, 30), bug(33.5, 12, 30)];
    s.bugs.forEach((b) => { b.cooldown = 1e9; });
    callStrike(s, { x: 30, y: 10 }); expect(s.strikesLeft).toBe(0); expect(callStrike(s, { x: 30, y: 10 })).toEqual([]);
    const ev = run(s, 6); expect(ev.filter((e) => e.kind === 'blast').length).toBe(C.STRIKE.shells);
  });
  it('lands every other crate outside in hard stages', () => {
    const s = quiet({ farDrops: true }), m = MAPS.line, at = [0, 1, 2, 3].map((drops) => dropZone({ ...s, drops }));
    expect(at).toEqual([m.drops[0], m.farDrops[0], m.drops[1], m.farDrops[1]]);
  });
});

describe('credits', () => {
  const rich = () => ({ ...newCampaign(), credits: 1000 });
  it('buys, places and limits troopers', () => {
    const c = rich();
    expect(recruit(c, 'sniper')).toBe(true); expect(recruit(c, 'sniper')).toBe(false); expect(c.credits).toBe(890);
    expect(c.squad.length).toBe(3); expect(addTrooper(c, 'sniper')).toBe(false);
    dropTrooper(c, 0); expect(addTrooper(c, 'sniper')).toBe(true); expect(addTrooper(c, 'medic')).toBe(false);
    upgrade(c, 'slots'); expect(slots(c)).toBe(4);
    c.squad = ['engineer']; dropTrooper(c, 0); expect(c.squad.length).toBe(1);
  });
  it('refuses what you cannot afford or have finished', () => {
    const c = newCampaign(); expect(upgrade(c, 'aim')).toBe(false); expect(recruit(c, 'medic')).toBe(false);
    const r = rich(); while (upgrade(r, 'sentry')); expect(r.upgrades.sentry).toBe(2); expect(nextCost(r, 'sentry')).toBeUndefined();
  });
  it('carries upgrades into the stage', () => {
    const c = rich(); upgrade(c, 'pouches'); upgrade(c, 'strike'); const s = startStage(c, 1);
    expect(s.units[0].ammo).toBe(108); expect(s.strikesLeft).toBe(1);
  });
  it('pays more for a better result, and moves on only after a win', () => {
    const c = newCampaign(), s = startStage(c, 1); s.phase = 'lost'; const lost = finishStage(c, s); expect(c.stage).toBe(0);
    s.phase = 'won'; s.units[0].hp = 0; const rough = payFor(s).reduce((a, [, n]) => a + n, 0); s.units[0].hp = 100;
    const clean = finishStage(c, s); expect(c.stage).toBe(1); expect(clean).toBeGreaterThan(rough); expect(rough).toBeGreaterThan(lost); expect(c.credits).toBe(lost + clean);
    c.stage = STAGES.length - 1; finishStage(c, s); expect(c.done).toBe(true); expect(c.stage).toBe(STAGES.length - 1);
  });
  it('saves and rejects damaged campaigns', () => {
    const c = rich(); recruit(c, 'heavy'); expect(readCampaign(JSON.stringify(c))).toEqual(c);
    for (const bad of [null, '{', 'null', '{"version":1}', JSON.stringify({ ...c, stage: 99 }), JSON.stringify({ ...c, credits: -5 }), JSON.stringify({ ...c, squad: ['ghost'] }), JSON.stringify({ ...c, squad: Array(9).fill('rifleman') })]) expect(readCampaign(bad)).toBeNull();
    const s = startStage(c, 3); startFight(s); run(s, 20); expect(decode(encode(s))).toEqual(s);
  });
});

/** Spends credits in a fixed, reasonable order. */
function spend(c: Campaign) {
  const plan: (UpgradeId | C.UnitKind)[] = ['slots', 'sniper', 'aim', 'sentry', 'slots', 'heavy', 'strike', 'pouches', 'slots', 'medic', 'ships', 'crates', 'aim', 'strike', 'pouches', 'aim', 'ships', 'crates'];
  for (const [i, p] of plan.entries()) {
    const k = p as C.UnitKind;
    if (p in C.UNIT) { if (c.units.includes(k)) continue; if (!recruit(c, k)) break; }
    else { const want = plan.slice(0, i + 1).filter((q) => q === p).length; if (c.upgrades[p as UpgradeId] < want && !upgrade(c, p as UpgradeId)) break; }
  }
  for (const k of ['heavy', 'sniper', 'medic', 'rifleman'] as const) if (!c.squad.includes(k)) addTrooper(c, k);
  while (addTrooper(c, 'rifleman'));
}

describe('campaign balance', () => {
  it('can be finished, with some stages taking more than one try', () => {
    const tries = STAGES.map(() => [] as number[]);
    for (let n = 1; n <= 4; n++) {
      const c = newCampaign();
      for (let k = 1, t = 1; !c.done && k <= 30; k++, t++) { const at = c.stage; finishStage(c, playOut(startStage(c, n * 100 + k))); if (c.stage > at || c.done) { tries[at].push(t); t = 0; } spend(c); }
    }
    console.log('tries per stage:', tries.map((l, i) => `${i + 1}: ${l.join(' ')}`).join(' | '));
    expect(tries[5].length).toBeGreaterThanOrEqual(3);
    expect(tries[0].every((t) => t <= 3)).toBe(true);
  }, 100000);
});
