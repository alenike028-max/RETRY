/** Lobbies: up to six players who race the same stage at the same moment. Runs on the server. */
import { randomInt } from 'node:crypto';
// The server runs this file as it is, so the endings are needed.
import { type Account, bodyOf, isForeign, whoIs } from './accounts.js';
import type { Database } from './database.js';
import { isFriend } from './friends.js';
import { reply } from './leaderboard.js';

export const SEATS = 6;
/** Seconds that a lobby lasts after the last sign of life. */
const LIFE = 7200;
/** Milliseconds of silence after which a player is gone. Browsers let hidden pages speak only once a minute. */
const SILENCE = 150_000;
/** Milliseconds that the others wait for a player who is still loading. */
const PATIENCE = 45_000;
/** Milliseconds between the last player ready and the go signal: the countdown, and time for everybody to hear of it. */
const LEAD = 7000;
const INVITE = 600;
/** No letters or digits that look alike. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LONGEST_SIGNAL = 16_000;
const ACTIONS_PER_MINUTE = 200;

interface Setup {
  readonly stage: string;
  readonly weather: string;
  /** Against the clock, or all on the road at once. */
  readonly mode: 'time' | 'together';
  readonly driving: 'arcade' | 'simcade';
}

interface Member {
  readonly name: string;
  readonly car: string;
  readonly joined: number;
  readonly seen: number;
  /** Rounds that the player is ready for, has loaded, and has finished. */
  readonly ready: number;
  readonly loaded: number;
  readonly result: { readonly round: number; readonly time: number | null } | null;
}

interface Start {
  readonly round: number;
  readonly luck: number;
  readonly at: number;
  readonly runners: readonly string[];
}

const keys = {
  setup: (code: string) => `lobby:${code}`,
  members: (code: string) => `lobby:${code}:members`,
  start: (code: string) => `lobby:${code}:start`,
  go: (code: string, round: number) => `lobby:${code}:go:${String(round)}`,
  signals: (code: string, id: string) => `signal:${code}:${id}`,
};

const word = (value: unknown, longest = 40): value is string => typeof value === 'string' && value.length > 0 && value.length <= longest && /^[\w:.-]+$/.test(value);

function setupOf(value: unknown): Setup | null {
  const { stage, weather, mode, driving } = Object(value) as Record<string, unknown>;
  if (!word(stage, 120) || !word(weather)) return null;
  return (mode === 'time' || mode === 'together') && (driving === 'arcade' || driving === 'simcade') ? { stage, weather, mode, driving } : null;
}

const parse = <T>(text: string | null): T | null => (text ? (JSON.parse(text) as T) : null);

class Lobby {
  private constructor(
    private readonly db: Database,
    readonly code: string,
    private readonly now: number,
    readonly setup: Setup,
    readonly members: Map<string, Member>,
    readonly start: Start | null,
  ) {}

  /** Members in the order they came. The first is the host. */
  static async open(db: Database, code: string, now: number): Promise<Lobby | null> {
    const [[setup = null, start = null], table] = await Promise.all([db.many([keys.setup(code), keys.start(code)]), db.fields(keys.members(code))]);
    if (!setup) return null;
    const all = Object.entries(table).map(([id, text]) => [id, JSON.parse(text) as Member] as const);
    const gone = all.filter(([, m]) => now - m.seen > SILENCE);
    for (const [id] of gone) await db.removeField(keys.members(code), id);
    const here = all.filter((m) => !gone.includes(m)).sort(([a, x], [b, y]) => x.joined - y.joined || a.localeCompare(b));
    return new Lobby(db, code, now, JSON.parse(setup) as Setup, new Map(here), parse<Start>(start));
  }

  get host(): string {
    return [...this.members.keys()][0] ?? '';
  }

  get round(): number {
    return this.start?.round ?? 0;
  }

  async write(id: string, change: Partial<Member>): Promise<void> {
    const old = this.members.get(id);
    if (!old) return;
    const member = { ...old, ...change, seen: this.now };
    this.members.set(id, member);
    await this.db.setField(keys.members(this.code), id, JSON.stringify(member), LIFE);
  }

  /** The moment of the go signal, decided once by the first who sees that everybody can start. */
  private async go(): Promise<number | null> {
    const { start, db, code, now } = this;
    if (!start) return null;
    const key = keys.go(code, start.round);
    const known = await db.get(key);
    if (known) return Number(known);
    const waiting = start.runners.some((id) => (this.members.get(id)?.loaded ?? Infinity) < start.round);
    if (waiting && now - start.at < PATIENCE) return null;
    await db.claim(key, String(now + LEAD), LIFE);
    return Number(await db.get(key));
  }

  async show(me: string): Promise<Response> {
    const signals = await this.db.take(keys.signals(this.code, me));
    return reply({
      code: this.code, now: this.now, me, host: this.host, setup: this.setup,
      members: [...this.members].map(([id, m]) => ({ id, name: m.name, car: m.car, ready: m.ready > this.round, result: m.result })),
      start: this.start && { round: this.start.round, luck: this.start.luck, runners: this.start.runners },
      go: await this.go(),
      signals: signals.map((s) => JSON.parse(s) as unknown),
    });
  }
}

const no = (error: string, status = 400): Response => reply({ error }, status);

async function enter(db: Database, me: Account, code: string, car: string, now: number): Promise<Response> {
  const lobby = await Lobby.open(db, code, now);
  if (!lobby) return no('gone', 404);
  if (!lobby.members.has(me.id)) {
    const member: Member = { name: me.name, car, joined: Math.max(now, 1 + Math.max(0, ...[...lobby.members.values()].map((m) => m.joined))), seen: now, ready: 0, loaded: 0, result: null };
    await db.setField(keys.members(code), me.id, JSON.stringify(member), LIFE);
  }
  // Two players may have taken the last seat at the same moment, so count again.
  const after = await Lobby.open(db, code, now);
  if (!after) return no('gone', 404);
  if ([...after.members.keys()].indexOf(me.id) >= SEATS) {
    await db.removeField(keys.members(code), me.id);
    return no('full', 409);
  }
  await db.removeField(`invites:${me.id}`, code);
  await after.write(me.id, { car, name: me.name });
  return after.show(me.id);
}

async function create(db: Database, me: Account, car: string, setup: Setup, now: number): Promise<Response> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    if (await db.claim(keys.setup(code), JSON.stringify(setup), LIFE)) return enter(db, me, code, car, now);
  }
  return no('busy', 503);
}

async function act(db: Database, me: Account, lobby: Lobby, r: Record<string, unknown>, now: number): Promise<Response> {
  const { code, round } = lobby;
  const isHost = lobby.host === me.id;
  const id = typeof r.id === 'string' ? r.id : '';
  switch (r.action) {
    case 'leave':
      await db.removeField(keys.members(code), me.id);
      return reply({});
    case 'car':
      if (!word(r.car)) return no('invalid');
      await lobby.write(me.id, { car: r.car });
      break;
    case 'ready':
      await lobby.write(me.id, { ready: r.ready === true ? round + 1 : 0 });
      break;
    case 'loaded':
      if (r.round === round) await lobby.write(me.id, { loaded: round });
      break;
    case 'result': {
      const time = typeof r.time === 'number' && Number.isFinite(r.time) && r.time > 0 ? r.time : null;
      if (r.round === round && lobby.start?.runners.includes(me.id)) await lobby.write(me.id, { result: { round, time } });
      break;
    }
    case 'setup': {
      const setup = setupOf(r.setup);
      if (!isHost) return no('host', 403);
      if (!setup) return no('invalid');
      await db.set(keys.setup(code), JSON.stringify(setup), LIFE);
      await lobby.write(me.id, {});
      return (await Lobby.open(db, code, now))?.show(me.id) ?? no('gone', 404);
    }
    case 'start': {
      if (!isHost) return no('host', 403);
      const others = [...lobby.members].filter(([other]) => other !== me.id);
      if (others.length === 0 || others.some(([, m]) => m.ready <= round)) return no('waiting', 409);
      const start: Start = { round: round + 1, luck: randomInt(1, 1_000_000), at: now, runners: [...lobby.members.keys()].slice(0, SEATS) };
      await db.set(keys.start(code), JSON.stringify(start), LIFE);
      // The settings must last as long as the race.
      await db.set(keys.setup(code), JSON.stringify(lobby.setup), LIFE);
      await lobby.write(me.id, {});
      return (await Lobby.open(db, code, now))?.show(me.id) ?? no('gone', 404);
    }
    case 'invite':
      if (await isFriend(db, me.id, id)) await db.setField(`invites:${id}`, code, JSON.stringify({ name: me.name, until: now + INVITE * 1000 }), INVITE);
      break;
    case 'signal':
      if (typeof r.data !== 'string' || r.data.length > LONGEST_SIGNAL || typeof r.to !== 'string') return no('invalid');
      if (lobby.members.has(r.to)) await db.push(keys.signals(code, r.to), JSON.stringify({ from: me.id, data: r.data }), 60);
      return reply({});
    default:
      return no('invalid');
  }
  return lobby.show(me.id);
}

const clean = (code: unknown): string => (typeof code === 'string' ? code.trim().toUpperCase().slice(0, 8) : '');

export async function handleLobby(request: Request, db: Database | null, now: () => number = Date.now): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return no('method', 405);
  if (!db) return no('unavailable', 503);
  if (isForeign(request)) return no('foreign', 403);
  try {
    const me = await whoIs(request, db);
    if (!me) return no('signedOut', 401);
    const r = request.method === 'POST' ? await bodyOf(request, LONGEST_SIGNAL * 2) : { code: new URL(request.url).searchParams.get('code') };
    if (request.method === 'POST' && (await db.count(`lobbies:${me.id}`, 60)) > ACTIONS_PER_MINUTE) return no('busy', 429);
    if ('action' in r && r.action === 'create') {
      const setup = setupOf(r.setup);
      return setup && word(r.car) ? await create(db, me, r.car, setup, now()) : no('invalid');
    }
    const code = clean(r.code);
    if ('action' in r && r.action === 'join') return word(r.car) ? await enter(db, me, code, r.car, now()) : no('invalid');
    const lobby = await Lobby.open(db, code, now());
    if (!lobby?.members.has(me.id)) return no('gone', 404);
    if (request.method === 'POST') return await act(db, me, lobby, r, now());
    await lobby.write(me.id, {});
    return await lobby.show(me.id);
  } catch (error) {
    console.error('Lobby storage failed', error);
    return no('unavailable', 503);
  }
}
