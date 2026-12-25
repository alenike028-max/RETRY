import { describe, expect, it } from 'vitest';
import { FREE, planRun } from '../src/game/event';
import { duelIn, linkTo, type Duel } from '../src/online/duel';
import { defaultProfile } from '../src/state/profile';
import { handleDuel } from '../server/duel';
import { memoryStore, redisStore, type Store } from '../server/leaderboard';

const TIME = 150;
// As long as a recording of that run: 7.5 poses a second, 17 bytes each.
const ghost = Buffer.alloc(Math.floor((TIME * 7.5 * 17) / 3) * 3, 1).toString('base64');
const run = {
  stage: 'mulini', weather: 'sun', mode: 'arcade', car: 'yfour', time: TIME, splits: [], name: 'Anna', driver: '0f8fad5b-d9cb-469f-a165-70867728950e',
  luck: 77, change: { to: 'rain', at: 0.4 }, ghost,
};
const send = (store: Store | null, change: object = {}) => handleDuel(new Request('https://x.test/api/duel', { method: 'POST', body: JSON.stringify({ ...run, ...change }) }), store);
const open = (store: Store | null, id: string) => handleDuel(new Request(`https://x.test/api/duel?id=${id}`), store);

describe('duels', () => {
  it('give a friend the same run, without the secret driver code', async () => {
    const store = memoryStore();
    const { id } = (await (await send(store)).json()) as { id: string };
    const link = linkTo(id, 'https://retry.test');
    expect(duelIn(link)).toBe(id);
    const duel = (await (await open(store, id)).json()) as Duel;
    expect(duel).toMatchObject({ name: 'Anna', stage: 'mulini', time: TIME, luck: 77, change: { to: 'rain', at: 0.4 }, ghost });
    expect(JSON.stringify(duel)).not.toContain(run.driver);
    const plan = planRun({ kind: 'duel', duel }, { ...defaultProfile('it'), stage: 'dune' }, Math.random);
    expect(plan).toMatchObject({ spec: { id: 'mulini' }, weather: 'sun', mode: 'arcade', luck: 77, change: { to: 'rain', at: 0.4 } });
    expect(plan.key).not.toBe(planRun(FREE, { ...defaultProfile('it'), stage: 'mulini', weather: 'sun' }, Math.random).key);
  });

  it.each([
    { ghost: undefined }, { ghost: 'AAAA' }, { luck: 1.5 }, { luck: undefined }, { stage: 'open' }, { name: '<b>' }, { time: 5 },
    { change: { to: 'rain', at: 4 } }, { change: { to: 'frogs', at: 0.4 } }, { change: 'rain' },
  ])('refuse a wrong run: %o', async (change) => {
    expect((await send(memoryStore(), change)).status).toBe(400);
  });

  it('answer clearly when a duel is gone or the store is down', async () => {
    expect((await open(memoryStore(), 'abcdefgh23')).status).toBe(404);
    expect((await open(memoryStore(), '../times')).status).toBe(404);
    expect((await open(null, 'abcdefgh23')).status).toBe(503);
  });

  it('cannot flood the store', async () => {
    const store = memoryStore();
    for (let i = 0; i < 20; i++) expect((await send(store)).status).toBe(200);
    expect((await send(store)).status).toBe(429);
  });

  it('are kept for a month in the database', async () => {
    const sent: (string | number)[][] = [];
    const store = redisStore('https://db.test', 'token', (_, init) => {
      const commands = JSON.parse(init?.body as string) as (string | number)[][];
      sent.push(...commands);
      return Promise.resolve(Response.json(commands.map(() => ({ result: 1 }))));
    });
    await send(store);
    expect(sent.at(-1)?.slice(-2)).toEqual(['EX', 30 * 86_400]);
  });
});
