import type { PropKind } from './roadside';
import type { Biome } from './stages';

/** Animals that may run across the road. */
export type Species = 'stag' | 'doe' | 'boar' | 'camel';

export const CROSSING: Readonly<Record<Biome, readonly Species[]>> = {
  forest: ['stag', 'doe', 'doe', 'boar'],
  alpine: ['stag', 'doe'],
  nordic: ['stag', 'doe'],
  desert: ['camel'],
  moor: ['doe', 'stag', 'boar'],
};

export interface Build {
  /** Height of the body's centre, its half length, and its thickness, in metres. */
  readonly centre: number;
  readonly half: number;
  readonly radius: number;
  readonly mass: number;
  /** Crossing speed range, in m/s. */
  readonly pace: readonly [number, number];
  /** The car's distance that sets it off, in metres. */
  readonly startled: number;
}

export const BUILDS: Readonly<Record<Species, Build>> = {
  stag: { centre: 1.05, half: 0.5, radius: 0.32, mass: 170, pace: [6, 9], startled: 75 },
  doe: { centre: 0.95, half: 0.45, radius: 0.27, mass: 95, pace: [6, 9], startled: 75 },
  boar: { centre: 0.55, half: 0.35, radius: 0.27, mass: 90, pace: [3.5, 5], startled: 70 },
  camel: { centre: 1.25, half: 0.55, radius: 0.4, mass: 420, pace: [1.6, 2.2], startled: 130 },
};

/** Animals that stand far from the road. */
export const STILL: Readonly<Record<Biome, readonly PropKind[]>> = {
  forest: ['fox'],
  alpine: ['goat', 'bighorn'],
  nordic: ['moose', 'fox'],
  desert: [],
  moor: ['fox', 'bighorn'],
};

/** What people have built or left beside the road. */
export const COUNTRYSIDE: Readonly<Record<Biome, readonly PropKind[]>> = {
  forest: ['izba', 'hay', 'cabin', 'barn'],
  alpine: ['cabin', 'hay', 'barn'],
  nordic: ['izba', 'cabin'],
  desert: [],
  moor: ['barn', 'hay', 'hay'],
};
