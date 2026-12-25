import type { CarId } from '../game/cars';
import type { Change } from '../game/forecast';
import type { DrivingMode } from '../physics/assists';
import type { WeatherId } from '../world/weather';
import type { Driver, FinishedRun } from './leaderboard';

/** A run sent by a friend, to be beaten on the same stage under the same conditions. */
export interface Duel {
  readonly id: string;
  readonly name: string;
  readonly stage: string;
  readonly weather: WeatherId;
  readonly mode: DrivingMode;
  readonly car: CarId;
  readonly time: number;
  readonly luck: number;
  readonly change: Change | null;
  readonly ghost: string;
}

const ADDRESS = '/api/duel';
/** Name of the duel's code in a link to the game. */
const PARAMETER = 'duello';

export const linkTo = (id: string, origin: string): string => `${origin}/?${PARAMETER}=${id}`;
export const duelIn = (address: string): string | null => new URL(address).searchParams.get(PARAMETER);

/** The code of a new duel, or null when it could not be sent. */
export async function sendDuel(run: FinishedRun, { name, id }: Driver): Promise<string | null> {
  const { stage, weather, mode, car, time, splits, ghost, luck, change } = run;
  const answer = await ask(ADDRESS, { method: 'POST', body: JSON.stringify({ stage, weather, mode, car, time, splits, ghost, luck, change, name: name.trim(), driver: id }) });
  return typeof answer?.id === 'string' ? answer.id : null;
}

/** The duel behind a link, or null when it is gone or cannot be reached. */
export async function fetchDuel(id: string): Promise<Duel | null> {
  const answer = await ask(`${ADDRESS}?${new URLSearchParams({ id }).toString()}`, {});
  return typeof answer?.ghost === 'string' ? (answer as unknown as Duel) : null;
}

async function ask(address: string, init: RequestInit): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(address, { ...init, signal: AbortSignal.timeout(8000) });
    return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
