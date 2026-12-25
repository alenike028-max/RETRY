import { STAGES } from './stages';
import { WEATHER_IDS, type WeatherId } from './weather';

/** Draws a different stage and weather for the title screen at each visit. */
export function openingScene(last: { readonly stage: string; readonly weather: string }, random: () => number, isOpen: (stage: string) => boolean = () => true): { stage: string; weather: WeatherId } {
  const draw = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
  const stage = draw(STAGES.filter((s) => s.id !== last.stage && isOpen(s.id)));
  const weather = draw(WEATHER_IDS.filter((w) => w !== last.weather && !(w === 'snow' && stage?.biome === 'desert')));
  return { stage: stage?.id ?? last.stage, weather: weather ?? 'sun' };
}
