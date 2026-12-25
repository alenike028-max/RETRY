import { type Daily, dailyFor } from '../../server/daily';
import type { DamageState } from '../physics/damage';
import type { DrivingMode } from '../physics/assists';
import type { Profile } from '../state/profile';
import { stageById } from '../world/customStage';
import { OPEN_WORLD, type StageSpec, weatherOn } from '../world/stages';
import { WEATHER_IDS, type WeatherId } from '../world/weather';
import type { Duel } from '../online/duel';
import { bestKey } from './bestKey';
import { type CarId, type CarSetup, STOCK_SETUP } from './cars';
import { legsOf, outlookOf, rivalsOf } from './cup';
import { type Change, forecastFor } from './forecast';
import { arenaOf, ARENAS, heatRival, outcome, ROUNDS } from './knockout';
import type { RaceSetup } from '../online/party';
import type { Runner } from './remotes';
import { holdOf } from './legs';
import { GRID_PLAYER, type RivalPlan } from './rivals';
import { type LessonId, LESSONS } from './school';
import type { Compound } from './tyres';

/** Why the player is driving. */
export type GameEvent = { readonly kind: 'free' } | { readonly kind: 'daily'; readonly date: string } | { readonly kind: 'cup' } | { readonly kind: 'knockout' } | { readonly kind: 'school'; readonly lesson: LessonId } | { readonly kind: 'duel'; readonly duel: Duel } | { readonly kind: 'online'; readonly race: OnlineRace };

/** A live race that a lobby has started. */
export interface OnlineRace {
  readonly round: number;
  readonly luck: number;
  readonly setup: RaceSetup;
  readonly me: string;
  /** In the order of the starting grid. */
  readonly runners: readonly { readonly id: string; readonly name: string; readonly car: string }[];
}

export const FREE: GameEvent = { kind: 'free' };

/** Everything that decides how a run starts. The same plan gives the same run. */
export interface RunPlan {
  readonly event: GameEvent;
  readonly spec: StageSpec;
  readonly weather: WeatherId;
  readonly car: CarId;
  readonly setup: CarSetup;
  /** Set when the event decides it, or null for the player's choice. */
  readonly mode: DrivingMode | null;
  readonly luck: number;
  readonly damage: DamageState | undefined;
  /** Weather that arrives on the way. */
  readonly change: Change | null;
  readonly compound: Compound;
  /** Other cars on the road. */
  readonly rivals?: readonly RivalPlan[];
  /** Set when the start is not the usual one: extra seconds of red light, and the place on a grid. */
  readonly start?: { readonly hold: number; readonly place: number | null };
  /** Other players on the road. */
  readonly online?: { readonly solid: boolean; readonly place: number; readonly others: readonly (Runner & { readonly car: string })[] };
  /** Where records, checkpoint times, and ghosts are kept. */
  readonly key: string;
}

export interface Challenge extends Omit<Daily, 'stage' | 'weather' | 'car'> {
  readonly spec: StageSpec;
  readonly weather: WeatherId;
  readonly car: CarId;
}

/** The challenge of a day, in the game's own terms. */
export function challengeOf(date: string): Challenge {
  const { stage, weather, car, luck } = dailyFor(date);
  return { spec: stageById(stage), weather: weather as WeatherId, car: car as CarId, luck };
}

export function planRun(event: GameEvent, profile: Profile, random: () => number, outlook = 1): RunPlan {
  const draw = (): number => 1 + Math.floor(random() * 1e6);
  if (event.kind === 'daily') {
    const { spec, weather, car, luck } = challengeOf(event.date);
    // A standard car, so the challenge is about driving. The paint is the player's own.
    const setup = { ...profile.setups[car], levels: STOCK_SETUP.levels, chassis: STOCK_SETUP.chassis };
    return { event, spec, weather, car, setup, mode: 'arcade', luck, damage: undefined, change: null, compound: 'mixed', key: `daily:${event.date}` };
  }
  const lesson = event.kind === 'school' ? LESSONS.find((l) => l.id === event.lesson) : undefined;
  if (lesson) {
    const { spec } = lesson;
    return { event, spec, weather: spec.weather, car: profile.car, setup: profile.setups[profile.car], mode: lesson.mode ?? null, luck: 1, damage: undefined, change: null, compound: 'mixed', key: `school:${lesson.id}` };
  }
  if (event.kind === 'duel') {
    const { stage, weather, mode, luck, change, id } = event.duel;
    return { event, spec: stageById(stage), weather, car: profile.car, setup: profile.setups[profile.car], mode, luck, damage: undefined, change, compound: profile.compound, key: `duel:${id}` };
  }
  if (event.kind === 'online') {
    const { stage, weather, mode, driving } = event.race.setup;
    const spec = stageById(stage);
    const { me, runners, luck } = event.race;
    const place = Math.max(0, runners.findIndex((r) => r.id === me));
    const others = runners.map((r, i) => ({ ...r, place: i })).filter((r) => r.id !== me);
    return {
      event, spec, weather: weatherOn(spec, weather), car: profile.car, setup: profile.setups[profile.car], mode: driving, luck, damage: undefined, change: null, compound: profile.compound,
      online: { solid: mode === 'together', place, others }, key: bestKey(spec.id, weather),
    };
  }
  const { cup, knockout } = profile;
  const round = knockout && !outcome(knockout) ? ROUNDS[knockout.next] : undefined;
  if (event.kind === 'knockout' && knockout && round) {
    const spec = arenaOf(knockout);
    return {
      event, spec, weather: round.weather, car: knockout.car, setup: profile.setups[knockout.car], mode: null, luck: knockout.seed + knockout.next, damage: undefined,
      rivals: [heatRival(knockout)], change: null, compound: 'mixed', key: bestKey(spec === ARENAS[0] ? spec.id : `${spec.id}-${spec.seed}`, round.weather),
      ...(knockout.level && knockout.level !== 'rookie' && { start: { hold: holdOf(knockout.seed + knockout.next), place: null } }),
    };
  }
  const leg = event.kind === 'cup' && cup ? legsOf(cup)[cup.next] : undefined;
  if (cup && leg) {
    const spec = stageById(leg.stage);
    return {
      event, spec, weather: leg.weather, car: cup.car, setup: profile.setups[cup.car], mode: null, luck: cup.seed + cup.next * 31, damage: cup.damage, rivals: rivalsOf(cup),
      change: outlookOf(cup)?.change ?? null, compound: profile.compound,
      key: bestKey(spec.id, leg.weather, cup.changing),
      ...(leg.start && { start: { hold: holdOf(cup.seed + cup.next), place: leg.start === 'grid' ? GRID_PLAYER : null } }),
    };
  }
  const open = profile.stage === OPEN_WORLD.id;
  const spec = open ? { ...OPEN_WORLD, seed: draw() } : stageById(profile.stage);
  const chosen = profile.weather === 'random' ? (WEATHER_IDS[Math.floor(random() * WEATHER_IDS.length)] ?? 'sun') : profile.weather;
  const weather = weatherOn(spec, chosen);
  const changing = profile.changing && !open;
  return {
    event: FREE, spec, weather, car: profile.car, setup: profile.setups[profile.car], mode: null, luck: draw(), damage: undefined,
    change: changing ? forecastFor(spec, weather, outlook).change : null, compound: profile.compound, key: bestKey(profile.stage, weather, changing),
  };
}
