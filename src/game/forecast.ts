import { seededRandom } from '../world/noise';
import { type StageSpec, weatherOn } from '../world/stages';
import type { WeatherId } from '../world/weather';

/** Weather that arrives during a stage, from a fraction of its length onwards. */
export interface Change {
  readonly to: WeatherId;
  readonly at: number;
}

/** What the weather service says before the start, and what really happens. */
export interface Forecast {
  readonly to: WeatherId;
  /** 0..1. */
  readonly chance: number;
  /** Null when the forecast is wrong. Only the game may look at this. */
  readonly change: Change | null;
}

/** What can follow each weather. */
const NEXT: Readonly<Record<WeatherId, readonly WeatherId[]>> = {
  sun: ['rain', 'rain', 'fog', 'wind'],
  sunset: ['rain', 'night', 'fog'],
  rain: ['sun', 'fog', 'wind'],
  snow: ['fog', 'wind', 'sun'],
  fog: ['sun', 'rain'],
  wind: ['rain', 'rain', 'sun'],
  night: ['sunset', 'fog'],
};

export function forecastFor(spec: StageSpec, weather: WeatherId, seed: number): Forecast {
  const random = seededRandom(seed * 6151 + spec.seed * 97 + weather.length);
  random();
  const options = NEXT[weather].map((w) => weatherOn(spec, w)).filter((w) => w !== weather);
  const to = options[Math.floor(random() * options.length)] ?? 'fog';
  const chance = 0.5 + Math.floor(random() * 5) * 0.1;
  const at = 0.28 + random() * 0.34;
  return { to, chance, change: random() < chance ? { to, at } : null };
}

/** The weather at a fraction of the stage. */
export const weatherAt = (weather: WeatherId, change: Change | null | undefined, fraction: number): WeatherId => (change && fraction >= change.at ? change.to : weather);
