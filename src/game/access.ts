import type { Profile } from '../state/profile';
import { isCustom } from '../world/customStage';
import { OPEN_WORLD, STAGES } from '../world/stages';
import { type CarId, CARS } from './cars';

/** What can be driven without an account. */
export const FREE_STAGES: readonly string[] = ['mulini', 'lupo', 'dune'];
export const FREE_CARS: readonly CarId[] = ['yfour', 'rx20'];

/** Level that opens each stage and car. The others are open from the start. */
const STAGE_LEVELS: Readonly<Record<string, number>> = { nero: 2, open: 2, bianco: 3, foresta: 4, lanterne: 5, borgo: 6 };
const CAR_LEVELS: Readonly<Partial<Record<CarId, number>>> = { tr3: 2, hfour: 4 };

/** Level 2 takes this much experience, and each level after it as much again more. */
const STEP = 400;

/** Experience, worked out from what the player has done, so there is nothing else to save. */
export function xpOf({ stats, awards, lessons, trophies }: Profile): number {
  return Math.floor(stats.metres / 10) + 200 * stats.stages.length + 150 * awards.length + 100 * lessons.length + 300 * Object.keys(trophies).length;
}

export interface Progress {
  readonly level: number;
  readonly xp: number;
  /** Experience still missing for the next level. */
  readonly missing: number;
  /** From 0 to 1, how much of this level is done. */
  readonly part: number;
}

export function progressOf(profile: Profile): Progress {
  const xp = xpOf(profile);
  const needed = (level: number): number => (STEP * level * (level - 1)) / 2;
  let level = 1;
  while (xp >= needed(level + 1)) level++;
  return { level, xp, missing: needed(level + 1) - xp, part: (xp - needed(level)) / (STEP * level) };
}

/** Why something cannot be driven: it needs an account, or a level. Null when it is open. */
export type Lock = 'account' | number | null;

export function lockOnStage(profile: Profile, guest: boolean, stage: string): Lock {
  if (guest) return FREE_STAGES.includes(stage) ? null : 'account';
  const level = STAGE_LEVELS[stage] ?? 1;
  return isCustom(stage) || profile.stats.stages.includes(stage) || progressOf(profile).level >= level ? null : level;
}

export function lockOnCar(profile: Profile, guest: boolean, car: CarId): Lock {
  if (guest) return FREE_CARS.includes(car) ? null : 'account';
  const level = CAR_LEVELS[car] ?? 1;
  return profile.stats.cars.includes(car) || progressOf(profile).level >= level ? null : level;
}

/** Names of the stages and cars that a level opens. */
export const newlyOpen = (level: number): string[] => [
  ...[...STAGES, OPEN_WORLD].filter((s) => STAGE_LEVELS[s.id] === level).map((s) => s.name),
  ...CARS.filter((c) => CAR_LEVELS[c.id] === level).map((c) => c.name),
];

/** The profile on a stage and in a car that are open. */
export const playable = (profile: Profile, guest: boolean): Profile => ({
  ...profile,
  stage: lockOnStage(profile, guest, profile.stage) === null ? profile.stage : (FREE_STAGES[0] ?? profile.stage),
  car: lockOnCar(profile, guest, profile.car) === null ? profile.car : (FREE_CARS[0] ?? profile.car),
});
