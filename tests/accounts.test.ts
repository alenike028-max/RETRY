import { beforeEach, describe, expect, it } from 'vitest';
import { handleAccount } from '../server/accounts';
import { type Database, memoryDatabase } from '../server/database';

const EMAIL = 'pilota@example.com';
const PASSWORD = 'una-frase-di-prova';
let db: Database;

beforeEach(() => {
  db = memoryDatabase();
});

interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly cookie: string;
  readonly raw: string;
}

async function send(body: object | null, cookie = '', headers: Record<string, string> = {}): Promise<Answer> {
  const request = new Request('https://retry.test/api/account', {
    method: body ? 'POST' : 'GET',
    headers: { cookie, 'x-forwarded-for': '1.2.3.4', ...headers },
    ...(body && { body: JSON.stringify(body) }),
  });
  const response = await handleAccount(request, db);
  const raw = response.headers.get('set-cookie') ?? '';
  return { status: response.status, body: (await response.json()) as Record<string, unknown>, cookie: raw.split(';')[0] ?? '', raw };
}

const register = (change: object = {}): Promise<Answer> => send({ action: 'register', email: EMAIL, password: PASSWORD, name: 'Nuvolari', save: '{"credits":5}', ...change });

describe('creating an account', () => {
  it('signs the player in and keeps the progress made so far', async () => {
    const made = await register();
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ name: 'Nuvolari', save: '{"credits":5}' });
    expect((await send(null, made.cookie)).body).toMatchObject({ name: 'Nuvolari', save: '{"credits":5}' });
  });

  it('hides the session from scripts and other sites', async () => {
    const { raw } = await register();
    for (const rule of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(raw).toContain(rule);
  });

  it('never stores the password, the session, or answers with the email', async () => {
    const made = await register();
    const stored = db.dump?.() ?? '';
    expect(stored).toContain('Nuvolari');
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(made.cookie.split('=')[1]);
    expect(JSON.stringify(made.body)).not.toContain(EMAIL);
  });

  it('refuses an email or a name that is taken, whatever the capitals', async () => {
    await register();
    expect(await register({ email: 'PILOTA@example.com', name: 'Altro' })).toMatchObject({ status: 409, body: { error: 'emailTaken' } });
    expect(await register({ email: 'altro@example.com', name: 'NUVOLARI' })).toMatchObject({ status: 409, body: { error: 'nameTaken' } });
    // The email of the refused attempt is free again.
    expect((await register({ email: 'altro@example.com', name: 'Varzi' })).status).toBe(200);
  });

  it.each([
    [{ email: 'nessuna' }, 'email'], [{ password: 'corta' }, 'password'], [{ password: 'x'.repeat(200) }, 'password'], [{ name: 'a' }, 'name'], [{ name: '<b>x</b>' }, 'name'],
  ])('refuses %j', async (change, error) => {
    expect(await register(change)).toMatchObject({ status: 400, body: { error } });
  });
});

describe('signing in', () => {
  it('works with the right password only, and does not say which part was wrong', async () => {
    await register();
    expect((await send({ action: 'login', email: ' Pilota@Example.com ', password: PASSWORD })).body).toMatchObject({ name: 'Nuvolari' });
    const wrong = await send({ action: 'login', email: EMAIL, password: 'sbagliata-davvero' });
    const unknown = await send({ action: 'login', email: 'nessuno@example.com', password: PASSWORD });
    expect(wrong).toMatchObject({ status: 401, body: { error: 'wrong' }, cookie: '' });
    expect(unknown).toEqual(wrong);
  });

  it('stops somebody who keeps guessing, even from many addresses', async () => {
    await register();
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await send({ action: 'login', email: EMAIL, password: `tentativo-${i}` }, '', { 'x-forwarded-for': `9.9.9.${i}` })).status;
    expect(last).toBe(429);
  });

  it('ends with signing out', async () => {
    const { cookie } = await register();
    expect((await send({ action: 'logout' }, cookie)).raw).toContain('Max-Age=0');
    expect((await send(null, cookie)).status).toBe(401);
  });
});

describe('progress', () => {
  it('is saved for the player who is signed in', async () => {
    const { cookie } = await register();
    expect((await send({ action: 'save', save: '{"credits":9}' }, cookie)).status).toBe(200);
    expect((await send(null, cookie)).body).toMatchObject({ save: '{"credits":9}' });
  });

  it('is refused without a session, when it is not an object, and when it is too long', async () => {
    const { cookie } = await register();
    expect((await send({ action: 'save', save: '{}' })).status).toBe(401);
    expect((await send({ action: 'save', save: '[1]' }, cookie)).status).toBe(400);
    expect((await send({ action: 'save', save: JSON.stringify({ a: 'x'.repeat(200_000) }) }, cookie)).status).toBe(400);
  });
});

describe('deleting an account', () => {
  it('needs the password, and leaves nothing behind', async () => {
    const { cookie } = await register();
    expect((await send({ action: 'delete', password: 'non-questa-qui' }, cookie)).status).toBe(401);
    expect((await send({ action: 'delete', password: PASSWORD }, cookie)).status).toBe(200);
    expect((await send(null, cookie)).status).toBe(401);
    expect(db.dump?.()).not.toMatch(/Nuvolari|pilota/i);
    expect((await register()).status).toBe(200);
  });
});

it('refuses requests sent by another site', async () => {
  expect((await send({ action: 'logout' }, '', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
});

it('says so when there is no database', async () => {
  expect((await handleAccount(new Request('https://retry.test/api/account'), null)).status).toBe(503);
});
