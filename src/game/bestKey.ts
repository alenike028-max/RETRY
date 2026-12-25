import { OPEN_WORLD } from '../world/stages';

/** Where a best result is stored. Each weather has its own record, with another for days when it may turn; the open world has one. */
export function bestKey(stage: string, weather: string, changing = false): string {
  return stage === OPEN_WORLD.id ? stage : `${stage}:${weather}${changing ? ':var' : ''}`;
}
