/** The challenge of the day, worked out from the date alone, so the game and the server agree without asking each other. */

export interface Daily {
  readonly stage: string;
  readonly weather: string;
  readonly car: string;
  /** Decides where accidents and animals are, so everyone meets the same ones. */
  readonly luck: number;
}

const DAY = 86_400_000;
const STAGES = ['mulini', 'dune', 'lupo', 'nero', 'bianco', 'foresta'] as const;
const WEATHERS = ['sun', 'night', 'rain', 'sunset', 'snow', 'wind', 'fog'] as const;
const CARS = ['yfour', 'hfour', 'tr3', 'rx20'] as const;

/** Calendar day at a moment, in universal time, like 2026-12-25. */
export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Milliseconds until the next challenge. */
export const untilNext = (now: number): number => DAY - (now % DAY);

export function dailyFor(date: string): Daily {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY);
  // Steps that share no factor with the list lengths go through every combination.
  const stage = STAGES[day % STAGES.length] ?? 'mulini';
  const weather = WEATHERS[(day * 3) % WEATHERS.length] ?? 'sun';
  const car = CARS[(day + Math.floor(day / STAGES.length)) % CARS.length] ?? 'yfour';
  // It never rains on the frozen lake.
  return { stage, weather: stage === 'bianco' && weather === 'rain' ? 'snow' : weather, car, luck: 1 + (day % 99991) };
}
