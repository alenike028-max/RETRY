import { type StageSpec, STAGES } from '../world/stages';

/** Name of the picture of a stage. Generated roads share one for each landscape. */
export function sceneOf({ id, arena, seed, biome, surfaces }: StageSpec): string {
  if (arena) return `arena-${seed}`;
  if (STAGES.some((s) => s.id === id)) return id;
  return surfaces[0]?.[1] === 'snow' ? 'land-snow' : `land-${biome}`;
}
