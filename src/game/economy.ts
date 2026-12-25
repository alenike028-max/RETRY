import type { Profile } from '../state/profile';
import { type CarId, type CarSetup, MAX_LEVEL, type UpgradeId } from './cars';

export type Levels = CarSetup['levels'];

/** Credits in the wallet of a new driver. */
export const FIRST_CREDITS = 1500;

const PRICES: Readonly<Record<UpgradeId, number>> = { engine: 2000, brakes: 1200, tyres: 1500, suspension: 1300, weight: 1600 };
const GROWTH = [1, 2.2, 4.5];

export const priceOf = (upgrade: UpgradeId, level: number): number => Math.round((PRICES[upgrade] * (GROWTH[level - 1] ?? Infinity)) / 50) * 50;

export const LAMPS_PRICE = 1800;

export interface Earning {
  readonly metres: number;
  readonly finished: boolean;
  readonly record: boolean;
  readonly simcade: boolean;
  /** First finish of the challenge of the day. */
  readonly daily: boolean;
}

export function rewardFor({ metres, finished, record, simcade, daily }: Earning): number {
  const driven = (metres / 1000) * (finished ? 200 : 80) * (simcade ? 1.25 : 1);
  return Math.round((driven + (record ? 250 : 0) + (daily ? 1000 : 0)) / 10) * 10;
}

/** The profile after buying the next level of a part and fitting it, or null when that is not possible. */
export function buyUpgrade(profile: Profile, car: CarId, upgrade: UpgradeId): Profile | null {
  const owned = profile.owned[car];
  const level = owned[upgrade] + 1;
  if (level > MAX_LEVEL || profile.credits < priceOf(upgrade, level)) return null;
  const setup = profile.setups[car];
  return {
    ...profile,
    credits: profile.credits - priceOf(upgrade, level),
    owned: { ...profile.owned, [car]: { ...owned, [upgrade]: level } },
    setups: { ...profile.setups, [car]: { ...setup, levels: { ...setup.levels, [upgrade]: level } } },
  };
}

/** The same for the extra lamps of a car, which are bought once. */
export function buyLamps(profile: Profile, car: CarId): Profile | null {
  if (profile.lamps.includes(car) || profile.credits < LAMPS_PRICE) return null;
  return {
    ...profile,
    credits: profile.credits - LAMPS_PRICE,
    lamps: [...profile.lamps, car],
    setups: { ...profile.setups, [car]: { ...profile.setups[car], lamps: true } },
  };
}

/** The setup with nothing on the car that is not owned. */
export function fitted(setup: CarSetup, owned: Levels, lamps: boolean): CarSetup {
  const levels = Object.fromEntries(Object.entries(setup.levels).map(([u, level]) => [u, Math.min(level, owned[u as UpgradeId])])) as unknown as Levels;
  return { ...setup, levels, lamps: setup.lamps && lamps };
}
