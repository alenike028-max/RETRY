/** Player accounts: sign up, sign in, and progress that follows the player to every computer. Runs on the server. */
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
// The server runs this file as it is, so the endings are needed.
import type { Database } from './database.js';
import { fingerprint, reply } from './leaderboard.js';

export interface Account {
  readonly id: string;
  readonly name: string;
}

interface Stored extends Account {
  /** Kept only to sign in, and to help a player who forgets the password. Never sent to anyone. */
  readonly email: string;
  readonly salt: string;
  readonly hash: string;
}

export const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{1,15}$/u;
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD = { least: 8, most: 128 } as const;
const COOKIE = 'retry_session';
/** Seconds that a session lasts after signing in. */
const SESSION = 60 * 86_400;
const LONGEST_SAVE = 120_000;
/** Attempts to sign in or up from one address each minute, and on one account each quarter of an hour. */
const PER_ADDRESS = 10;
const PER_ACCOUNT = 10;
/** Saves each minute. */
const SAVES = 30;

const keys = {
  account: (id: string) => `account:${id}`,
  save: (id: string) => `save:${id}`,
  email: async (email: string) => `email:${await fingerprint(email)}`,
  name: (name: string) => `name:${name.toLowerCase()}`,
  session: async (token: string) => `session:${await fingerprint(token)}`,
};

/** The cost makes each guess slow for somebody who has stolen the database. */
const hashOf = (password: string, salt: string): Promise<Buffer> =>
  new Promise((done, failed) => {
    scrypt(password.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 5 }, (error, key) => {
      if (error) failed(error);
      else done(key);
    });
  });

async function matches(password: string, account: Stored | null): Promise<boolean> {
  // An unknown email takes as long as a wrong password.
  const hash = await hashOf(password, account?.salt ?? 'nobody');
  return account !== null && timingSafeEqual(hash, Buffer.from(account.hash, 'hex'));
}

export const tidy = (value: unknown): string => (typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ') : '');
const cookie = (token: string, seconds: number): string => `${COOKIE}=${token}; Path=/; Max-Age=${String(seconds)}; HttpOnly; Secure; SameSite=Strict`;
const tokenOf = (request: Request): string => new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(request.headers.get('cookie') ?? '')?.[1] ?? '';

const read = async (db: Database, id: string | null): Promise<Stored | null> => {
  const text = id ? await db.get(keys.account(id)) : null;
  return text ? (JSON.parse(text) as Stored) : null;
};

const signedIn = async (request: Request, db: Database): Promise<Stored | null> => {
  const token = tokenOf(request);
  return token ? read(db, await db.get(await keys.session(token))) : null;
};

/** The player who sent the request, or null. */
export async function whoIs(request: Request, db: Database): Promise<Account | null> {
  const account = await signedIn(request, db);
  return account && { id: account.id, name: account.name };
}

/** Id of the player with a name, or null. */
export const findByName = (db: Database, name: string): Promise<string | null> => db.get(keys.name(tidy(name)));

/** Names of players, in the same order. Null for accounts that no longer exist. */
export const namesOf = async (db: Database, ids: readonly string[]): Promise<(string | null)[]> =>
  (await db.many(ids.map(keys.account))).map((text) => (text ? (JSON.parse(text) as Stored).name : null));

/** Whether another site made the browser send this. */
export const isForeign = (request: Request): boolean => ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '');

/** The body as an object. Empty when it is not one. */
export async function bodyOf(request: Request, longest: number): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > longest) return {};
  try {
    return Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isSave(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > LONGEST_SAVE) return false;
  try {
    const save: unknown = JSON.parse(value);
    return typeof save === 'object' && save !== null && !Array.isArray(save);
  } catch {
    return false;
  }
}

async function welcome(db: Database, { id, name }: Account, save: string | null): Promise<Response> {
  const token = randomBytes(32).toString('base64url');
  await db.set(await keys.session(token), id, SESSION);
  const answer = reply({ id, name, save });
  answer.headers.set('Set-Cookie', cookie(token, SESSION));
  return answer;
}

async function register(db: Database, r: Record<string, unknown>): Promise<Response> {
  const email = tidy(r.email).toLowerCase();
  const name = tidy(r.name);
  const { password, save } = r;
  if (!EMAIL.test(email) || email.length > 254) return reply({ error: 'email' }, 400);
  if (typeof password !== 'string' || password.length < PASSWORD.least || password.length > PASSWORD.most) return reply({ error: 'password' }, 400);
  if (!NAME.test(name)) return reply({ error: 'name' }, 400);
  const id = randomUUID();
  const emailKey = await keys.email(email);
  if (!(await db.claim(emailKey, id))) return reply({ error: 'emailTaken' }, 409);
  if (!(await db.claim(keys.name(name), id))) {
    await db.remove(emailKey);
    return reply({ error: 'nameTaken' }, 409);
  }
  const salt = randomBytes(16).toString('hex');
  const account: Stored = { id, name, email, salt, hash: (await hashOf(password, salt)).toString('hex') };
  await db.set(keys.account(id), JSON.stringify(account));
  const first = isSave(save) ? save : null;
  if (first) await db.set(keys.save(id), first);
  return welcome(db, account, first);
}

async function login(db: Database, r: Record<string, unknown>): Promise<Response> {
  const key = await keys.email(tidy(r.email).toLowerCase());
  if ((await db.count(`tries:${key}`, 900)) > PER_ACCOUNT) return reply({ error: 'busy' }, 429);
  const account = await read(db, await db.get(key));
  const password = typeof r.password === 'string' ? r.password.slice(0, PASSWORD.most) : '';
  if (!(await matches(password, account)) || !account) return reply({ error: 'wrong' }, 401);
  await db.remove(`tries:${key}`);
  return welcome(db, account, await db.get(keys.save(account.id)));
}

const leave = async (request: Request, db: Database): Promise<Response> => {
  await db.remove(await keys.session(tokenOf(request)));
  const answer = reply({});
  answer.headers.set('Set-Cookie', cookie('', 0));
  return answer;
};

export async function handleAccount(request: Request, db: Database | null): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!db) return reply({ error: 'unavailable' }, 503);
  if (isForeign(request)) return reply({ error: 'foreign' }, 403);
  try {
    if (request.method === 'GET') {
      const account = await whoIs(request, db);
      return account ? reply({ ...account, save: await db.get(keys.save(account.id)) }) : reply({ error: 'signedOut' }, 401);
    }
    const r = await bodyOf(request, LONGEST_SAVE * 2);
    if (r.action === 'register' || r.action === 'login') {
      const address = await fingerprint(request.headers.get('x-forwarded-for')?.split(',')[0] ?? '');
      if ((await db.count(`knocks:${address}`, 60)) > PER_ADDRESS) return reply({ error: 'busy' }, 429);
      return await (r.action === 'register' ? register(db, r) : login(db, r));
    }
    if (r.action === 'logout') return await leave(request, db);
    const account = await signedIn(request, db);
    if (!account) return reply({ error: 'signedOut' }, 401);
    if (r.action === 'save') {
      if (!isSave(r.save)) return reply({ error: 'invalid' }, 400);
      if ((await db.count(`saves:${account.id}`, 60)) > SAVES) return reply({ error: 'busy' }, 429);
      await db.set(keys.save(account.id), r.save);
      return reply({});
    }
    if (r.action === 'delete') {
      if ((await db.count(`tries:${account.id}`, 900)) > PER_ACCOUNT) return reply({ error: 'busy' }, 429);
      if (!(await matches(typeof r.password === 'string' ? r.password.slice(0, PASSWORD.most) : '', account))) return reply({ error: 'wrong' }, 401);
      const friends = Object.keys(await db.fields(`friends:${account.id}`));
      for (const friend of friends) await db.removeField(`friends:${friend}`, account.id);
      await db.remove(keys.account(account.id), keys.save(account.id), keys.name(account.name), await keys.email(account.email), `friends:${account.id}`, `asks:${account.id}`, `invites:${account.id}`, `tries:${account.id}`);
      return await leave(request, db);
    }
    return reply({ error: 'invalid' }, 400);
  } catch (error) {
    console.error('Account storage failed', error);
    return reply({ error: 'unavailable' }, 503);
  }
}
