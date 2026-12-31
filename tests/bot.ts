import * as C from '../src/sim/config';
import { dist } from '../src/sim/grid';
import { callStrike, newGame, orderGrenade, orderMove, orderRepair, orderRevive, orderSentry, startFight, step, type State } from '../src/sim/sim';

export const play = (seed: number, active: boolean, time: C.TimeOfDay = 'day', weather: C.Weather = 'clear') => playOut(newGame(seed, time, weather), active);

/** A plain but sensible player: fetches supplies when short, patches walls and people, grenades groups. */
export function playOut(s: State, active = true): State {
  const posts = s.units.map((u) => ({ x: u.x, y: u.y }));
  startFight(s);
  while (s.phase === 'fight') {
    for (let k = 0; k < 15; k++) step(s);
    if (!active) continue;
    const seen = s.bugs.filter((b) => b.delay <= 0 && b.x < 30);
    const crowd = seen.find((b) => seen.filter((o) => dist(o, b) < 3).length >= 9 && !s.units.some((u) => dist(u, b) < 5));
    if (s.strikesLeft && crowd) callStrike(s, { x: crowd.x - 3, y: crowd.y });
    let fetching = s.units.some((u) => u.hp > 0 && u.order?.kind === 'move' && s.crates.some((c) => dist(u.path[u.path.length - 1] ?? u, c) < 1.5));
    for (const u of s.units) {
      if (u.hp <= 0 || u.path.length) continue;
      const handy = u.kind === 'engineer' || u.kind === 'medic';
      const crate = s.crates.filter((c) => (handy ? c.materials > 0 : c.ammo > 6)).sort((a, b) => dist(a, u) - dist(b, u))[0];
      const short = handy ? u.materials < 20 : u.ammo < C.UNIT[u.kind].ammo * 0.45;
      const pack = s.bugs.find((b) => dist(b, u) < 7 && dist(b, u) > 3 && s.bugs.filter((o) => dist(o, b) < 1.8).length >= 4);
      const fallen = s.units.find((v) => v.hp <= 0);
      const hurt = s.units.find((v) => v.hp > 0 && v.hp < C.UNIT[v.kind].hp * 0.6);
      if (u.grenades && pack) orderGrenade(s, u.id, pack);
      else if (short && crate && !fetching) { orderMove(s, [u.id], crate); fetching = true; }
      else if (u.kind === 'medic' && u.materials > 5) {
        if (u.repairing) continue;
        if (fallen && u.materials >= C.MEDIC.reviveKits) orderRevive(s, u.id, fallen.id);
        else if (hurt && dist(hurt, u) > 1.6) orderMove(s, [u.id], hurt);
      } else if (u.kind === 'engineer') {
        const w = s.walls.findIndex((v) => v.hp < C.WALL_HP * 0.6 && !s.bugs.some((b) => dist(b, v) < 4));
        if (s.sentriesLeft && !u.order) orderSentry(s, u.id, { x: posts[0].x + 1, y: posts[0].y + 3 * s.sentriesLeft });
        else if (w >= 0 && u.materials > 5 && !u.repairing) orderRepair(s, u.id, w);
      } else if (dist(u, posts[u.id - 1]) > 1) orderMove(s, [u.id], posts[u.id - 1]);
    }
  }
  return s;
}
