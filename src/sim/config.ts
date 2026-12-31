/** Every number that decides how the stage feels. Distances are in tiles, times in seconds. */
export const DT = 1 / 30;
export const STAGE_SECONDS = 240;

export const UNIT = {
  rifleman: { name: 'Rifleman', hp: 100, speed: 3.2, range: 8.5, damage: 13, interval: 0.38, accuracy: 0.9, ammo: 90, grenades: 2, materials: 0 },
  engineer: { name: 'Engineer', hp: 110, speed: 3.4, range: 4.8, damage: 30, interval: 0.85, accuracy: 0.95, ammo: 30, grenades: 0, materials: 60 },
} as const;
export type UnitKind = keyof typeof UNIT;
export const SQUAD: { kind: UnitKind; callsign: string; x: number; y: number }[] = [
  { kind: 'rifleman', callsign: 'Kov', x: 20, y: 5 },
  { kind: 'rifleman', callsign: 'Ash', x: 19, y: 11 },
  { kind: 'rifleman', callsign: 'Mira', x: 20, y: 16 },
  { kind: 'engineer', callsign: 'Tull', x: 17, y: 11 },
];

/** Multipliers while moving or while standing in a trench. */
export const MOVING_ACCURACY = 0.6;
export const TRENCH_DAMAGE_TAKEN = 0.6;
export const SPEED_ON = { snow: 1, mud: 0.7, trench: 0.85 };
export const BUG_SPEED_ON = { snow: 1, mud: 0.85, trench: 0.55 };

export const MELEE = { range: 1.4, damage: 11, interval: 0.8 };
export const GRENADE = { range: 7.5, radius: 2.3, damage: 75, flight: 0.65 };

export const BUG = { hp: 42, speed: 2.1, damage: 7, interval: 0.8, reach: 1.15, notice: 4.5 };
export const WAVE = { first: 8, every: 17, base: 4, growth: 1.25, spread: 5 };

export const WALL_HP = 150;
export const CORE_HP = 500;
export const REPAIR = { perSecond: 30, wallHpPerMaterial: 10, coreHpPerMaterial: 5, reach: 1.75 };
export const PROP_HP = { tree: 60, wreck: 170, crates: 90 };

export const DROP = { first: 25, every: 38, warning: 6, reach: 1.3 };
export const CRATE = { ammo: 110, grenades: 2, materials: 45, health: 90 };
