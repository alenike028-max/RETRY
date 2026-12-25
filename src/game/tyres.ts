import type { SurfaceId } from '../physics/surfaces';
import type { StageSpec } from '../world/stages';
import { WEATHER, type WeatherId } from '../world/weather';
import { type Change, weatherAt } from './forecast';

export type Compound = 'mixed' | 'hard' | 'soft' | 'wet' | 'studs';
export const COMPOUNDS: readonly Compound[] = ['mixed', 'hard', 'soft', 'wet', 'studs'];

type Grip = Readonly<Record<SurfaceId, readonly [dry: number, wet: number]>>;

/** Grip against the mixed tyre, on a dry surface and under water. */
const GRIP: Readonly<Record<Exclude<Compound, 'mixed'>, Grip>> = {
  hard: { asphalt: [1.09, 0.9], gravel: [0.95, 0.9], mud: [0.85, 0.82], snow: [0.78, 0.78], grass: [0.9, 0.85], sand: [0.94, 0.94], water: [0.95, 0.95] },
  soft: { asphalt: [0.93, 0.93], gravel: [1.08, 1.02], mud: [1.05, 1.02], snow: [1, 1], grass: [1.05, 1.02], sand: [1.08, 1.05], water: [1.03, 1.03] },
  wet: { asphalt: [0.92, 1.18], gravel: [0.96, 1.09], mud: [1.04, 1.12], snow: [0.98, 1], grass: [0.98, 1.08], sand: [0.96, 1.02], water: [1.08, 1.08] },
  studs: { asphalt: [0.8, 0.78], gravel: [0.94, 0.94], mud: [1, 1], snow: [1.28, 1.2], grass: [1, 1], sand: [0.95, 0.95], water: [0.95, 0.95] },
};

/** `wet` is the water on the road, 0..1. */
export function compoundGrip(compound: Compound, surface: SurfaceId, wet: number): number {
  if (compound === 'mixed') return 1;
  const [dry, soaked] = GRIP[compound][surface];
  return dry + (soaked - dry) * wet;
}

/** The tyre that a race engineer would fit, if the weather turns as said. */
export function adviceFor(spec: StageSpec, weather: WeatherId, change: Change | null): Compound {
  const parts = 40;
  const worth = (compound: Compound): number => {
    let sum = 0;
    for (let i = 0; i < parts; i++) {
      const f = (i + 0.5) / parts;
      const now = weatherAt(weather, change, f);
      const road = spec.surfaces.findLast(([from]) => from <= f)?.[1] ?? 'gravel';
      sum += compoundGrip(compound, now === 'snow' ? 'snow' : road, WEATHER[now].wet);
    }
    return sum;
  };
  return COMPOUNDS.reduce((best, c) => (worth(c) > worth(best) + 1e-9 ? c : best));
}
