/** Challenges between friends: keeps one run under a short code, so whoever has the link can race its ghost. */
// The server runs this file as it is, so the ending is needed.
import { fingerprint, LONGEST_REQUEST, parseRun, PER_MINUTE, reply, type Store, WEATHERS } from './leaderboard.js';

/** Letters and digits that cannot be mistaken for each other. */
const LETTERS = '23456789abcdefghjkmnpqrstuvwxyz';
const ID = /^[2-9a-hjkmnp-z]{10}$/;

export interface Duel {
  readonly id: string;
  readonly name: string;
  readonly stage: string;
  readonly weather: string;
  readonly mode: string;
  readonly car: string;
  readonly time: number;
  /** Decides where accidents and animals are. */
  readonly luck: number;
  /** Weather that arrives on the way, from a fraction of the stage onwards. */
  readonly change: { readonly to: string; readonly at: number } | null;
  readonly ghost: string;
}

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => LETTERS[b % LETTERS.length]).join('');

function parseDuel(text: string, now: number): Duel | null {
  const run = parseRun(text, now);
  if (!run?.ghost) return null;
  const { stage, weather, mode, luck, change, daily } = JSON.parse(text) as Record<string, unknown>;
  if (daily !== undefined || typeof luck !== 'number' || !Number.isInteger(luck) || luck < 0 || luck > 1e9) return null;
  let turn: Duel['change'] = null;
  if (change !== null && change !== undefined) {
    const { to, at } = Object(change) as { to?: unknown; at?: unknown };
    if (typeof to !== 'string' || !WEATHERS.includes(to) || to === weather || typeof at !== 'number' || !(at > 0 && at < 1)) return null;
    turn = { to, at };
  }
  return { id: newId(), name: run.name, stage: String(stage), weather: String(weather), mode: String(mode), car: run.car, time: run.time, luck, change: turn, ghost: run.ghost };
}

export async function handleDuel(request: Request, store: Store | null, now = Date.now()): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!store) return reply({ error: 'unavailable' }, 503);
  try {
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id') ?? '';
      const saved = ID.test(id) ? await store.duel(id) : null;
      return saved ? reply(JSON.parse(saved) as Duel) : reply({ error: 'missing' }, 404);
    }
    const text = await request.text();
    const duel = text.length < LONGEST_REQUEST ? parseDuel(text, now) : null;
    if (!duel) return reply({ error: 'invalid' }, 400);
    const address = request.headers.get('x-forwarded-for')?.split(',')[0] ?? '';
    if ((await store.count(await fingerprint(address))) > PER_MINUTE) return reply({ error: 'busy' }, 429);
    await store.setDuel(duel.id, JSON.stringify(duel));
    return reply({ id: duel.id });
  } catch (error) {
    console.error('Duel storage failed', error);
    return reply({ error: 'unavailable' }, 503);
  }
}
