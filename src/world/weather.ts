import type { SurfaceId } from '../physics/surfaces';

export type WeatherId = 'sun' | 'sunset' | 'rain' | 'snow' | 'fog' | 'wind' | 'night';

export interface Weather {
  /** Grip multiplier for each surface. */
  readonly grip: Readonly<Record<SurfaceId, number>>;
  /** Falling rain and snow, 0..1. */
  readonly rain: number;
  readonly snow: number;
  /** Water lying on the road, 0..1. */
  readonly wet: number;
  /** Fog density per metre. */
  readonly fog: number;
  readonly fogColor: readonly [number, number, number];
  readonly cloud: number;
  /** Sun height and compass angle, in radians. */
  readonly sunHeight: number;
  readonly sunAngle: number;
  readonly sunColor: readonly [number, number, number];
  readonly sunPower: number;
  readonly ambient: number;
  readonly exposure: number;
  /** Sideways wind in m/s. Gusts vary around it. */
  readonly wind: number;
}

const DRY: Weather['grip'] = { asphalt: 1, gravel: 1, mud: 1, snow: 1, grass: 1, sand: 1, water: 1 };
const SOAKED: Weather['grip'] = { asphalt: 0.76, gravel: 0.9, mud: 0.84, snow: 0.88, grass: 0.84, sand: 1.05, water: 1 };

const SUN: Weather = {
  grip: DRY, rain: 0, snow: 0, wet: 0, fog: 0.0011, fogColor: [0.62, 0.72, 0.82], cloud: 0.3,
  sunHeight: 0.62, sunAngle: 2.2, sunColor: [1, 0.94, 0.84], sunPower: 4.2, ambient: 0.42, exposure: 0.44, wind: 1,
};

export const WEATHER: Readonly<Record<WeatherId, Weather>> = {
  sun: SUN,
  sunset: { ...SUN, fog: 0.0016, fogColor: [0.86, 0.6, 0.42], cloud: 0.5, sunHeight: 0.16, sunAngle: 0.75, sunColor: [1, 0.62, 0.34], sunPower: 4, ambient: 0.46, exposure: 0.58 },
  rain: { ...SUN, grip: SOAKED, rain: 1, wet: 1, fog: 0.0042, fogColor: [0.42, 0.47, 0.52], cloud: 0.95, sunHeight: 0.7, sunColor: [0.8, 0.88, 1], sunPower: 0.8, ambient: 0.75, exposure: 0.84, wind: 4 },
  snow: { ...SUN, snow: 1, fog: 0.0048, fogColor: [0.74, 0.79, 0.84], cloud: 0.9, sunHeight: 0.5, sunColor: [0.9, 0.95, 1], sunPower: 1.3, ambient: 0.65, exposure: 0.68, wind: 3 },
  fog: { ...SUN, grip: { ...DRY, asphalt: 0.92 }, wet: 0.35, fog: 0.014, fogColor: [0.7, 0.73, 0.75], cloud: 0.85, sunHeight: 0.35, sunColor: [1, 0.96, 0.9], sunPower: 1.1, ambient: 0.6, exposure: 0.54, wind: 0.5 },
  wind: { ...SUN, fog: 0.0024, fogColor: [0.78, 0.72, 0.6], cloud: 0.6, sunHeight: 0.5, sunPower: 3.6, wind: 13 },
  night: { ...SUN, fog: 0.0026, fogColor: [0.03, 0.045, 0.08], cloud: 0.3, sunHeight: 0.6, sunAngle: 0.4, sunColor: [0.55, 0.68, 1], sunPower: 0.3, ambient: 0.075, exposure: 1.7, wind: 2 },
};

export const WEATHER_IDS = Object.keys(WEATHER) as WeatherId[];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Moves smoothly from one weather to another, for the open world. */
export class WeatherBlend {
  now: Weather;
  private from: Weather;
  private to: Weather;
  private elapsed = 0;
  private duration = 0;

  constructor(public id: WeatherId) {
    this.now = this.from = this.to = WEATHER[id];
  }

  get moving(): boolean {
    return this.elapsed < this.duration;
  }

  go(id: WeatherId, seconds: number): void {
    this.id = id;
    this.from = this.now;
    this.to = WEATHER[id];
    this.elapsed = 0;
    this.duration = seconds;
  }

  update(dt: number): void {
    if (!this.moving) return;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    if (t === 1) {
      this.now = this.to;
      return;
    }
    const next: Mutable<Weather> = { ...this.to };
    for (const key of Object.keys(next) as (keyof Weather)[]) {
      const a = this.from[key];
      const b = this.to[key];
      if (typeof a === 'number' && typeof b === 'number') Object.assign(next, { [key]: mix(a, b, t) });
    }
    const blendColor = (key: 'fogColor' | 'sunColor'): [number, number, number] => {
      const [a, b] = [this.from[key], this.to[key]];
      return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
    };
    next.fogColor = blendColor('fogColor');
    next.sunColor = blendColor('sunColor');
    next.grip = Object.fromEntries(
      Object.entries(this.to.grip).map(([k, v]) => [k, mix(this.from.grip[k as SurfaceId], v, t)]),
    ) as Record<SurfaceId, number>;
    this.now = next;
  }
}
