/** The few database operations that accounts, friends, and lobbies need, over Upstash Redis or in memory. Runs on the server. */

export interface Database {
  get(key: string): Promise<string | null>;
  many(keys: readonly string[]): Promise<(string | null)[]>;
  /** `seconds` is how long the value lasts. Without it, for ever. */
  set(key: string, value: string, seconds?: number): Promise<void>;
  /** Stores the value only if the key is free. Returns whether it did. */
  claim(key: string, value: string, seconds?: number): Promise<boolean>;
  remove(...keys: string[]): Promise<void>;
  /** Fields of a table, such as the friends of a player. */
  fields(key: string): Promise<Record<string, string>>;
  setField(key: string, field: string, value: string, seconds?: number): Promise<void>;
  removeField(key: string, field: string): Promise<void>;
  /** Adds to the end of a queue. */
  push(key: string, value: string, seconds: number): Promise<void>;
  /** Empties a queue. */
  take(key: string): Promise<string[]>;
  /** Counts an event, and returns how many there were in the current window. */
  count(key: string, seconds: number): Promise<number>;
  /** Everything stored, for tests. */
  dump?(): string;
}

type Send = (url: string, init?: RequestInit) => Promise<Response>;

export function redisDatabase(url: string, token: string, send: Send = fetch): Database {
  const ask = async (...commands: (string | number)[][]): Promise<unknown[]> => {
    const response = await send(`${url}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(commands) });
    if (!response.ok) throw new Error(`Database answered ${String(response.status)}`);
    return ((await response.json()) as { result?: unknown; error?: string }[]).map(({ result, error }) => {
      if (error) throw new Error(error);
      return result;
    });
  };
  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  const life = (seconds?: number): (string | number)[] => (seconds ? ['EX', seconds] : []);
  return {
    get: async (key) => text((await ask(['GET', key]))[0]),
    many: async (keys) => (keys.length > 0 ? (((await ask(['MGET', ...keys]))[0] ?? []) as unknown[]).map(text) : []),
    set: async (key, value, seconds) => void (await ask(['SET', key, value, ...life(seconds)])),
    claim: async (key, value, seconds) => (await ask(['SET', key, value, 'NX', ...life(seconds)]))[0] === 'OK',
    remove: async (...keys) => void (keys.length > 0 && (await ask(['DEL', ...keys]))),
    async fields(key) {
      const flat = ((await ask(['HGETALL', key]))[0] ?? []) as string[];
      return Object.fromEntries(flat.flatMap((field, i) => (i % 2 === 0 ? [[field, String(flat[i + 1])]] : [])));
    },
    setField: async (key, field, value, seconds) => void (await ask(['HSET', key, field, value], ...(seconds ? [['EXPIRE', key, seconds]] : []))),
    removeField: async (key, field) => void (await ask(['HDEL', key, field])),
    push: async (key, value, seconds) => void (await ask(['RPUSH', key, value], ['EXPIRE', key, seconds])),
    take: async (key) => ((await ask(['LPOP', key, 100]))[0] ?? []) as string[],
    count: async (key, seconds) => Number((await ask(['SET', key, 0, 'EX', seconds, 'NX'], ['INCR', key]))[1]),
  };
}

/** Lasts as long as the program, for tests and local play. */
export function memoryDatabase(now: () => number = Date.now): Database {
  const values = new Map<string, { value: string; until: number }>();
  const tables = new Map<string, { value: Map<string, string>; until: number }>();
  const queues = new Map<string, { value: string[]; until: number }>();
  const until = (seconds?: number): number => (seconds ? now() + seconds * 1000 : Infinity);
  const alive = <T>(all: Map<string, { value: T; until: number }>, key: string): T | undefined => {
    const found = all.get(key);
    if (found && found.until > now()) return found.value;
    all.delete(key);
    return undefined;
  };
  const done = Promise.resolve();
  const get = (key: string): string | null => alive(values, key) ?? null;
  const set = (key: string, value: string, seconds?: number): Promise<void> => {
    values.set(key, { value, until: until(seconds) });
    return done;
  };
  return {
    get: (key) => Promise.resolve(get(key)),
    many: (keys) => Promise.resolve(keys.map(get)),
    set,
    claim: (key, value, seconds) => Promise.resolve(get(key) === null && (void set(key, value, seconds), true)),
    remove(...keys) {
      for (const all of [values, tables, queues]) for (const key of keys) all.delete(key);
      return done;
    },
    fields: (key) => Promise.resolve(Object.fromEntries(alive(tables, key) ?? [])),
    setField(key, field, value, seconds) {
      const table = alive(tables, key) ?? new Map<string, string>();
      table.set(field, value);
      tables.set(key, { value: table, until: seconds ? until(seconds) : (tables.get(key)?.until ?? Infinity) });
      return done;
    },
    removeField(key, field) {
      const table = alive(tables, key);
      table?.delete(field);
      if (table?.size === 0) tables.delete(key);
      return done;
    },
    push(key, value, seconds) {
      queues.set(key, { value: [...(alive(queues, key) ?? []), value], until: until(seconds) });
      return done;
    },
    take(key) {
      const all = alive(queues, key) ?? [];
      queues.delete(key);
      return Promise.resolve(all);
    },
    count(key, seconds) {
      const made = Number(get(key) ?? 0) + 1;
      const end = values.get(key)?.until ?? until(seconds);
      values.set(key, { value: String(made), until: end });
      return Promise.resolve(made);
    },
    dump: () => JSON.stringify([[...values], [...tables].map(([k, t]) => [k, [...t.value]]), [...queues]]),
  };
}
