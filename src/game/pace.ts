import { SURFACES } from '../physics/surfaces';
import { Route, START_INDEX } from '../world/route';
import type { StageSpec } from '../world/stages';
import { WEATHER, type WeatherId } from '../world/weather';
import { type Change, weatherAt } from './forecast';

/** m/s, and m/s² when pulling away. */
const TOP = 42;
const PULL = 4;
const known = new Map<string, readonly number[]>();

/** Seconds a good driver needs for a stage. */
export const parTime = (spec: StageSpec, weather: WeatherId, change: Change | null = null): number => timesAlong(spec, weather, change).at(-1) ?? 0;

/** Seconds a good driver needs to reach each metre: as fast as each bend allows, braking in time for the next. */
export function timesAlong(spec: StageSpec, weather: WeatherId, change: Change | null = null): readonly number[] {
  const key = `${spec.id}:${spec.seed}:${weather}${change ? `:${change.to}:${change.at.toFixed(3)}` : ''}`;
  const saved = known.get(key);
  if (saved !== undefined) return saved;
  const route = new Route(spec);
  const side: number[] = [];
  const speeds = Array.from({ length: spec.length + 1 }, (_, i) => {
    const now = weatherAt(weather, change, i / spec.length);
    const { grip } = WEATHER[now];
    const surface = now === 'snow' ? 'snow' : route.surfaceOf(START_INDEX + i);
    const g = 1.5 + 5 * SURFACES[surface].mu * grip[surface];
    side.push(g);
    return Math.min(TOP, Math.sqrt(g / Math.max(Math.abs(route.curvature(START_INDEX + i)), 1e-4)));
  });
  speeds[0] = 1;
  const at = (i: number): number => speeds[i] ?? TOP;
  for (let i = 1; i < speeds.length; i++) speeds[i] = Math.min(at(i), Math.sqrt(at(i - 1) ** 2 + 2 * PULL));
  for (let i = speeds.length - 2; i >= 0; i--) speeds[i] = Math.min(at(i), Math.sqrt(at(i + 1) ** 2 + 1.6 * (side[i] ?? 3)));
  let total = 0;
  const times = speeds.map((v) => (total += 1 / v));
  known.set(key, times);
  return times;
}
