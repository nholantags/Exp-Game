import { CORE_HP, UNIT, type TimeOfDay, type UnitKind, type Weather } from './config';
import type { MapId } from './map';
import { alive, newStage, type Setup, type State } from './sim';

export interface Stage { name: string; brief: string; map: MapId; time: TimeOfDay; weather: Weather; seconds: number; base: number; growth: number; farDrops: boolean }
export const STAGES: Stage[] = [
  { name: 'First frost', brief: 'A quiet stretch of the line. Learn to move, resupply and rebuild.', map: 'line', time: 'day', weather: 'clear', seconds: 150, base: 3, growth: 1.1, farDrops: false },
  { name: 'Low sun', brief: 'The same trench at dusk, with snow coming in.', map: 'line', time: 'dusk', weather: 'snow', seconds: 180, base: 4, growth: 1.7, farDrops: false },
  { name: 'The bulge', brief: 'The front bends toward the swarm, and fog hides them until they are close.', map: 'bulge', time: 'day', weather: 'fog', seconds: 210, base: 4, growth: 2, farDrops: false },
  { name: 'Night watch', brief: 'Hold the bulge in the dark. High ground and fires are your eyes.', map: 'bulge', time: 'night', weather: 'clear', seconds: 210, base: 5, growth: 2.9, farDrops: false },
  { name: 'Two redoubts', brief: 'Two strongpoints with a gap between them. Every other crate lands outside your walls.', map: 'redoubts', time: 'dawn', weather: 'snow', seconds: 240, base: 4, growth: 1.7, farDrops: true },
  { name: 'Last drop', brief: 'A night blizzard and the biggest swarm yet. Hold on until morning.', map: 'redoubts', time: 'night', weather: 'blizzard', seconds: 270, base: 5, growth: 2.6, farDrops: true },
];

export const RECRUITS: { kind: UnitKind; cost: number; what: string }[] = [
  { kind: 'sniper', cost: 110, what: 'Sees furthest and shoots through a line of bugs.' },
  { kind: 'medic', cost: 90, what: 'Treats wounds and gets downed troopers back up.' },
  { kind: 'heavy', cost: 130, what: 'Holds a lane with a machine gun. Slow, and always hungry for ammo.' },
  { kind: 'bombardier', cost: 150, what: 'Shells groups from far behind the line and sets cover alight.' },
];

export type UpgradeId = 'aim' | 'pouches' | 'slots' | 'ships' | 'crates' | 'sentry' | 'strike';
export const UPGRADES: { id: UpgradeId; group: 'Squad' | 'Supply' | 'Support'; name: string; what: string; costs: number[] }[] = [
  { id: 'slots', group: 'Squad', name: 'Bigger squad', what: 'One more trooper in each stage.', costs: [70, 120, 160] },
  { id: 'aim', group: 'Squad', name: 'Marksmanship', what: 'The whole squad hits more often.', costs: [50, 80, 120] },
  { id: 'pouches', group: 'Squad', name: 'Ammo pouches', what: 'Everyone carries 20% more ammo.', costs: [40, 70, 100] },
  { id: 'ships', group: 'Supply', name: 'Faster drop ships', what: 'Drops come 12% sooner.', costs: [50, 80, 120] },
  { id: 'crates', group: 'Supply', name: 'Bigger crates', what: 'Each crate holds 25% more.', costs: [40, 70, 100] },
  { id: 'sentry', group: 'Support', name: 'Sentry gun', what: 'An engineer can set up one more automatic gun per stage.', costs: [80, 130] },
  { id: 'strike', group: 'Support', name: 'Supporting fire', what: 'Call in one more row of shells per stage.', costs: [80, 120, 160] },
];

export interface Campaign {
  version: 1; stage: number; credits: number; done: boolean;
  units: UnitKind[]; squad: UnitKind[]; upgrades: Record<UpgradeId, number>;
}
export const START_SLOTS = 3;
const MOST_OF_A_KIND = 3;

export const newCampaign = (): Campaign => ({
  version: 1, stage: 0, credits: 0, done: false, units: ['rifleman', 'engineer'], squad: ['rifleman', 'rifleman', 'engineer'],
  upgrades: { aim: 0, pouches: 0, slots: 0, ships: 0, crates: 0, sentry: 0, strike: 0 },
});
export const slots = (c: Campaign) => START_SLOTS + c.upgrades.slots;

/** Adds one of a kind to the squad if there is room for it. */
export function addTrooper(c: Campaign, kind: UnitKind): boolean {
  if (!c.units.includes(kind) || c.squad.length >= slots(c) || c.squad.filter((k) => k === kind).length >= MOST_OF_A_KIND) return false;
  c.squad.push(kind);
  return true;
}
export function dropTrooper(c: Campaign, at: number) { if (c.squad.length > 1) c.squad.splice(at, 1); }

export function recruit(c: Campaign, kind: UnitKind): boolean {
  const r = RECRUITS.find((v) => v.kind === kind);
  if (!r || c.units.includes(kind) || c.credits < r.cost) return false;
  c.credits -= r.cost; c.units.push(kind);
  addTrooper(c, kind);
  return true;
}
export const nextCost = (c: Campaign, id: UpgradeId): number | undefined => UPGRADES.find((u) => u.id === id)!.costs[c.upgrades[id]];
export function upgrade(c: Campaign, id: UpgradeId): boolean {
  const cost = nextCost(c, id);
  if (cost === undefined || c.credits < cost) return false;
  c.credits -= cost; c.upgrades[id]++;
  return true;
}

export function startStage(c: Campaign, seed: number): State {
  const { map, time, weather, seconds, base, growth, farDrops } = STAGES[c.stage], up = c.upgrades;
  const rules: Setup = {
    map, seconds, base, growth, farDrops, campaign: true, squad: [...c.squad], sentries: up.sentry, strikes: up.strike,
    mods: { accuracy: 1 + up.aim * 0.08, ammo: 1 + up.pouches * 0.2, dropWait: 1 - up.ships * 0.12, dropSize: 1 + up.crates * 0.25 },
  };
  return newStage(rules, seed, time, weather);
}

/** What a finished stage pays, line by line. A lost stage still pays something. */
export function payFor(s: State): [string, number][] {
  const kills = Math.floor(s.kills / 5);
  if (s.phase !== 'won') return [['For the attempt', 25], ['Bugs killed', Math.min(35, kills)]];
  const up = s.units.filter(alive).length;
  return [['Line held', 70], ['Base condition', Math.round((40 * Math.max(0, s.core)) / CORE_HP)], ['Troopers standing', Math.round((40 * up) / s.units.length)], ['Bugs killed', kills]];
}
/** Pays out and moves on. After the last stage the campaign is done, and that stage stays open to replay. */
export function finishStage(c: Campaign, s: State): number {
  const total = payFor(s).reduce((a, [, n]) => a + n, 0);
  c.credits += total;
  if (s.phase === 'won') { if (c.stage === STAGES.length - 1) c.done = true; else c.stage++; }
  return total;
}

export function readCampaign(text: string | null): Campaign | null {
  if (!text) return null;
  try {
    const c = JSON.parse(text) as Campaign, fresh = newCampaign();
    const whole = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
    const kinds = (l: unknown) => Array.isArray(l) && l.length > 0 && l.every((k) => k in UNIT);
    if (c?.version !== 1 || !whole(c.stage, STAGES.length - 1) || !whole(c.credits, 1e6) || !kinds(c.units) || !kinds(c.squad)) return null;
    for (const u of UPGRADES) if (!whole(c.upgrades?.[u.id], u.costs.length)) return null;
    if (c.squad.length > slots(c) || c.squad.some((k) => !c.units.includes(k))) return null;
    return { ...fresh, ...c };
  } catch {
    return null;
  }
}
