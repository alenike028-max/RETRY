import { describe, expect, it } from 'vitest';
import { CARS as CAR_SPECS } from '../src/game/cars';
import { STAGES } from '../src/world/stages';
import { WEATHER } from '../src/world/weather';
import { codeOf } from '../server/stageCode';
import { CARS, handle, LENGTHS, memoryStore, redisStore, type Store, WEATHERS } from '../server/leaderboard';

const ANNA = '0f8fad5b-d9cb-469f-a165-70867728950e';
const LUCA = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const run = { stage: 'mulini', weather: 'sun', mode: 'arcade', car: 'yfour', time: 150.25, splits: [40.1, 95], name: 'Anna', driver: ANNA };

interface Answer { status: number; body: { entries: { name: string; time: number; car: string; me: boolean }[]; rank: number | null; total: number } }

async function ask(request: Request, store: Store | null): Promise<Answer> {
  const response = await handle(request, store);
  return { status: response.status, body: (await response.json()) as Answer['body'] };
}
const send = (store: Store | null, change: object = {}, ip = '1.1.1.1'): Promise<Answer> =>
  ask(new Request('https://x.test/api/times', { method: 'POST', headers: { 'x-forwarded-for': ip }, body: JSON.stringify({ ...run, ...change }) }), store);
const look = (store: Store | null, query = 'stage=mulini&weather=sun&mode=arcade', driver = ''): Promise<Answer> =>
  ask(new Request(`https://x.test/api/times?${query}`, { headers: { 'x-driver': driver } }), store);

describe('leaderboard', () => {
  it('knows the same stages, weather, and cars as the game', () => {
    expect(LENGTHS).toEqual(Object.fromEntries(STAGES.map((s) => [s.id, s.length])));
    expect([...WEATHERS].sort()).toEqual(Object.keys(WEATHER).sort());
    expect([...CARS].sort()).toEqual(CAR_SPECS.map((c) => c.id).sort());
  });

  it('orders drivers by time and tells each one their place', async () => {
    const store = memoryStore();
    await send(store);
    const { body } = await send(store, { driver: LUCA, name: 'Luca', time: 140 });
    expect(body.entries.map((e) => [e.name, e.time, e.me])).toEqual([['Luca', 140, true], ['Anna', 150.25, false]]);
    expect(body).toMatchObject({ rank: 1, total: 2 });
    expect((await look(store, undefined, ANNA)).body.rank).toBe(2);
  });

  it('keeps only the best run of each driver', async () => {
    const store = memoryStore();
    await send(store);
    const { body } = await send(store, { time: 170, car: 'rx20' });
    expect(body.entries).toEqual([{ name: 'Anna', time: 150.25, car: 'yfour', me: true }]);
  });

  it('keeps weather and driving modes apart', async () => {
    const store = memoryStore();
    await send(store);
    expect((await look(store, 'stage=mulini&weather=rain&mode=arcade')).body.total).toBe(0);
    expect((await look(store, 'stage=mulini&weather=sun&mode=simcade')).body.total).toBe(0);
  });

  it('keeps times for stages made by players, if the code is right and the time possible', async () => {
    const store = memoryStore();
    const stage = `mia-${codeOf({ seed: 5, land: 0, km: 5, twist: 2, hills: 2, road: 0 })}`;
    expect((await send(store, { stage })).body.total).toBe(1);
    expect((await look(store, `stage=${stage}&weather=sun&mode=arcade`)).body.total).toBe(1);
    expect((await send(store, { stage, time: 80, splits: [] })).status).toBe(400);
    expect((await send(store, { stage: 'mia-0000000' })).status).toBe(400);
    expect((await send(store, { stage: stage.toLowerCase() })).status).toBe(400);
  });

  it('never gives out the secret driver code', async () => {
    const store = memoryStore();
    await send(store);
    expect(JSON.stringify((await look(store)).body)).not.toContain(ANNA);
  });

  it.each([
    { stage: 'open' }, { weather: 'random' }, { mode: 'cheat' }, { car: 'tank' }, { driver: 'anna' }, { name: 'A' }, { name: '<b>Anna</b>' },
    { name: 'x'.repeat(40) }, { time: 5 }, { time: null }, { time: 9999 }, { splits: [95, 40] }, { splits: [40, 200] }, { splits: 'no' },
  ])('refuses %o', async (change) => {
    const store = memoryStore();
    expect((await send(store, change)).status).toBe(400);
    expect((await look(store)).body.total).toBe(0);
  });

  it('refuses text that is not JSON, and other methods', async () => {
    const at = 'https://x.test/api/times';
    expect((await ask(new Request(at, { method: 'POST', body: '{' }), memoryStore())).status).toBe(400);
    expect((await ask(new Request(at, { method: 'DELETE' }), memoryStore())).status).toBe(405);
  });

  it('slows down someone who sends too much', async () => {
    const store = memoryStore();
    for (let i = 0; i < 20; i++) await send(store);
    expect((await send(store)).status).toBe(429);
    expect((await send(store, {}, '2.2.2.2')).status).toBe(200);
  }, 30_000);

  it('says so when there is no storage, or it fails', async () => {
    expect((await look(null)).status).toBe(503);
    const broken = redisStore('https://db.test', 'key', () => Promise.reject(new Error('down')));
    expect((await look(broken)).status).toBe(503);
  });

  it('asks Redis to keep the lower time', async () => {
    const sent: unknown[] = [];
    const store = redisStore('https://db.test', 'key', (_, init) => {
      const commands = JSON.parse(String(init?.body)) as unknown[][];
      sent.push(...commands);
      return Promise.resolve(Response.json(commands.map(([name]) => ({ result: name === 'ZADD' ? 1 : null }))));
    });
    await store.save('b', 'd', { name: 'Anna', car: 'yfour', time: 150.25 });
    expect(sent).toContainEqual(['ZADD', 'times:b', 'LT', 'CH', 150250, 'd']);
    expect(sent).toContainEqual(['HSET', 'cars:b', 'd', 'yfour']);
  });
});
