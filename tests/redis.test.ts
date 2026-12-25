import { beforeEach, describe, expect, it } from 'vitest';
import { handleAccount } from '../server/accounts';
import { type Database, memoryDatabase, redisDatabase } from '../server/database';
import { handleFriends } from '../server/friends';
import { handleLobby } from '../server/lobby';

/** Answers the commands the game uses as Redis documents them, with the errors for a key of the wrong type. */
function redis(now: () => number) {
  type Kept = { value: string | Map<string, string> | string[]; until: number };
  const kept = new Map<string, Kept>();
  const at = (key: string): Kept | undefined => {
    const found = kept.get(key);
    if (found && found.until > now()) return found;
    kept.delete(key);
    return undefined;
  };
  const wrong = new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
  const text = (key: string): string | null => {
    const v = at(key)?.value;
    if (v !== undefined && typeof v !== 'string') throw wrong;
    return v ?? null;
  };
  const table = (key: string): Map<string, string> | undefined => {
    const v = at(key)?.value;
    if (v !== undefined && !(v instanceof Map)) throw wrong;
    return v;
  };
  const list = (key: string): string[] | undefined => {
    const v = at(key)?.value;
    if (v !== undefined && !Array.isArray(v)) throw wrong;
    return v;
  };
  const run = ([name, ...rest]: (string | number)[]): unknown => {
    const args = rest.map(String);
    const [key = '', a = '', b = ''] = args;
    switch (name) {
      case 'GET': return text(key);
      case 'MGET': return args.map((k) => { const v = at(k)?.value; return typeof v === 'string' ? v : null; });
      case 'SET': {
        const options = args.slice(2);
        if (options.includes('NX') && at(key)) return null;
        const ex = options.indexOf('EX');
        kept.set(key, { value: a, until: ex < 0 ? Infinity : now() + Number(options[ex + 1]) * 1000 });
        return 'OK';
      }
      case 'INCR': {
        const entry = { value: String(Number(text(key) ?? 0) + 1), until: at(key)?.until ?? Infinity };
        kept.set(key, entry);
        return Number(entry.value);
      }
      case 'DEL': return args.filter((k) => kept.delete(k)).length;
      case 'EXPIRE': { const e = at(key); if (e) e.until = now() + Number(a) * 1000; return e ? 1 : 0; }
      case 'HGETALL': return [...(table(key) ?? [])].flat();
      case 'HSET': { const t = table(key) ?? new Map<string, string>(); t.set(a, b); if (!at(key)) kept.set(key, { value: t, until: Infinity }); return 1; }
      case 'HDEL': { const t = table(key); const had = t?.delete(a) ?? false; if (t?.size === 0) kept.delete(key); return had ? 1 : 0; }
      case 'RPUSH': { const l = list(key) ?? []; l.push(a); if (!at(key)) kept.set(key, { value: l, until: Infinity }); return l.length; }
      case 'LPOP': { const l = list(key); if (!l) return null; const out = l.splice(0, Number(a)); if (l.length === 0) kept.delete(key); return out; }
      default: throw new Error(`ERR unknown command '${String(name)}'`);
    }
  };
  return (_: string, init?: RequestInit): Promise<Response> =>
    Promise.resolve(Response.json((JSON.parse(String(init?.body)) as (string | number)[][]).map((command) => {
      try {
        return { result: run(command) };
      } catch (error) {
        return { error: String(error) };
      }
    })));
}

let clock = 0;
beforeEach(() => void (clock = 1_000_000));

describe.each([['memory', () => memoryDatabase(() => clock)], ['Redis', () => redisDatabase('https://db.test', 'x', redis(() => clock))]] as const)('the services over %s', (_, make) => {
  it('take two players from sign-up to the results of a race, and erase an account', async () => {
    const db: Database = make();
    const call = async (serve: typeof handleLobby, path: string, body: object | null, cookie = ''): Promise<{ body: Record<string, unknown>; cookie: string; status: number }> => {
      const r = await serve(new Request(`https://retry.test/api/${path}`, { method: body ? 'POST' : 'GET', headers: { cookie }, ...(body && { body: JSON.stringify(body) }) }), db, () => clock);
      return { body: (await r.json()) as Record<string, unknown>, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', status: r.status };
    };
    const account = (body: object | null, cookie = '') => call((r, d) => handleAccount(r, d), 'account', body, cookie);
    const sign = (name: string) => account({ action: 'register', email: `${name}@example.com`, password: 'una-frase-di-prova', name, save: '{"credits":1}' });
    const [a, b] = [await sign('Anna'), await sign('Bruno')];
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await sign('Anna')).body).toEqual({ error: 'emailTaken' });
    await account({ action: 'save', save: '{"credits":9}' }, a.cookie);
    expect((await account({ action: 'login', email: 'anna@example.com', password: 'una-frase-di-prova' })).body.save).toBe('{"credits":9}');

    const friends = (who: typeof a, body: object | null = null) => call(handleFriends, 'friends', body, who.cookie);
    await friends(a, { action: 'ask', name: 'Bruno' });
    expect((await friends(b, { action: 'accept', id: a.body.id })).body).toMatchObject({ friends: [{ name: 'Anna', online: true }], asks: [] });
    const lobby = (who: typeof a, body: object) => call(handleLobby, 'lobby', body, who.cookie);
    const { code } = (await lobby(a, { action: 'create', car: 'yfour', setup: { stage: 'lupo', weather: 'rain', mode: 'time', driving: 'arcade' } })).body;
    await lobby(a, { action: 'invite', code, id: b.body.id });
    expect((await friends(b)).body).toMatchObject({ invites: [{ code }] });
    await lobby(b, { action: 'join', code, car: 'tr3' });
    await lobby(a, { action: 'signal', code, to: b.body.id, data: 'ciao' });
    const look = async (who: typeof a) => (await call(handleLobby, `lobby?code=${String(code)}`, null, who.cookie)).body;
    expect((await look(b)).signals).toEqual([{ from: a.body.id, data: 'ciao' }]);
    expect((await look(b)).signals).toEqual([]);
    await lobby(b, { action: 'ready', code, ready: true });
    await lobby(a, { action: 'start', code });
    await lobby(a, { action: 'loaded', code, round: 1 });
    const { go } = (await lobby(b, { action: 'loaded', code, round: 1 })).body;
    expect((await look(a)).go).toBe(go);
    await lobby(b, { action: 'result', code, round: 1, time: 100 });
    expect((await look(a)).members).toMatchObject([{ result: null }, { result: { time: 100 } }]);

    expect((await account({ action: 'delete', password: 'una-frase-di-prova' }, b.cookie)).status).toBe(200);
    expect((await friends(a)).body.friends).toEqual([]);
    expect((await account(null, b.cookie)).status).toBe(401);
    clock += 3 * 3600_000;
    expect((await call(handleLobby, `lobby?code=${String(code)}`, null, a.cookie)).body).toEqual({ error: 'gone' });
    // Password hashes are slow on purpose, and slower on a busy computer.
  }, 30_000);
});
