import { beforeEach, describe, expect, it } from 'vitest';
import { handleAccount } from '../server/accounts';
import { type Database, memoryDatabase } from '../server/database';
import { handleFriends } from '../server/friends';
import { handleLobby } from '../server/lobby';

let db: Database;
let clock = 0;
beforeEach(() => {
  clock = 1_000_000;
  db = memoryDatabase(() => clock);
});

type Body = Record<string, unknown>;
interface Player {
  readonly id: string;
  readonly friends: (body?: object) => Promise<Body>;
  readonly lobby: (body: object | string) => Promise<Body>;
}

async function player(name: string): Promise<Player> {
  const joined = await handleAccount(new Request('https://retry.test/api/account', { method: 'POST', headers: { 'x-forwarded-for': name }, body: JSON.stringify({ action: 'register', email: `${name}@example.com`, password: 'una-frase-di-prova', name }) }), db);
  const cookie = joined.headers.get('set-cookie')?.split(';')[0] ?? '';
  const ask = (path: string, body?: object): Request => new Request(`https://retry.test/api/${path}`, { method: body ? 'POST' : 'GET', headers: { cookie }, ...(body && { body: JSON.stringify(body) }) });
  const read = async (answer: Promise<Response>): Promise<Body> => (await (await answer).json()) as Body;
  return {
    id: ((await joined.json()) as { id: string }).id,
    friends: (body) => read(handleFriends(ask('friends', body), db, () => clock)),
    lobby: (body) => read(typeof body === 'string' ? handleLobby(ask(`lobby?code=${body}`), db, () => clock) : handleLobby(ask('lobby', body), db, () => clock)),
  };
}

const befriend = async (a: Player, b: Player, name: string): Promise<void> => {
  await a.friends({ action: 'ask', name });
  await b.friends({ action: 'accept', id: a.id });
};

const SETUP = { stage: 'lupo', weather: 'rain', mode: 'together', driving: 'arcade' };

describe('friends', () => {
  it('need both sides to agree', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    expect(await a.friends({ action: 'ask', name: 'bruno' })).toMatchObject({ friends: [] });
    expect(await b.friends()).toMatchObject({ friends: [], asks: [{ id: a.id, name: 'Anna' }] });
    expect(await b.friends({ action: 'accept', id: a.id })).toMatchObject({ friends: [{ name: 'Anna', online: true }], asks: [] });
    expect(await a.friends()).toMatchObject({ friends: [{ id: b.id, name: 'Bruno' }] });
  });

  it('cannot be forced by accepting a request that was never made', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    await b.friends({ action: 'accept', id: a.id });
    expect(await a.friends()).toMatchObject({ friends: [] });
  });

  it('agree at once when both have asked', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    await a.friends({ action: 'ask', name: 'Bruno' });
    expect(await b.friends({ action: 'ask', name: 'Anna' })).toMatchObject({ friends: [{ name: 'Anna' }], asks: [] });
  });

  it('can be refused and removed', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    await a.friends({ action: 'ask', name: 'Bruno' });
    expect(await b.friends({ action: 'refuse', id: a.id })).toMatchObject({ asks: [], friends: [] });
    await befriend(a, b, 'Bruno');
    await b.friends({ action: 'remove', id: a.id });
    expect(await a.friends()).toMatchObject({ friends: [] });
  });

  it('explains why somebody cannot be asked', async () => {
    const a = await player('Anna');
    expect(await a.friends({ action: 'ask', name: 'Nessuno' })).toEqual({ error: 'unknown' });
    expect(await a.friends({ action: 'ask', name: 'Anna' })).toEqual({ error: 'yourself' });
  });

  it('show as away after a while', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    await befriend(a, b, 'Bruno');
    clock += 300_000;
    expect(await a.friends()).toMatchObject({ friends: [{ name: 'Bruno', online: false }] });
  });

  it('are only for players who are signed in', async () => {
    expect((await handleFriends(new Request('https://retry.test/api/friends'), db)).status).toBe(401);
    expect((await handleLobby(new Request('https://retry.test/api/lobby?code=AAAAA'), db)).status).toBe(401);
  });
});

describe('lobbies', () => {
  const open = async (host: Player): Promise<string> => String((await host.lobby({ action: 'create', car: 'yfour', setup: SETUP })).code);

  it('are entered with a code, and list everybody', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    const code = await open(a);
    expect(await b.lobby({ action: 'join', code: code.toLowerCase(), car: 'tr3' })).toMatchObject({ host: a.id, me: b.id, setup: SETUP, members: [{ name: 'Anna' }, { name: 'Bruno', car: 'tr3' }] });
    expect(await b.lobby({ action: 'join', code: 'ZZZZZ', car: 'tr3' })).toEqual({ error: 'gone' });
  });

  it('take six players and no more', async () => {
    const all = await Promise.all(['Uno', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette'].map(player));
    const [host, ...others] = all as [Player, ...Player[]];
    const code = await open(host);
    const answers = [];
    for (const p of others) answers.push(await p.lobby({ action: 'join', code, car: 'yfour' }));
    expect(answers.at(-1)).toEqual({ error: 'full' });
    expect(((await host.lobby(code)).members as unknown[]).length).toBe(6);
  });

  it('invite friends only', async () => {
    const [a, b, c] = [await player('Anna'), await player('Bruno'), await player('Carla')];
    await befriend(a, b, 'Bruno');
    const code = await open(a);
    await a.lobby({ action: 'invite', code, id: b.id });
    await a.lobby({ action: 'invite', code, id: c.id });
    expect(await b.friends()).toMatchObject({ invites: [{ code, name: 'Anna' }] });
    expect(await c.friends()).toMatchObject({ invites: [] });
    await b.lobby({ action: 'join', code, car: 'yfour' });
    expect(await b.friends()).toMatchObject({ invites: [] });
  });

  it('obey the host alone, and pass to the next player when the host leaves', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    const code = await open(a);
    clock += 10;
    await b.lobby({ action: 'join', code, car: 'yfour' });
    const other = { ...SETUP, stage: 'dune' };
    expect(await b.lobby({ action: 'setup', code, setup: other })).toEqual({ error: 'host' });
    expect(await a.lobby({ action: 'setup', code, setup: other })).toMatchObject({ setup: other });
    await a.lobby({ action: 'leave', code });
    expect(await b.lobby(code)).toMatchObject({ host: b.id, members: [{ name: 'Bruno' }] });
  });

  it('start together: everybody gets the same moment once all have loaded', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    const code = await open(a);
    clock += 10;
    await b.lobby({ action: 'join', code, car: 'yfour' });
    expect(await a.lobby({ action: 'start', code })).toEqual({ error: 'waiting' });
    await b.lobby({ action: 'ready', code, ready: true });
    const begun = await a.lobby({ action: 'start', code });
    expect(begun).toMatchObject({ start: { round: 1, runners: [a.id, b.id] }, go: null });
    expect(await a.lobby({ action: 'loaded', code, round: 1 })).toMatchObject({ go: null });
    const { go } = await b.lobby({ action: 'loaded', code, round: 1 });
    expect(go).toBeGreaterThan(clock + 4700);
    clock += 900;
    expect((await a.lobby(code)).go).toBe(go);
  });

  it('do not wait for ever for a player who never loads', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    const code = await open(a);
    await b.lobby({ action: 'join', code, car: 'yfour' });
    await b.lobby({ action: 'ready', code, ready: true });
    await a.lobby({ action: 'start', code });
    await a.lobby({ action: 'loaded', code, round: 1 });
    clock += 60_000;
    expect((await a.lobby(code)).go).toBeGreaterThan(clock);
  });

  it('collect the results, and are ready for another race', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    const code = await open(a);
    await b.lobby({ action: 'join', code, car: 'yfour' });
    await b.lobby({ action: 'ready', code, ready: true });
    await a.lobby({ action: 'start', code });
    await a.lobby({ action: 'result', code, round: 1, time: 151.2 });
    const after = await b.lobby({ action: 'result', code, round: 1, time: null });
    expect(after.members).toMatchObject([{ result: { round: 1, time: 151.2 } }, { result: { round: 1, time: null }, ready: false }]);
    await b.lobby({ action: 'ready', code, ready: true });
    expect(await a.lobby({ action: 'start', code })).toMatchObject({ start: { round: 2 }, go: null });
  });

  it('carry messages between two members, once', async () => {
    const [a, b, c] = [await player('Anna'), await player('Bruno'), await player('Carla')];
    const code = await open(a);
    await b.lobby({ action: 'join', code, car: 'yfour' });
    await a.lobby({ action: 'signal', code, to: b.id, data: 'offerta' });
    expect(await c.lobby({ action: 'signal', code, to: b.id, data: 'intruso' })).toEqual({ error: 'gone' });
    expect(await b.lobby(code)).toMatchObject({ signals: [{ from: a.id, data: 'offerta' }] });
    expect(await b.lobby(code)).toMatchObject({ signals: [] });
  });

  it('forget players who have disappeared', async () => {
    const [a, b] = [await player('Anna'), await player('Bruno')];
    const code = await open(a);
    await b.lobby({ action: 'join', code, car: 'yfour' });
    for (let i = 0; i < 5; i++) {
      clock += 60_000;
      await b.lobby(code);
    }
    expect(await b.lobby(code)).toMatchObject({ host: b.id, members: [{ name: 'Bruno' }] });
  });

  it('refuse a setup that makes no sense', async () => {
    const a = await player('Anna');
    for (const setup of [null, { ...SETUP, mode: 'x' }, { ...SETUP, stage: 7 }, { ...SETUP, stage: 'x'.repeat(200) }]) expect(await a.lobby({ action: 'create', car: 'yfour', setup })).toEqual({ error: 'invalid' });
  });
});
