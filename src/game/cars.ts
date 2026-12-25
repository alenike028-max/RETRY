import type { DashPlace } from '../render/cockpit';
import type { Tune } from '../physics/vehicle';

export type CarId = 'yfour' | 'rx20' | 'tr3' | 'hfour' | 'retry4';
export type UpgradeId = 'engine' | 'brakes' | 'tyres' | 'suspension' | 'weight';
export type RimStyle = 'original' | 'five' | 'multi' | 'disc' | 'turbine' | 'star';

export const UPGRADES: readonly UpgradeId[] = ['engine', 'brakes', 'tyres', 'suspension', 'weight'];
export type Graphic = 'none' | 'stripes' | 'slash' | 'check' | 'wave' | 'flames' | 'bolt' | 'peaks';
export const GRAPHICS: readonly Graphic[] = ['none', 'stripes', 'slash', 'check', 'wave', 'flames', 'bolt', 'peaks'];
/** What can be opened by hand in the service park. */
export type Opening = 'hood' | 'door_l' | 'door_r';
export const OPENINGS: readonly Opening[] = ['hood', 'door_l', 'door_r'];
export const LONGEST_NAME = 14;
export const RIM_STYLES: readonly RimStyle[] = ['original', 'five', 'multi', 'disc', 'turbine', 'star'];
export const MAX_LEVEL = 3;

export type Point = readonly [x: number, y: number, z: number];

/** Lamps on the left of the car, in the vehicle frame. The right side mirrors them. */
export interface LampPlaces {
  readonly front: readonly Point[];
  readonly rear: Point;
  /** Size of the glare around each headlight, metres. */
  readonly size: number;
}

export interface CarSpec {
  readonly id: CarId;
  readonly name: string;
  /** File under `public/models/`. Cars without one are built from code. */
  readonly model?: string;
  /** Livery colour that the paint shop replaces, as linear RGB. */
  readonly base?: Point;
  /** How far a texture colour may be from `base` and still be repainted. */
  readonly spread?: number;
  readonly tune: Tune;
  readonly power: number;
  /** Driver's eye and hips in the vehicle frame. */
  readonly eye: Point;
  readonly hips: Point;
  /** The co-driver's hips. Every model puts the second seat somewhere else. */
  readonly mate?: Point;
  readonly lamps: LampPlaces;
  /** The model has no engine, so one is built for it. */
  readonly bareBay?: true;
  /** Dashboard screen that shows gear and speed. */
  readonly display?: DashPlace;
}

export const CARS: readonly CarSpec[] = [
  {
    id: 'yfour', name: 'Y-Four Rally', model: 'yaris.glb', base: [0.76, 0.76, 0.76], spread: 0.33,
    tune: { power: 1.12, brake: 1.04, grip: 0.99, mass: 1.02, spring: 1.05 }, power: 425,
    lamps: { front: [[0.62, 0.2, 1.81], [0.52, 0.19, 1.89]], rear: [0.59, 0.53, -1.67], size: 1.1 },
    eye: [0.33, 0.7, -0.24], hips: [0.34, -0.14, -0.42], mate: [-0.34, -0.08, -0.24],
    display: { at: [0.326, 0.496, 0.343], width: 0.088, lean: 0.4 },
  },
  {
    id: 'rx20', name: 'RX-20 Rally', model: 'i20.glb', base: [0.15, 0.32, 0.5],
    tune: { power: 1, brake: 1, grip: 1, mass: 1, spring: 1 }, power: 380,
    lamps: { front: [[0.66, 0.14, 1.82], [0.55, 0.12, 1.91]], rear: [0.57, 0.37, -1.85], size: 1.1 },
    eye: [0.35, 0.56, -0.28], hips: [0.36, -0.12, -0.42], mate: [-0.36, -0.12, -0.28],
    display: { at: [0.3405, 0.358, 0.396], width: 0.092, lean: 0.4 },
  },
  {
    id: 'tr3', name: 'TR-3 Rallycross', model: 'audi.glb', base: [1, 1, 1], spread: 0.4,
    tune: { power: 1.2, brake: 1.06, grip: 1.01, mass: 1.06, spring: 1.12 }, power: 455,
    lamps: { front: [[0.64, 0.18, 1.74], [0.55, 0.15, 1.86]], rear: [0.6, 0.34, -1.9], size: 1.1 },
    eye: [0.33, 0.62, -0.24], hips: [0.34, -0.17, -0.47], mate: [-0.34, -0.1, -0.26],
    display: { at: [0.33, 0.423, 0.484], width: 0.15, lean: 0.1 },
  },
  {
    id: 'hfour', name: 'H-Four Classic', model: 'lancia.glb', base: [0.5, 0.5, 0.5], spread: 0.35,
    tune: { power: 0.9, brake: 0.92, grip: 0.97, mass: 0.93, spring: 0.92 }, power: 340,
    lamps: { front: [[0.49, 0.23, 1.92], [0.64, 0.23, 1.92], [0.1, 0.27, 2.07], [0.29, 0.27, 2.07]], rear: [0.69, 0.3, -1.9], size: 0.85 },
    bareBay: true,
    eye: [0.35, 0.69, 0.05], hips: [0.35, -0.08, -0.12], mate: [-0.35, -0.04, -0.05],
    display: { at: [0.35, 0.45, 0.585], width: 0.12, lean: 0.25 },
  },
  {
    // No cabin to sit in, so the inside view starts at the windscreen.
    id: 'retry4', name: 'RETRY 4', tune: { power: 0.88, brake: 0.96, grip: 1.03, mass: 0.92, spring: 0.95 }, power: 335,
    lamps: { front: [[0.62, 0.21, 2.03]], rear: [0.62, 0.36, -2.06], size: 1.2 },
    eye: [0.3, 0.8, 0.5], hips: [0.36, -0.1, -0.4],
  },
];

/** Chassis settings, each from -2 to 2. 0 is how the car leaves the workshop. */
export const CHASSIS = ['height', 'stiffness', 'gearing', 'balance'] as const;
export type ChassisId = (typeof CHASSIS)[number];
export type Chassis = Readonly<Record<ChassisId, number>>;
export const CHASSIS_RANGE = 2;

export type PresetId = 'standard' | 'asphalt' | 'gravel' | 'snow';
/** Ready-made set-ups. Positive gearing is longer, positive balance brakes more with the front. */
export const PRESETS: Readonly<Record<PresetId, Chassis>> = {
  standard: { height: 0, stiffness: 0, gearing: 0, balance: 0 },
  asphalt: { height: -2, stiffness: 2, gearing: 1, balance: 1 },
  gravel: { height: 1, stiffness: -1, gearing: -1, balance: 0 },
  snow: { height: 1, stiffness: -2, gearing: -1, balance: -1 },
};

/** The ready-made set-up that these settings are, or null. */
export function presetOf(chassis: Chassis): PresetId | null {
  return (Object.keys(PRESETS) as PresetId[]).find((id) => CHASSIS.every((c) => PRESETS[id][c] === chassis[c])) ?? null;
}

export interface CarSetup {
  /** CSS colour, or null for the original livery. */
  readonly paint: string | null;
  readonly rims: RimStyle;
  readonly rimColor: string;
  readonly levels: Readonly<Record<UpgradeId, number>>;
  readonly chassis: Chassis;
  /** Four extra lamps on the bonnet, for the night. */
  readonly lamps: boolean;
  /** Race number, from 1 to 999. */
  readonly number: number | null;
  /** Driver's name on the doors. May be empty. */
  readonly name: string;
  readonly graphic: Graphic;
  /** CSS colour of the graphic. */
  readonly accent: string;
}

export const STOCK_SETUP: CarSetup = {
  paint: null,
  rims: 'original',
  rimColor: '#d5d3cc',
  levels: { engine: 0, brakes: 0, tyres: 0, suspension: 0, weight: 0 },
  chassis: PRESETS.standard,
  lamps: false,
  number: null,
  name: '',
  graphic: 'none',
  accent: '#ff5a2b',
};

export const PAINTS = ['#c4161c', '#ff5a2b', '#f2b705', '#1f7a4d', '#1457c8', '#5b2a86', '#e9e7e1', '#17191c'] as const;
export const RIM_COLORS = ['#d5d3cc', '#17181a', '#b98a2f', '#c4161c', '#ffffff', '#1457c8'] as const;

export function carById(id: CarId): CarSpec {
  const car = CARS.find((c) => c.id === id) ?? CARS[0];
  if (!car) throw new Error('No cars');
  return car;
}

/** Car, upgrades, and set-up combined for the physics. */
export function tuneFor(car: CarSpec, setup: CarSetup): Tune {
  const { tune } = car;
  const { engine, brakes, tyres, suspension, weight } = setup.levels;
  const { height, stiffness, gearing, balance } = setup.chassis;
  return {
    power: tune.power * (1 + 0.07 * engine),
    brake: tune.brake * (1 + 0.08 * brakes),
    grip: tune.grip * (1 + 0.035 * tyres + 0.01 * suspension),
    spring: tune.spring * (1 + 0.09 * suspension),
    mass: tune.mass * (1 - 0.03 * weight),
    ride: 0.02 * height,
    stiffness: 1 + 0.13 * stiffness,
    gearing: 1 - 0.055 * gearing,
    balance: 0.04 * balance,
  };
}

export interface CarStats {
  readonly power: number;
  readonly weight: number;
  readonly topSpeed: number;
  /** Bars, 0..1. */
  readonly speed: number;
  readonly acceleration: number;
  readonly braking: number;
  readonly handling: number;
}

export function statsFor(car: CarSpec, setup: CarSetup): CarStats {
  const t = tuneFor(car, setup);
  const bar = (v: number, lo: number, hi: number): number => Math.min(1, Math.max(0.05, (v - lo) / (hi - lo)));
  const { gearing = 1 } = t;
  const topSpeed = Math.round(188 * Math.min(1.12, t.power ** 0.25) * gearing ** -0.6);
  return {
    power: Math.round((car.power * t.power) / car.tune.power),
    weight: Math.round(1280 * t.mass),
    topSpeed,
    speed: bar(topSpeed, 165, 212),
    acceleration: bar((t.power / t.mass) * gearing ** 0.5, 0.7, 1.55),
    braking: bar((t.brake * t.grip) / t.mass, 0.75, 1.6),
    handling: bar((t.grip * t.spring ** 0.25) / t.mass ** 0.5, 0.9, 1.32),
  };
}
