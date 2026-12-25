/** The online leaderboard: checks runs, keeps each driver's best, and lists the fastest. Runs on the server, so it imports nothing from the game. */
// The server runs this file as it is, so the ending is needed.
import { dailyFor, dayOf } from './daily.js';
import { CUSTOM, planOfId } from './stageCode.js';

export const LENGTHS: Readonly<Record<string, number>> = { mulini: 3000, lupo: 5000, bianco: 4000, dune: 3400, nero: 3200, foresta: 6200, lanterne: 4600, borgo: 5400 };
export const WEATHERS: readonly string[] = ['sun', 'sunset', 'rain', 'snow', 'fog', 'wind', 'night'];
export const CARS: readonly string[] = ['yfour', 'rx20', 'tr3', 'hfour', 'retry4'];
const MODES: readonly string[] = ['arcade', 'simcade'];

const SHOWN = 10;
/** No car averages this many metres per second from a standing start. */
const TOO_FAST = 55;
const SLOWEST = 3600;
/** Poses each second in a recording, and characters for each pose. */
const GHOST_RATE = 7.5;
const POSE_CHARS = (17 * 4) / 3;
/** Longest request, with room for the recording of a 15-minute run. */
export const LONGEST_REQUEST = 200_000;
/** Seconds that the tables of past challenges are kept. */
const WEEK = 8 * 86_400;
/** The same, for duels between friends. */
const MONTH = 30 * 86_400;
/** The same, for stages made by players. */
const SEASON = 90 * 86_400;
/** Runs accepted from one address each minute. */
export const PER_MINUTE = 20;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{1,15}$/u;
const DRIVER = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface Saved {
  readonly name: string;
  readonly car: string;
  /** Seconds. */
  readonly time: number;
}

export interface Standings {
  readonly rows: readonly (Saved & { readonly driver: string })[];
  /** Place of the driver who asks, from 1. */
  readonly rank: number | null;
  readonly total: number;
}

/** Recording of a leading run. */
export interface Ghost {
  readonly driver: string;
  readonly time: number;
  readonly data: string;
}

export interface Store {
  /** Keeps the run if it is this driver's best. The name always changes. */
  save(board: string, driver: string, run: Saved): Promise<void>;
  read(board: string, driver: string, count: number): Promise<Standings>;
  setGhost(board: string, ghost: Ghost): Promise<void>;
  ghost(board: string): Promise<Ghost | null>;
  /** Keeps a duel, as text, for a month. */
  setDuel(id: string, duel: string): Promise<void>;
  duel(id: string): Promise<string | null>;
  /** Counts a request, and returns how many this address has made in the last minute. */
  count(address: string): Promise<number>;
}

interface Run extends Saved {
  readonly board: string;
  readonly driver: string;
  readonly ghost: string | null;
}

/** Metres, or null when there is no such stage. */
const lengthOf = (stage: unknown): number | null => {
  if (typeof stage !== 'string') return null;
  return Object.hasOwn(LENGTHS, stage) ? (LENGTHS[stage] ?? null) : ((planOfId(stage)?.km ?? 0) * 1000 || null);
};

/** Seconds that a table is kept after the last run, or null for ever. */
const lifeOf = (board: string): number | null => (board.startsWith('daily:') ? WEEK : board.startsWith(CUSTOM) ? SEASON : null);

const isDay = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day));

/** Name of a table of times, or null if there is no such table. */
function boardOf(stage: unknown, weather: unknown, mode: unknown): string | null {
  const known = lengthOf(stage) !== null && WEATHERS.includes(String(weather)) && MODES.includes(String(mode));
  return known ? `${String(stage)}:${String(weather)}:${String(mode)}` : null;
}

/** Table of the challenge a run belongs to, or null when it does not keep to that challenge. */
function dailyBoard(r: Record<string, unknown>, now: number): string | null {
  const { daily } = r;
  // Yesterday's still counts: the run may have started before midnight.
  if (!isDay(daily) || (daily !== dayOf(now) && daily !== dayOf(now - 86_400_000))) return null;
  const { stage, weather, car } = dailyFor(daily);
  return r.stage === stage && r.weather === weather && r.car === car && r.mode === 'arcade' ? `daily:${daily}` : null;
}

/** Whether a recording is well formed and as long as the run. */
function isRecording(ghost: unknown, time: number): ghost is string {
  if (typeof ghost !== 'string' || ghost.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(ghost)) return false;
  return Math.abs(ghost.length / POSE_CHARS / GHOST_RATE - Math.min(time, 900)) < 2;
}

export function parseRun(text: string, now: number): Run | null {
  let r: Record<string, unknown>;
  try {
    r = Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const board = r.daily === undefined ? boardOf(r.stage, r.weather, r.mode) : dailyBoard(r, now);
  const name = typeof r.name === 'string' ? r.name.normalize('NFKC').trim().replace(/\s+/g, ' ') : '';
  const { time, car, driver, splits } = r;
  if (!board || !NAME.test(name) || typeof driver !== 'string' || !DRIVER.test(driver)) return null;
  if (typeof car !== 'string' || !CARS.includes(car)) return null;
  const least = (lengthOf(r.stage) ?? Infinity) / TOO_FAST;
  if (typeof time !== 'number' || !(time >= least && time <= SLOWEST)) return null;
  if (!Array.isArray(splits) || splits.length > 40) return null;
  const inOrder = splits.every((t, i) => typeof t === 'number' && t > (i === 0 ? 0 : Number(splits[i - 1])) && t <= time);
  if (!inOrder || (r.ghost !== undefined && !isRecording(r.ghost, time))) return null;
  return { board, name, driver, car, time, ghost: r.ghost ?? null };
}

/** The driver's code works like a password, so only its fingerprint is stored. */
export async function fingerprint(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes.subarray(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Times are kept in whole milliseconds. */
const sameTime = (a: number, b: number): boolean => Math.round(a * 1000) === Math.round(b * 1000);

export const reply = (body: object, status = 200): Response => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handle(request: Request, store: Store | null, now = Date.now()): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!store) return reply({ error: 'unavailable' }, 503);
  try {
    let board: string | null;
    let withGhost = false;
    let code = request.headers.get('x-driver') ?? '';
    if (request.method === 'POST') {
      const text = await request.text();
      const run = text.length < LONGEST_REQUEST ? parseRun(text, now) : null;
      if (!run) return reply({ error: 'invalid' }, 400);
      const address = request.headers.get('x-forwarded-for')?.split(',')[0] ?? '';
      if ((await store.count(await fingerprint(address))) > PER_MINUTE) return reply({ error: 'busy' }, 429);
      ({ board, driver: code } = run);
      const driver = await fingerprint(code);
      await store.save(board, driver, { name: run.name, car: run.car, time: run.time });
      if (run.ghost) {
        const [first] = (await store.read(board, driver, 1)).rows;
        if (first && first.driver === driver && sameTime(first.time, run.time)) await store.setGhost(board, { driver, time: run.time, data: run.ghost });
      }
    } else {
      const query = new URL(request.url).searchParams;
      const day = query.get('daily');
      board = day === null ? boardOf(query.get('stage'), query.get('weather'), query.get('mode')) : isDay(day) ? `daily:${day}` : null;
      withGhost = query.has('ghost');
      if (!board) return reply({ error: 'invalid' }, 400);
    }
    const me = await fingerprint(code);
    const { rows, rank, total } = await store.read(board, me, SHOWN);
    const answer = { entries: rows.map(({ driver, name, car, time }) => ({ name, time, car, me: driver === me })), rank, total };
    if (!withGhost) return reply(answer);
    const [first] = rows;
    const saved = first ? await store.ghost(board) : null;
    // A leader who sent no recording must not be shown with the one of somebody else.
    const fits = first && saved && saved.driver === first.driver && sameTime(saved.time, first.time);
    return reply({ ...answer, ghost: fits ? { name: first.name, time: first.time, car: first.car, data: saved.data } : null });
  } catch (error) {
    console.error('Leaderboard storage failed', error);
    return reply({ error: 'unavailable' }, 503);
  }
}

/** Keeps times in an Upstash Redis database, through its web address. */
export function redisStore(url: string, token: string, send: (url: string, init?: RequestInit) => Promise<Response> = fetch): Store {
  const ask = async (commands: (string | number)[][]): Promise<unknown[]> => {
    const response = await send(`${url}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(commands) });
    if (!response.ok) throw new Error(`Database answered ${String(response.status)}`);
    return ((await response.json()) as { result?: unknown; error?: string }[]).map(({ result, error }) => {
      if (error) throw new Error(error);
      return result;
    });
  };
  return {
    async save(board, driver, { name, car, time }) {
      // Whole milliseconds. LT keeps the lower of the two times, and CH tells whether it changed.
      const [changed] = await ask([['ZADD', `times:${board}`, 'LT', 'CH', Math.round(time * 1000), driver], ['HSET', 'names', driver, name]]);
      if (changed) await ask([['HSET', `cars:${board}`, driver, car]]);
      const life = lifeOf(board);
      if (life) await ask([['EXPIRE', `times:${board}`, life], ['EXPIRE', `cars:${board}`, life]]);
    },
    async setGhost(board, ghost) {
      const life = lifeOf(board);
      await ask([['SET', `ghost:${board}`, JSON.stringify(ghost), ...(life ? ['EX', life] : [])]]);
    },
    async ghost(board) {
      const [text] = await ask([['GET', `ghost:${board}`]]);
      return typeof text === 'string' ? (JSON.parse(text) as Ghost) : null;
    },
    async setDuel(id, duel) {
      await ask([['SET', `duel:${id}`, duel, 'EX', MONTH]]);
    },
    async duel(id) {
      const [text] = await ask([['GET', `duel:${id}`]]);
      return typeof text === 'string' ? text : null;
    },
    async read(board, driver, count) {
      const [list, rank, total] = await ask([
        ['ZRANGE', `times:${board}`, 0, count - 1, 'WITHSCORES'], ['ZRANK', `times:${board}`, driver], ['ZCARD', `times:${board}`],
      ]);
      const flat = (list ?? []) as (string | number)[];
      const drivers = flat.filter((_, i) => i % 2 === 0).map(String);
      const [names, cars] = drivers.length > 0 ? ((await ask([['HMGET', 'names', ...drivers], ['HMGET', `cars:${board}`, ...drivers]])) as (string | null)[][]) : [];
      const rows = drivers.map((id, i) => ({ driver: id, time: Number(flat[i * 2 + 1]) / 1000, name: names?.[i] ?? '?', car: cars?.[i] ?? '' }));
      return { rows, rank: typeof rank === 'number' ? rank + 1 : null, total: Number(total ?? 0) };
    },
    async count(address) {
      const key = `rate:${address}`;
      const [, made] = await ask([['SET', key, 0, 'EX', 60, 'NX'], ['INCR', key]]);
      return Number(made);
    },
  };
}

/** Times that last as long as the program, for tests and local play. */
export function memoryStore(): Store {
  const boards = new Map<string, Map<string, { car: string; time: number }>>();
  const names = new Map<string, string>();
  const counts = new Map<string, number>();
  const ghosts = new Map<string, Ghost>();
  const duels = new Map<string, string>();
  return {
    save(board, driver, { name, car, time }) {
      const times = boards.get(board) ?? new Map<string, { car: string; time: number }>();
      boards.set(board, times);
      names.set(driver, name);
      if (time < (times.get(driver)?.time ?? Infinity)) times.set(driver, { car, time });
      return Promise.resolve();
    },
    read(board, driver, count) {
      const all = [...(boards.get(board) ?? [])].map(([id, t]) => ({ driver: id, name: names.get(id) ?? '?', ...t })).sort((a, b) => a.time - b.time);
      const place = all.findIndex((r) => r.driver === driver);
      return Promise.resolve({ rows: all.slice(0, count), rank: place < 0 ? null : place + 1, total: all.length });
    },
    setGhost(board, ghost) {
      ghosts.set(board, ghost);
      return Promise.resolve();
    },
    setDuel(id, duel) {
      duels.set(id, duel);
      return Promise.resolve();
    },
    duel: (id) => Promise.resolve(duels.get(id) ?? null),
    ghost: (board) => Promise.resolve(ghosts.get(board) ?? null),
    count(address) {
      const made = (counts.get(address) ?? 0) + 1;
      counts.set(address, made);
      return Promise.resolve(made);
    },
  };
}
