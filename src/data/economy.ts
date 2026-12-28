import { CarSpec, DifficultyLevel, GameMode } from '../types';

export type UpgradeKey =
  | 'topSpeed'
  | 'acceleration'
  | 'braking'
  | 'handling'
  | 'downforce'
  | 'tireGrip';

export type CarUpgrades = Record<UpgradeKey, number>;

export const MAX_UPGRADE_LEVEL = 10;
export const STARTING_TOKENS = 250;

export const UPGRADE_KEYS: UpgradeKey[] = [
  'topSpeed',
  'acceleration',
  'braking',
  'handling',
  'downforce',
  'tireGrip',
];

export const DEFAULT_CAR_UPGRADES: CarUpgrades = {
  topSpeed: 0,
  acceleration: 0,
  braking: 0,
  handling: 0,
  downforce: 0,
  tireGrip: 0,
};

export const DIFFICULTY_MULTIPLIERS: Record<DifficultyLevel, number> = {
  beginner: 0.75,
  intermediate: 1.0,
  professional: 1.45,
  expert: 2.0,
};

export function getUpgradeCost(currentLevel: number): number {
  if (currentLevel >= MAX_UPGRADE_LEVEL) return 0;
  return 40 + currentLevel * 35;
}

export function applyCarUpgrades(base: CarSpec, upgrades: CarUpgrades): CarSpec {
  const clampLvl = (v: number) => Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.floor(v || 0)));
  const ts = clampLvl(upgrades.topSpeed);
  const ac = clampLvl(upgrades.acceleration);
  const br = clampLvl(upgrades.braking);
  const ha = clampLvl(upgrades.handling);
  const df = clampLvl(upgrades.downforce);
  const tg = clampLvl(upgrades.tireGrip);

  return {
    ...base,
    maxSpeedKmh: Math.min(380, Math.round(base.maxSpeedKmh + ts * 3)),
    powerHp: Math.min(1150, Math.round(base.powerHp + ts * 5 + ac * 4)),
    acceleration: Math.round(base.acceleration + ac * 2),
    braking: Math.round(base.braking + br * 2),
    handling: Math.round(base.handling + ha * 2),
    downforce: Math.round(base.downforce + df * 2),
    tireGrip: Math.round(base.tireGrip + tg * 2),
  };
}

/**
 * Calculates race token reward scaled by finishing position out of all cars
 * AND selected AI difficulty (higher place + harder difficulty = more tokens).
 */
export function calculateRaceTokens(
  position: number,
  totalCars: number,
  difficulty: DifficultyLevel,
  mode: GameMode,
  isMultiplayer = false
): number {
  const clampedTotal = Math.max(1, Math.floor(totalCars));
  const clampedPos = Math.max(1, Math.min(clampedTotal, Math.floor(position)));
  const placeRatio = clampedTotal > 1 ? (clampedTotal - clampedPos) / (clampedTotal - 1) : 1.0;

  const baseTokens = 40 + Math.round(placeRatio * 140);
  const diffMult = DIFFICULTY_MULTIPLIERS[difficulty] ?? 1.0;
  const modeMult =
    mode === 'championship'
      ? 1.6
      : mode === 'practice' || mode === 'timetrial'
      ? 0.5
      : 1.0;
  const mpMult = isMultiplayer ? 1.5 : 1.0;

  return Math.max(10, Math.round(baseTokens * diffMult * modeMult * mpMult));
}

export interface PitServiceCosts {
  fuel: number;
  tires: number;
  repair: number;
  ers: number;
}

export function getPitServiceCosts(
  fuelPct: number,
  tirePct: number,
  integrityPct: number,
  ersPct: number
): PitServiceCosts {
  const missFuel = Math.max(0, 100 - Math.max(0, Math.min(100, fuelPct)));
  const missTire = Math.max(0, 100 - Math.max(0, Math.min(100, tirePct)));
  const missDmg = Math.max(0, 100 - Math.max(0, Math.min(100, integrityPct)));
  const missErs = Math.max(0, 100 - Math.max(0, Math.min(100, ersPct)));

  return {
    fuel: missFuel < 1 ? 0 : Math.max(1, Math.round(missFuel * 0.06)),
    tires: missTire < 1 ? 0 : Math.max(1, Math.round(missTire * 0.06)),
    repair: missDmg < 1 ? 0 : Math.max(2, Math.round(missDmg * 0.08)),
    ers: missErs < 1 ? 0 : Math.max(1, Math.round(missErs * 0.04)),
  };
}
