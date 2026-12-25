import { type Daily, dailyFor } from '../../server/daily';
import type { DamageState } from '../physics/damage';
import type { DrivingMode } from '../physics/assists';
import type { Profile } from '../state/profile';
import { OPEN_WORLD, STAGES, type StageSpec, weatherOn } from '../world/stages';
import { WEATHER_IDS, type WeatherId } from '../world/weather';
import { bestKey } from './bestKey';
import { type CarId, type CarSetup, STOCK_SETUP } from './cars';
import { cupById } from './cup';

/** Why the player is driving. */
export type GameEvent = { readonly kind: 'free' } | { readonly kind: 'daily'; readonly date: string } | { readonly kind: 'cup' };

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
  return { spec: STAGES.find((s) => s.id === stage) ?? OPEN_WORLD, weather: weather as WeatherId, car: car as CarId, luck };
}

export function planRun(event: GameEvent, profile: Profile, random: () => number): RunPlan {
  const draw = (): number => 1 + Math.floor(random() * 1e6);
  if (event.kind === 'daily') {
    const { spec, weather, car, luck } = challengeOf(event.date);
    // A standard car, so the challenge is about driving. The paint is the player's own.
    const setup = { ...profile.setups[car], levels: STOCK_SETUP.levels };
    return { event, spec, weather, car, setup, mode: 'arcade', luck, damage: undefined, key: `daily:${event.date}` };
  }
  const { cup } = profile;
  const leg = event.kind === 'cup' && cup ? cupById(cup.id)?.stages[cup.next] : undefined;
  if (cup && leg) {
    const spec = STAGES.find((s) => s.id === leg.stage) ?? OPEN_WORLD;
    return {
      event, spec, weather: leg.weather, car: cup.car, setup: profile.setups[cup.car], mode: null, luck: cup.seed + cup.next * 31, damage: cup.damage,
      key: bestKey(spec.id, leg.weather),
    };
  }
  const open = profile.stage === OPEN_WORLD.id;
  const spec = open ? { ...OPEN_WORLD, seed: draw() } : (STAGES.find((s) => s.id === profile.stage) ?? OPEN_WORLD);
  const chosen = profile.weather === 'random' ? (WEATHER_IDS[Math.floor(random() * WEATHER_IDS.length)] ?? 'sun') : profile.weather;
  const weather = weatherOn(spec, chosen);
  return { event: FREE, spec, weather, car: profile.car, setup: profile.setups[profile.car], mode: null, luck: draw(), damage: undefined, key: bestKey(profile.stage, weather) };
}
