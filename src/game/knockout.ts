import { seededRandom } from '../world/noise';
import { LANE } from '../world/route';
import { type StageSpec, weatherOn } from '../world/stages';
import type { WeatherId } from '../world/weather';
import { CARS, type CarId } from './cars';
import { RIVALS } from './cup';
import { isLevel, type LevelId, RULES } from './legs';
import { parTime } from './pace';
import type { RivalPlan } from './rivals';

/** Two cars side by side in a small stadium. Only used by the knock-out. */
export const ARENA: StageSpec = {
  id: 'arena', name: 'Arena dei Fari', location: 'Torino, Italia', length: 1200, seed: 18, biome: 'forest',
  surfaces: [[0, 'asphalt'], [0.4, 'gravel'], [0.75, 'asphalt']], features: ['narrow', 'jump', 'narrow', 'crest'], twist: 0.6, hills: 0.12, halfWidth: 7,
  weather: 'night', calm: true, arena: true,
};

/** Every place that the knock-out visits. The first is the only one in events begun before there were levels. */
export const ARENAS: readonly StageSpec[] = [
  ARENA,
  {
    ...ARENA, name: 'Catino delle Dune', location: 'Merzouga, Marocco', length: 1300, seed: 3, biome: 'desert', weather: 'sun',
    surfaces: [[0, 'sand'], [0.45, 'gravel'], [0.75, 'sand']], features: ['jump', 'narrow', 'crest', 'jump'], twist: 0.45,
  },
  {
    ...ARENA, name: 'Stadio del Ghiaccio', location: 'Rovaniemi, Finlandia', length: 1100, seed: 7, biome: 'nordic', weather: 'snow', frozen: true,
    surfaces: [[0, 'snow']], features: ['narrow', 'crest', 'narrow'], twist: 0.5,
  },
  {
    ...ARENA, name: 'Conca delle Cime', location: 'Dolomiti, Italia', length: 1400, seed: 29, biome: 'alpine', weather: 'sunset',
    surfaces: [[0, 'asphalt'], [0.7, 'gravel']], features: ['narrow', 'crest', 'narrow', 'jump'], twist: 0.8,
  },
  {
    ...ARENA, name: 'Fossa del Drago', location: 'Galles, Regno Unito', length: 1000, seed: 41, biome: 'moor', weather: 'rain',
    surfaces: [[0, 'mud'], [0.4, 'gravel'], [0.7, 'mud']], features: ['jump', 'narrow', 'jump'], twist: 0.55,
  },
  {
    ...ARENA, name: 'Anello delle Lanterne', location: 'Langhe, Italia', length: 1200, seed: 64, biome: 'forest', weather: 'night',
    surfaces: [[0, 'gravel'], [0.5, 'asphalt']], features: ['narrow', 'jump', 'crest', 'narrow'], twist: 0.7,
  },
  {
    ...ARENA, name: 'Pista delle Betulle', location: 'Jyväskylä, Finlandia', length: 1500, seed: 77, biome: 'nordic', weather: 'sun',
    surfaces: [[0, 'gravel']], features: ['jump', 'narrow', 'jump', 'crest', 'jump'], twist: 0.35,
  },
  {
    ...ARENA, name: 'Cava Rossa', location: 'Ouarzazate, Marocco', length: 1100, seed: 90, biome: 'desert', weather: 'sunset',
    surfaces: [[0, 'gravel'], [0.35, 'sand'], [0.6, 'gravel']], features: ['crest', 'narrow', 'jump', 'narrow'], twist: 0.75,
  },
];

const SKIES: Readonly<Record<StageSpec['biome'], readonly WeatherId[]>> = {
  forest: ['sun', 'sunset', 'night', 'rain'],
  desert: ['sun', 'wind', 'sunset', 'night'],
  nordic: ['sun', 'fog', 'night', 'sunset'],
  alpine: ['sun', 'sunset', 'snow', 'fog'],
  moor: ['rain', 'fog', 'rain', 'sunset'],
};

/** What the arena keeps of the usual damage: its walls are always a metre away. */
export const ARENA_DAMAGE = 0.35;

/** `pace` compares the fastest rival with a good driver's time. Lower is harder. */
export const ROUNDS: readonly { readonly id: 'quarter' | 'semi' | 'final'; readonly weather: WeatherId; readonly pace: number }[] = [
  { id: 'quarter', weather: 'sun', pace: 1.1 },
  { id: 'semi', weather: 'sunset', pace: 1.04 },
  { id: 'final', weather: 'night', pace: 0.98 },
];
/** Credits for winning no heat, one, two, or all three. */
export const PRIZES = [300, 1000, 2500, 6000] as const;
/** Final place when stopped in each round. */
const PLACES = [5, 3, 2] as const;
/** How much slower each rival is than the one before. */
const STEP = 0.006;
const LUCK = 0.015;
/** The first opponent is one of the slowest. */
const EASY = 4;

export interface KnockoutState {
  readonly car: CarId;
  readonly seed: number;
  /** Round to drive, from 0. Equals the number of rounds after winning the final. */
  readonly next: number;
  /** The player has lost a heat. */
  readonly out: boolean;
  /** The player's times, null for a heat not finished. */
  readonly times: readonly (number | null)[];
  /** The opponents' times in the same heats. A collision can change them. */
  readonly against: readonly number[];
  readonly started: boolean;
  readonly retries: number;
  /** Missing in events begun before there were levels: easy, and always in the first arena. */
  readonly level?: LevelId;
}

/** A driver's name, or the player. */
export type Entrant = string;
const ME: Entrant = 'me';

export interface Heat {
  /** Null while it is not known who will drive. */
  readonly drivers: readonly [Entrant | null, Entrant | null];
  /** Seconds. Null before the heat, or when the driver did not finish. */
  readonly times: readonly [number | null, number | null];
  readonly winner: Entrant | null;
}

export const newKnockout = (car: CarId, seed: number, level?: LevelId): KnockoutState => ({ car, seed, next: 0, out: false, times: [], against: [], started: false, retries: level ? Math.min(1, RULES[level].retries) : 1, ...(level && { level }) });

type Entry = Pick<KnockoutState, 'seed' | 'level'>;

/** Where a round is driven, and in what weather. No place comes twice. */
export function heatAt({ seed, level }: Entry, round: number): { readonly spec: StageSpec; readonly weather: WeatherId } {
  if (!level) return { spec: ARENA, weather: ROUNDS[round]?.weather ?? 'night' };
  const random = seededRandom(seed * 2237 + 5);
  random();
  const left = [...ARENAS];
  let spec = ARENA;
  let luck = 0;
  for (let i = 0; i <= round; i++) {
    spec = left.splice(Math.floor(random() * left.length), 1)[0] ?? ARENA;
    luck = random();
  }
  const skies = [...SKIES[spec.biome], spec.weather];
  return { spec, weather: weatherOn(spec, skies[Math.floor(luck * skies.length)] ?? spec.weather) };
}

/** The arena of the next heat. */
export const arenaOf = (state: KnockoutState): StageSpec => heatAt(state, state.next).spec;

export const knockoutPrize = (won: number, level: LevelId = 'rookie'): number => Math.round((PRIZES[won] ?? 0) * RULES[level].prize);

/** Place and prize once the event is over for the player, or null. */
export function outcome({ next, out, level }: KnockoutState): { readonly place: number; readonly prize: number } | null {
  if (!out && next < ROUNDS.length) return null;
  return { place: out ? (PLACES[next] ?? 1) : 1, prize: knockoutPrize(next, level) };
}

/** Call when a heat begins. Starting it again uses the only retry; after that it counts as lost. */
export function startHeat(state: KnockoutState): KnockoutState {
  if (!state.started) return { ...state, started: true };
  if (state.retries > 0) return { ...state, retries: state.retries - 1 };
  return finishHeat(state, null);
}

/** `time` is null when the player did not reach the finish. `against` is the opponent's time. */
export function finishHeat(state: KnockoutState, time: number | null, against = opponentTime(state)): KnockoutState {
  const won = time !== null && time < against;
  return { ...state, times: [...state.times, time], against: [...state.against, against], started: false, next: state.next + (won ? 1 : 0), out: !won };
}

/** The eight drivers, in the order of the bracket. The player comes first. */
function draw(seed: number): Entrant[] {
  const random = seededRandom(seed * 4099 + 7);
  random();
  const others = [...RIVALS];
  const [first = ''] = others.splice(EASY + Math.floor(random() * (others.length - EASY)), 1);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [others[i], others[j]] = [others[j] ?? '', others[i] ?? ''];
  }
  return [ME, first, ...others];
}

function rivalTime(entry: Entry, round: number, name: Entrant): number {
  const { seed, level = 'rookie' } = entry;
  const rules = ROUNDS[round];
  const rival = RIVALS.indexOf(name);
  if (!rules) return 0;
  const random = seededRandom(seed * 7919 + rival * 131 + round * 17);
  random();
  const { spec, weather } = heatAt(entry, round);
  return parTime(spec, weather) * (rules.pace + RULES[level].pace + rival * STEP + random() * LUCK);
}

/** Every heat of the three rounds, as far as they have been driven. */
export function bracket(state: KnockoutState): Heat[][] {
  let left: (Entrant | null)[] = draw(state.seed);
  return ROUNDS.map((_, round) => {
    // Without the player, the others drive on to the end.
    const driven = round < state.times.length || state.out;
    const heats: Heat[] = [];
    for (let i = 0; i < left.length; i += 2) {
      const drivers = [left[i] ?? null, left[i + 1] ?? null] as const;
      const mine = drivers.includes(ME);
      const [a, b] = drivers.map((d) => (!driven || d === null ? null : d === ME ? (state.times[round] ?? null) : mine ? (state.against[round] ?? null) : rivalTime(state, round, d)));
      heats.push({ drivers, times: [a ?? null, b ?? null], winner: driven ? ((a ?? Infinity) < (b ?? Infinity) ? drivers[0] : drivers[1]) : null });
    }
    left = heats.map((h) => h.winner);
    return heats;
  });
}

/** First, second, and third of a knock-out that is over. */
export function finalists(state: KnockoutState): Entrant[] {
  const [, semis = [], [final] = []] = bracket(state);
  const beaten = ({ drivers, winner }: Heat): Entrant | null => drivers.find((d) => d !== winner) ?? null;
  const third = [...semis].sort((a, b) => Math.max(a.times[0] ?? 999, a.times[1] ?? 999) - Math.max(b.times[0] ?? 999, b.times[1] ?? 999))[0];
  return [final?.winner, final && beaten(final), third && beaten(third)].filter((d): d is Entrant => typeof d === 'string');
}

/** Who drives against the player in the next heat, or in the one that put them out. */
export const opponentOf = (state: KnockoutState): string => bracket(state)[Math.min(state.next, ROUNDS.length - 1)]?.[0]?.drivers[1] ?? '';

export const opponentTime = (state: KnockoutState): number => rivalTime(state, state.next, opponentOf(state));

export const heatRival = (state: KnockoutState): RivalPlan => ({ name: opponentOf(state), time: opponentTime(state), head: 0, lane: LANE });

export function parseKnockout(value: unknown): KnockoutState | null {
  const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  try {
    const { car, seed, next, out, times, against, started, retries, level } = value as KnockoutState;
    if (level !== undefined && !isLevel(level)) return null;
    if (!CARS.some((c) => c.id === car) || ![seed, next, retries].every(isNumber) || typeof out !== 'boolean') return null;
    if (!times.every((t) => t === null || isNumber(t)) || !against.every(isNumber) || against.length !== times.length || times.length !== next + (out ? 1 : 0) || next > ROUNDS.length) return null;
    return { car, seed, next, out, times, against, started: started === true, retries, ...(level && { level }) };
  } catch {
    return null;
  }
}
