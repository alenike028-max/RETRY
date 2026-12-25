import type { CarId } from '../game/cars';
import type { DrivingMode } from '../physics/assists';
import type { WeatherId } from '../world/weather';

/** Which table of times: every stage has one for each weather and driving mode. */
export interface Board {
  readonly stage: string;
  readonly weather: WeatherId;
  readonly mode: DrivingMode;
}

/** A run that reached the finish. */
export interface FinishedRun extends Board {
  readonly car: CarId;
  readonly time: number;
  readonly splits: readonly number[];
}

export interface Driver {
  readonly name: string;
  /** Private code that proves whose times these are. */
  readonly id: string;
}

export interface Ranking {
  readonly entries: readonly { readonly name: string; readonly time: number; readonly car: string; readonly me: boolean }[];
  readonly rank: number | null;
  readonly total: number;
}

const ADDRESS = '/api/times';

/** The same rule as the server's, so that a mistake shows before anything is sent. */
export const isDriverName = (name: string): boolean => /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{1,15}$/u.test(name.trim());

/** The table, or null when the leaderboard cannot be reached. */
export const fetchRanking = ({ stage, weather, mode }: Board, id: string): Promise<Ranking | null> =>
  ask(`${ADDRESS}?${new URLSearchParams({ stage, weather, mode }).toString()}`, { headers: { 'x-driver': id } });

export const publishRun = (run: FinishedRun, { name, id }: Driver): Promise<Ranking | null> =>
  ask(ADDRESS, { method: 'POST', body: JSON.stringify({ ...run, name: name.trim(), driver: id }) });

async function ask(address: string, init: RequestInit): Promise<Ranking | null> {
  try {
    const response = await fetch(address, { ...init, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<Ranking>;
    return Array.isArray(data.entries) ? (data as Ranking) : null;
  } catch {
    return null;
  }
}
