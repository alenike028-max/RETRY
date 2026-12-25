import { codeOf, CUSTOM, parseCode, planOfId, type StagePlan } from '../../server/stageCode';
import type { SurfaceId } from '../physics/surfaces';
import { seededRandom } from './noise';
import { type Biome, type FeatureKind, OPEN_WORLD, STAGES, type StageSpec } from './stages';
import type { WeatherId } from './weather';

/** In the order used by the codes: never reorder, only add. */
export const LANDS: readonly Biome[] = ['forest', 'alpine', 'nordic', 'desert', 'moor'];
export const ROADS = ['mixed', 'asphalt', 'gravel', 'mud', 'sand', 'snow'] as const satisfies readonly (SurfaceId | 'mixed')[];

const MIX: Readonly<Record<Biome, StageSpec['surfaces']>> = {
  forest: [[0, 'gravel'], [0.5, 'asphalt']],
  alpine: [[0, 'asphalt'], [0.6, 'gravel']],
  nordic: [[0, 'gravel']],
  desert: [[0, 'sand'], [0.45, 'gravel'], [0.75, 'sand']],
  moor: [[0, 'gravel'], [0.4, 'mud']],
};
const FIRST = ['Passo', 'Valle', 'Bosco', 'Colle', 'Piano', 'Gola', 'Costa', 'Sella'];
const SECOND = ['del Falco', 'dei Corvi', 'della Volpe', 'del Tasso', 'delle Nebbie', 'del Mulo', 'della Luna', 'dei Venti', 'del Fabbro', 'delle Querce', 'del Gufo', 'della Lepre'];
const FEATURES: readonly FeatureKind[] = ['crest', 'jump', 'bridge', 'animals', 'narrow', 'ford'];

/** The stage behind a code, or null when the code is wrong. */
export function customSpec(code: string): StageSpec | null {
  const plan = parseCode(code);
  if (!plan) return null;
  const proper = codeOf(plan);
  const random = seededRandom(plan.seed * 31 + plan.land * 7 + 1);
  const pick = <T>(options: readonly T[]): T => options[Math.floor(random() * options.length)] as T;
  const biome = LANDS[plan.land] ?? 'forest';
  const road = ROADS[plan.road] ?? 'mixed';
  const name = `${pick(FIRST)} ${pick(SECOND)}`;
  const weather: WeatherId = road === 'snow' ? 'snow' : 'sun';
  return {
    id: CUSTOM + proper, name, location: proper, length: plan.km * 1000, seed: plan.seed + 1, biome,
    surfaces: road === 'mixed' ? MIX[biome] : [[0, road]],
    features: Array.from({ length: Math.round(plan.km * 1.5) }, () => pick(FEATURES)),
    twist: 0.1 + plan.twist * 0.225, hills: 0.4 + plan.hills * 0.22, halfWidth: 4.1, weather,
    ...(road === 'snow' && { frozen: true }),
  };
}

const built = new Map<string, StageSpec>();

/** Any stage by its id. Unknown ids give the open world. */
export function stageById(id: string): StageSpec {
  const known = STAGES.find((s) => s.id === id) ?? built.get(id);
  if (known) return known;
  const spec = planOfId(id) ? customSpec(id.slice(CUSTOM.length)) : null;
  if (spec) built.set(id, spec);
  return spec ?? OPEN_WORLD;
}

export const isCustom = (id: string): boolean => planOfId(id) !== null;

/** A plan with a road never seen before. */
export function newPlan(random: () => number, like: StagePlan = { seed: 0, land: 0, km: 4, twist: 2, hills: 2, road: 0 }): StagePlan {
  return { ...like, seed: Math.floor(random() * 65_536) };
}
