import { STAGES } from '../world/stages';
import { WEATHER_IDS } from '../world/weather';
import { CARS, type Graphic, type RimStyle } from './cars';

/** What a player has done over all runs. */
export interface Stats {
  readonly metres: number;
  /** Stages, weathers, and cars of finished runs. */
  readonly stages: readonly string[];
  readonly weathers: readonly string[];
  readonly cars: readonly string[];
}

export const NO_STATS: Stats = { metres: 0, stages: [], weathers: [], cars: [] };

export interface RunFacts {
  readonly finished: boolean;
  readonly stage: string;
  readonly custom: boolean;
  readonly open: boolean;
  readonly weather: string;
  readonly car: string;
  readonly simcade: boolean;
  readonly daily: boolean;
  readonly metres: number;
  readonly damaged: boolean;
  /** Wheels still on the car. */
  readonly wheels: number;
  /** Flat tyres among them. */
  readonly flats: number;
  /** Broken headlights. */
  readonly lampsOut: number;
  readonly beatGhost: boolean;
  /** m/s. */
  readonly topSpeed: number;
  readonly longestAir: number;
  readonly bestDrift: number;
  readonly style: number;
}

interface Past {
  readonly awards: readonly string[];
  readonly stats: Stats;
  /** Best place in each cup. */
  readonly trophies: Readonly<Record<string, number>>;
}

const award = <Id extends string>(id: Id, credits: number, done: (run: RunFacts, all: Past) => boolean) => ({ id, credits, done });

export const AWARDS = [
  award('first', 300, (r) => r.finished),
  award('clean', 600, (r) => r.finished && !r.damaged),
  award('tripod', 1000, (r) => r.finished && r.wheels === 3),
  award('flat', 800, (r) => r.finished && r.flats > 0),
  award('dark', 900, (r) => r.finished && r.weather === 'night' && r.lampsOut > 0),
  award('ice', 1000, (r) => r.finished && r.weather === 'snow' && r.simcade && !r.damaged),
  award('hunter', 500, (r) => r.finished && r.beatGhost),
  award('daily', 500, (r) => r.finished && r.daily),
  award('purist', 600, (r) => r.finished && r.simcade),
  award('builder', 400, (r) => r.finished && r.custom),
  award('drifter', 500, (r) => r.bestDrift >= 300),
  award('flyer', 500, (r) => r.longestAir >= 1.2),
  award('showman', 800, (r) => r.style >= 3000),
  award('fast', 400, (r) => r.topSpeed >= 160 / 3.6),
  award('wanderer', 800, (r) => r.open && r.metres >= 10_000),
  award('explorer', 1500, (_, { stats }) => STAGES.every((s) => stats.stages.includes(s.id))),
  award('allWeather', 1200, (_, { stats }) => WEATHER_IDS.every((w) => stats.weathers.includes(w))),
  award('collector', 1000, (_, { stats }) => CARS.every((c) => stats.cars.includes(c.id))),
  award('marathon', 1500, (_, { stats }) => stats.metres >= 100_000),
  award('cup', 1500, (_, { trophies }) => Object.values(trophies).includes(1)),
  award('champion', 3000, (_, { trophies }) => trophies.mondiale === 1),
] as const;

export type Award = (typeof AWARDS)[number];
export type AwardId = Award['id'];

/** Extras for the garage that only an award opens. */
export const PRIZES = [
  { award: 'flat', kind: 'rims', item: 'turbine' },
  { award: 'tripod', kind: 'rims', item: 'star' },
  { award: 'showman', kind: 'graphic', item: 'flames' },
  { award: 'dark', kind: 'graphic', item: 'bolt' },
  { award: 'ice', kind: 'graphic', item: 'peaks' },
] as const satisfies readonly { award: AwardId; kind: 'rims' | 'graphic'; item: RimStyle | Graphic }[];

export type Prize = (typeof PRIZES)[number];

export const prizeFor = (award: AwardId): Prize | null => PRIZES.find((p) => p.award === award) ?? null;

/** Whether a rim or graphic may be used. */
export const isOpen = (item: string, awards: readonly string[]): boolean => PRIZES.every((p) => p.item !== item || awards.includes(p.award));

const add = (list: readonly string[], item: string): readonly string[] => (list.includes(item) ? list : [...list, item]);

export function countRun(stats: Stats, run: RunFacts): Stats {
  const metres = stats.metres + run.metres;
  if (!run.finished) return { ...stats, metres };
  // Custom stages are endless in number and count for nothing here.
  const stages = run.custom ? stats.stages : add(stats.stages, run.stage);
  return { metres, stages, weathers: add(stats.weathers, run.weather), cars: add(stats.cars, run.car) };
}

/** Awards that this run has just completed. */
export function earned(all: Past, run: RunFacts): Award[] {
  return AWARDS.filter((a) => !all.awards.includes(a.id) && a.done(run, all));
}
