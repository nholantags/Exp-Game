/** Every number that decides how the stage feels. Distances are in tiles, times in seconds. */
export const DT = 1 / 30;

export const UNIT = {
  rifleman: { name: 'Rifleman', hp: 100, speed: 3.2, sight: 11, range: 8.5, damage: 13, interval: 0.38, accuracy: 0.9, ammo: 90, ammoCost: 1, grenades: 2, materials: 0 },
  sniper: { name: 'Sniper', hp: 80, speed: 3.2, sight: 16, range: 14, damage: 140, interval: 3.2, accuracy: 0.98, ammo: 14, ammoCost: 5, grenades: 0, materials: 0 },
  engineer: { name: 'Engineer', hp: 110, speed: 3.4, sight: 10, range: 4.8, damage: 30, interval: 0.85, accuracy: 0.95, ammo: 30, ammoCost: 1, grenades: 0, materials: 60 },
  bombardier: { name: 'Bombardier', hp: 100, speed: 2.7, sight: 10, range: 15, damage: 75, interval: 6.5, accuracy: 1, ammo: 8, ammoCost: 10, grenades: 0, materials: 0 },
  heavy: { name: 'Heavy gunner', hp: 130, speed: 2.3, sight: 10, range: 8, damage: 11, interval: 0.14, accuracy: 0.68, ammo: 240, ammoCost: 0.4, grenades: 0, materials: 0 },
  medic: { name: 'Medic', hp: 90, speed: 3.6, sight: 10, range: 0, damage: 0, interval: 1, accuracy: 0, ammo: 0, ammoCost: 1, grenades: 0, materials: 50 },
} as const;
export type UnitKind = keyof typeof UNIT;
/** Names, handed out in order. */
export const CALLSIGNS: Record<UnitKind, string[]> = { rifleman: ['Kov', 'Ash', 'Den'], engineer: ['Tull', 'Orla', 'Beck'], sniper: ['Mira', 'Pell', 'Yan'], bombardier: ['Brom', 'Hale', 'Sura'], heavy: ['Goss', 'Rook', 'Vada'], medic: ['Lin', 'Ives', 'Tam'] };

/** Seconds for a trooper to reach full speed, and how early they start turning at a corner. */
export const SPEED_UP = 0.3;
export const CORNER = 0.3;

/** Multipliers while moving or while standing in a trench. */
export const MOVING_ACCURACY = 0.6;
export const TRENCH_DAMAGE_TAKEN = 0.6;
export const SPEED_ON = { snow: 1, mud: 0.7, trench: 0.85, hill: 0.8 };
export const BUG_SPEED_ON = { snow: 1, mud: 0.85, trench: 0.55, hill: 0.75 };

export const MELEE = { range: 1.4, damage: 11, interval: 0.8 };
export const GRENADE = { range: 7.5, radius: 2.3, damage: 95, flight: 0.65 };
/** Medics patch up whoever is hurt nearby and get downed troopers back on their feet. Kits count as materials. */
export const MEDIC = { reach: 1.8, perSecond: 11, hpPerKit: 3.5, reviveSeconds: 4, reviveKits: 14, reviveHp: 45 };
export const SENTRY = { hp: 160, ammo: 130, range: 7.5, damage: 11, interval: 0.24, accuracy: 0.8, reach: 1.6 };
/** Supporting fire: a row of shells across the swarm's path. */
export const STRIKE = { delay: 2.2, shells: 6, spacing: 1.5, stagger: 0.18 };
/** Snipers and bombardiers switch to this when a bug gets close. It never runs dry. */
export const HANDGUN = { range: 3.6, damage: 9, interval: 0.6, accuracy: 0.8 };
/** Shells cannot land closer than `min`. Left alone, a bombardier only fires at groups. */
export const MORTAR = { min: 5, radius: 2.4, flight: 1.5, group: 3 };
/** A sniper round goes through every bug on its line. */
export const PIERCE_WIDTH = 0.45;
/** Standing on high ground. */
export const HILL = { sight: 3, range: 1.15 };

export const FIRE = { crater: 4, prop: 14, radius: 1.3, damage: 9, propDamage: 7, light: 3.5, spreadRadius: 2.6, spreadPerSecond: 0.07, catchChance: 0.75 };

/** What the hour and the sky do. `sight`, `speed` and `swarm` (wave size) multiply; `drops` stretches the wait between drop ships. */
export const TIME = { dawn: { sight: 0.8, swarm: 1 }, day: { sight: 1, swarm: 1 }, dusk: { sight: 0.75, swarm: 1 }, night: { sight: 0.55, swarm: 0.8 } };
export const WEATHER = { clear: { sight: 1, speed: 1, drops: 1, spread: 1, swarm: 1 }, snow: { sight: 0.9, speed: 0.92, drops: 1, spread: 0.5, swarm: 1 }, fog: { sight: 0.7, speed: 1, drops: 1, spread: 0.8, swarm: 0.88 }, blizzard: { sight: 0.6, speed: 0.85, drops: 1.2, spread: 0.3, swarm: 0.8 } };
export type TimeOfDay = keyof typeof TIME;
export type Weather = keyof typeof WEATHER;

export const BUG = { hp: 55, speed: 2.1, damage: 9, interval: 0.8, reach: 1.15, notice: 4.5, agility: 7 };
export const WAVE = { first: 8, every: 17, spread: 5 };

export const WALL_HP = 150;
export const CORE_HP = 500;
export const REPAIR = { perSecond: 30, wallHpPerMaterial: 10, coreHpPerMaterial: 5, reach: 1.75 };
export const PROP_HP = { tree: 60, wreck: 170, crates: 90 };

export const DROP = { first: 25, every: 38, warning: 6, reach: 1.3 };
export const CRATE = { ammo: 90, grenades: 2, materials: 45, health: 90 };

/** What upgrades change. 1 means no change. */
export interface Mods { accuracy: number; ammo: number; dropWait: number; dropSize: number }
