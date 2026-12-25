import { Damage, type DamageState, PART_IDS } from '../physics/damage';
import { seededRandom } from '../world/noise';
import { stageById } from '../world/customStage';
import { CARS, type CarId } from './cars';
import { type Forecast, forecastFor } from './forecast';
import { areLegs, drawLegs, isLevel, type Leg, type LevelId, RULES } from './legs';
import { parTime } from './pace';
import type { Mishap, RivalPlan } from './rivals';

export interface Cup {
  readonly id: string;
  readonly name: string;
  /** Driven by championships begun before the stages were drawn. Their number still counts. */
  readonly stages: readonly Leg[];
  /** Credits for the winner. */
  readonly prize: number;
  /** How close the best rival comes to a good driver's time. Lower is harder. */
  readonly pace: number;
}

export const CUPS: readonly Cup[] = [
  {
    id: 'appennino', name: 'Coppa Appennino', prize: 5000, pace: 1.12,
    stages: [{ stage: 'mulini', weather: 'sun' }, { stage: 'nero', weather: 'fog' }, { stage: 'mulini', weather: 'sunset' }],
  },
  {
    id: 'nord', name: 'Trofeo del Nord', prize: 9000, pace: 1.06,
    stages: [{ stage: 'bianco', weather: 'snow' }, { stage: 'foresta', weather: 'sun' }, { stage: 'nero', weather: 'rain' }, { stage: 'bianco', weather: 'night' }],
  },
  {
    id: 'mondiale', name: 'Mondiale RETRY', prize: 18000, pace: 1.01,
    stages: [
      { stage: 'lupo', weather: 'snow' }, { stage: 'dune', weather: 'wind' }, { stage: 'nero', weather: 'rain' },
      { stage: 'foresta', weather: 'sunset' }, { stage: 'bianco', weather: 'fog' }, { stage: 'mulini', weather: 'night' },
    ],
  },
];

/** Invented drivers, fastest first. */
export const RIVALS = ['E. Salonen', 'M. Ferrante', 'O. Lindqvist', 'C. Duval', 'R. Penhale', 'T. Okada', 'J. Bravo'];
/** Seconds added to the slowest rival's time after a retirement. */
const RETIRED = 60;
export const SERVICE_MINUTES = 20;
/** Seconds lost for each minute beyond the time allowed. */
const LATE = 10;
/** An engine can always be patched up to this much damage. */
const PATCHED = 0.6;

/** A cup being driven. */
export interface CupState {
  readonly id: string;
  readonly car: CarId;
  /** Decides the rivals' times and the accidents along the road. */
  readonly seed: number;
  /** Stage to drive next, from 0. Equals the number of stages once the cup is over. */
  readonly next: number;
  /** The player's time on each stage driven. */
  readonly times: readonly number[];
  readonly penalty: number;
  readonly retries: number;
  /** The next stage has been started, so starting again costs a retry. */
  readonly started: boolean;
  /** The car has been through the service park since the last stage. */
  readonly serviced: boolean;
  readonly damage: DamageState;
  /** The weather can turn during a stage. Cups begun before this existed do not have it. */
  readonly changing?: boolean;
  /** Rivals can make mistakes. Cups begun before this existed do not have it. */
  readonly mishaps?: boolean | undefined;
  /** Missing in cups begun before there were levels, which are as easy as the first one. */
  readonly level?: LevelId;
  /** The stages drawn for this entry. */
  readonly legs?: readonly Leg[];
}

export const cupById = (id: string): Cup | undefined => CUPS.find((c) => c.id === id);

export const legsOf = (state: CupState): readonly Leg[] => state.legs ?? cupById(state.id)?.stages ?? [];

const rulesOf = (state: CupState) => RULES[state.level ?? 'rookie'];

export const isOver = (state: CupState): boolean => state.next >= legsOf(state).length;

/** With a level, the stages are drawn from the seed. */
export function newCup(id: string, car: CarId, seed: number, level?: LevelId): CupState {
  return {
    id, car, seed, next: 0, times: [], penalty: 0, retries: RULES[level ?? 'rookie'].retries, started: false, serviced: true, damage: new Damage().save(), changing: true, mishaps: true,
    ...(level && { level, legs: drawLegs(id, cupById(id)?.stages.length ?? 3, level, seed) }),
  };
}

/** The forecast for a stage of the cup: the next one, unless another is given. */
export function outlookOf(state: CupState, stage = state.next): Forecast | null {
  const leg = legsOf(state)[stage];
  return state.changing && leg ? forecastFor(stageById(leg.stage), leg.weather, state.seed * 13 + stage) : null;
}

/** Call when the countdown ends. With no retries left, starting over counts as a retirement. */
export function startStage(state: CupState): CupState {
  if (!state.started) return { ...state, started: true };
  if (state.retries > 0) return { ...state, retries: state.retries - 1 };
  return finishStage(state, null, state.damage);
}

/** `time` is null after a retirement. */
export function finishStage(state: CupState, time: number | null, damage: DamageState): CupState {
  return { ...state, next: state.next + 1, times: [...state.times, time ?? retiredTime(state, state.next)], started: false, serviced: false, damage };
}

/** What goes wrong for a rival on a stage, or null. The same every time it is asked. */
export function mishapOf(state: CupState, rival: number, stage: number): Mishap | null {
  if (!state.mishaps) return null;
  const random = seededRandom(state.seed * 6007 + rival * 211 + stage * 29);
  random();
  const [luck, place, size] = [random(), random(), random()];
  if (luck < 0.05) return { kind: 'retired', at: 0.3 + place * 0.5, lost: 0 };
  if (luck < 0.13) return { kind: 'puncture', at: 0.3 + place * 0.2, lost: 18 + size * 12 };
  if (luck < 0.31) return { kind: 'wide', at: 0.3 + place * 0.5, lost: 5 + size * 7 };
  return null;
}

/** A driver who stops is given the slowest rival's time and more, then starts the next stage. */
function retiredTime(state: CupState, stage: number): number {
  return Math.max(...RIVALS.map((_, i) => cleanTime(state, i, stage))) + RETIRED;
}

function rivalTime(state: CupState, rival: number, stage: number): number {
  const mishap = mishapOf(state, rival, stage);
  return mishap?.kind === 'retired' ? retiredTime(state, stage) : cleanTime(state, rival, stage) + (mishap?.lost ?? 0);
}

/** A rival's time when nothing goes wrong. */
function cleanTime(state: CupState, rival: number, stage: number): number {
  const cup = cupById(state.id);
  const leg = legsOf(state)[stage];
  if (!cup || !leg) return 0;
  const { pace, step } = rulesOf(state);
  const random = seededRandom(state.seed * 7919 + rival * 131 + stage * 17);
  random();
  // Everybody has better and worse days.
  return parTime(stageById(leg.stage), leg.weather, outlookOf(state, stage)?.change) * (cup.pace + pace + rival * step + (random() - 0.5) * 0.05);
}

/** Rivals met on the road, by their place in `RIVALS`: slow ones ahead to catch, and the fastest one behind. */
const ON_ROAD = [[6, 7], [5, 14], [3, 24], [0, -9]] as const;
/** Rivals on a starting grid, from the first place to the last. */
const ON_GRID = [0, 1, 3, 5] as const;

/** The other cars on the stage about to be driven, with the times they have in the standings. */
export function rivalsOf(state: CupState): RivalPlan[] {
  const { firm } = rulesOf(state);
  const plan = (rival: number, head: number): RivalPlan => ({ name: RIVALS[rival] ?? '', time: cleanTime(state, rival, state.next), head, mishap: mishapOf(state, rival, state.next), ...(firm && { firm }) });
  if (legsOf(state)[state.next]?.start === 'grid') return ON_GRID.map((rival, grid) => ({ ...plan(rival, 0), grid }));
  return ON_ROAD.map(([rival, head]) => plan(rival, head));
}

export interface Standing {
  readonly name: string;
  readonly time: number;
  readonly me: boolean;
  /** What went wrong on the last stage driven. */
  readonly trouble: Mishap['kind'] | null;
}

/** Everyone's total so far, fastest first. */
export function standings(state: CupState): Standing[] {
  const total = (times: readonly number[]): number => times.reduce((a, b) => a + b, 0);
  const rivals = RIVALS.map((name, i) => ({
    name, me: false, time: total(state.times.map((_, stage) => rivalTime(state, i, stage))),
    trouble: state.next > 0 ? (mishapOf(state, i, state.next - 1)?.kind ?? null) : null,
  }));
  return [...rivals, { name: '', me: true, trouble: null, time: total(state.times) + state.penalty }].sort((a, b) => a.time - b.time);
}

export function prizeOf(cup: Cup, place: number, level: LevelId = 'rookie'): number {
  return Math.round((cup.prize * RULES[level].prize * ([1, 0.6, 0.4, 0.25, 0.18, 0.12, 0.08, 0.05][place - 1] ?? 0)) / 50) * 50;
}

export type JobId = 'engine' | 'suspension' | 'front' | 'rear' | 'sides';

export interface Job {
  readonly id: JobId;
  readonly minutes: number;
}

const FRONT = ['bumper_front', 'hood'] as const;
const REAR = ['bumper_rear', 'wing'] as const;
const SIDES = ['door_l', 'door_r'] as const;

/** What the mechanics could mend. New wheels are always fitted, at no cost. */
export function jobsFor({ engine, radiator = 0, lamps = [], panels, wheels, parts }: DamageState): Job[] {
  const broken = (ids: readonly (keyof typeof parts)[]): number => ids.reduce((sum, id) => sum + parts[id].level, 0);
  const wear: Readonly<Record<JobId, number>> = {
    engine: engine > 0.03 || radiator > 0.1 ? 4 + engine * 12 + radiator * 3 : 0,
    suspension: wheels.some((w) => w.level > 0.03) ? 2 + wheels.reduce((sum, w) => sum + w.level * 4, 0) : 0,
    front: panels.front + broken(FRONT) > 0.05 || lamps.some((l) => l >= 1) ? 2 + (panels.front + broken(FRONT)) * 3 : 0,
    rear: panels.rear + broken(REAR) > 0.05 ? 2 + (panels.rear + broken(REAR)) * 3 : 0,
    sides: panels.left + panels.right + broken(SIDES) > 0.05 ? 2 + (panels.left + panels.right + broken(SIDES)) * 2 : 0,
  };
  return (Object.entries(wear) as [JobId, number][]).filter(([, m]) => m > 0).map(([id, m]) => ({ id, minutes: Math.ceil(m) }));
}

export function lateness(damage: DamageState, chosen: readonly JobId[]): { minutes: number; penalty: number } {
  const minutes = jobsFor(damage).filter((j) => chosen.includes(j.id)).reduce((sum, j) => sum + j.minutes, 0);
  return { minutes, penalty: Math.max(0, minutes - SERVICE_MINUTES) * LATE };
}

/** Work that fits the time allowed. The parts that move the car come before its looks. */
export function bestJobs(damage: DamageState): JobId[] {
  let left = SERVICE_MINUTES;
  return jobsFor(damage).filter((j) => j.minutes <= left && (left -= j.minutes) >= 0).map((j) => j.id);
}

export function repair(state: CupState, chosen: readonly JobId[]): CupState {
  const { damage } = state;
  return { ...state, damage: mended(damage, chosen), penalty: state.penalty + lateness(damage, chosen).penalty, serviced: true };
}

/** The car after some of the work. */
export function mended(damage: DamageState, chosen: readonly JobId[]): DamageState {
  const has = (id: JobId): boolean => chosen.includes(id);
  const parts = new Set<string>([...(has('front') ? FRONT : []), ...(has('rear') ? REAR : []), ...(has('sides') ? SIDES : [])]);
  return {
    engine: has('engine') ? 0 : Math.min(damage.engine, PATCHED),
    radiator: has('engine') ? 0 : Math.min(damage.radiator ?? 0, PATCHED),
    lamps: has('front') ? [0, 0] : (damage.lamps ?? [0, 0]),
    panels: {
      front: has('front') ? 0 : damage.panels.front,
      rear: has('rear') ? 0 : damage.panels.rear,
      left: has('sides') ? 0 : damage.panels.left,
      right: has('sides') ? 0 : damage.panels.right,
    },
    // A new wheel on a bent arm: it holds, but the car pulls to one side.
    wheels: damage.wheels.map((w) => (has('suspension') ? { level: 0, attached: true, flat: false, toe: 0 } : { level: Math.min(w.level, 0.45), attached: true, flat: false, toe: w.toe })),
    parts: Object.fromEntries(PART_IDS.map((id) => [id, parts.has(id) ? { level: 0, state: 'fixed' } : damage.parts[id]])) as DamageState['parts'],
  };
}

/** Reads a saved cup. Anything that does not fit means there is none. */
export function parseCup(value: unknown): CupState | null {
  const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  try {
    const s = value as CupState;
    const cup = cupById(s.id);
    if (!cup || !CARS.some((c) => c.id === s.car)) return null;
    if (![s.seed, s.next, s.penalty, s.retries].every(isNumber) || !s.times.every(isNumber)) return null;
    if (s.legs !== undefined && (!areLegs(s.legs) || s.legs.length !== cup.stages.length)) return null;
    if (s.level !== undefined && !isLevel(s.level)) return null;
    if (s.next !== s.times.length || s.next > cup.stages.length) return null;
    const { engine, panels, wheels, parts } = s.damage;
    if (![engine, panels.front, panels.rear, panels.left, panels.right].every(isNumber) || wheels.length !== 4) return null;
    if (!wheels.every((w) => isNumber(w.level) && isNumber(w.toe)) || !PART_IDS.every((id) => isNumber(parts[id].level))) return null;
    const { id, car, seed, next, times, penalty, retries, started, serviced, damage } = s;
    return { id, car, seed, next, times, penalty, retries, started, serviced, damage, ...(s.changing === true && { changing: true }), ...(s.mishaps === true && { mishaps: true }), ...(s.level && { level: s.level }), ...(s.legs && { legs: s.legs }) };
  } catch {
    return null;
  }
}
