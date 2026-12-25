import { uniform } from 'three/tsl';
import { Color, Vector2, Vector3 } from 'three/webgpu';
import type { Biome } from '../world/stages';

/** Values shared by every shader in the world. The renderer sets them from the weather. */
export const ENV = {
  /** Water lying on surfaces, 0..1. */
  wet: uniform(0),
  /** Snow lying on everything, 0..1. */
  snow: uniform(0),
  /** Wind along X and Z, in m/s. */
  wind: uniform(new Vector2()),
  /** Seconds of game time. Stops while paused. */
  clock: uniform(0),
  /** Radius around the viewer that stays dry, in metres. The size of the cabin when inside. */
  shelter: uniform(0.4),
  /** 0 by day, 1 at night. Turns on the lights of the service parks. */
  night: uniform(0),
  /** Where the player's car is. */
  car: uniform(new Vector3()),
  fog: uniform(new Vector3(0.6, 0.7, 0.8)),
  fogDensity: uniform(0.001),
  meadowA: uniform(new Vector3()),
  meadowB: uniform(new Vector3()),
  soil: uniform(new Vector3()),
  rock: uniform(new Vector3()),
  leaf: uniform(new Vector3()),
};

const scratch = new Color();

/** Stores a CSS colour as linear RGB. */
export function setRgb(out: Vector3, css: string): void {
  scratch.set(css);
  out.set(scratch.r, scratch.g, scratch.b);
}

const PALETTES: Readonly<Record<Biome, readonly [meadowA: string, meadowB: string, soil: string, rock: string, leaf: string]>> = {
  forest: ['#3b4d20', '#6d7434', '#584629', '#77736a', '#ffffff'],
  alpine: ['#40532a', '#7b7f43', '#5e5038', '#8e8a83', '#e2ead8'],
  nordic: ['#3a472a', '#6b6a3c', '#51432d', '#74736f', '#d8e2d2'],
  desert: ['#b9793f', '#cf9455', '#a7662f', '#a5693d', '#d9c48a'],
  moor: ['#46482a', '#77683a', '#3d3122', '#5d5c58', '#d5d0a8'],
};

export function setBiome(biome: Biome): void {
  const [a, b, soil, rock, leaf] = PALETTES[biome];
  setRgb(ENV.meadowA.value, a);
  setRgb(ENV.meadowB.value, b);
  setRgb(ENV.soil.value, soil);
  setRgb(ENV.rock.value, rock);
  setRgb(ENV.leaf.value, leaf);
}
