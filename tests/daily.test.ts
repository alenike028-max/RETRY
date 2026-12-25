import { describe, expect, it } from 'vitest';
import { dailyFor, dayOf, untilNext } from '../server/daily';
import { handle, memoryStore, redisStore, type Store } from '../server/leaderboard';
import { encodeGhost } from '../src/game/ghost';
import { CARS } from '../src/game/cars';
import { STAGES, weatherOn } from '../src/world/stages';
import { WEATHER_IDS } from '../src/world/weather';

const NOON = Date.UTC(2026, 11, 25, 12);
const DAY = 86_400_000;
const ANNA = '0f8fad5b-d9cb-469f-a165-70867728950e';
const LUCA = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

describe('challenge of the day', () => {
  it('is the same for everyone on one day', () => {
    expect(dailyFor('2026-12-25')).toEqual(dailyFor('2026-12-25'));
    expect(dayOf(NOON)).toBe('2026-12-25');
    expect(untilNext(NOON)).toBe(DAY / 2);
  });

  it('only asks for stages, cars, and weather the game has', () => {
    const seen = { stage: new Set<string>(), weather: new Set<string>(), car: new Set<string>() };
    for (let d = 0; d < 400; d++) {
      const c = dailyFor(dayOf(NOON + d * DAY));
      const spec = STAGES.find((s) => s.id === c.stage);
      expect(spec).toBeDefined();
      expect(WEATHER_IDS).toContain(c.weather);
      expect(CARS.map((x) => x.id)).toContain(c.car);
      if (spec) expect(weatherOn(spec, c.weather as 'sun')).toBe(c.weather);
      seen.stage.add(c.stage);
      seen.weather.add(c.weather);
      seen.car.add(c.car);
    }
    // The night special and the village stay out, so that past and present challenges never change.
    expect(seen.stage.size).toBe(STAGES.length - 2);
    expect(seen.weather.size).toBe(WEATHER_IDS.length);
    expect(seen.car.size).toBeGreaterThan(3);
  });

  it('changes stage every day', () => {
    for (let d = 0; d < 100; d++) expect(dailyFor(dayOf(NOON + d * DAY)).stage).not.toBe(dailyFor(dayOf(NOON + (d + 1) * DAY)).stage);
  });
});

const post = async (store: Store, body: object, now = NOON) => {
  const response = await handle(new Request('https://x.test/api/times', { method: 'POST', body: JSON.stringify(body) }), store, now);
  return { status: response.status, body: (await response.json()) as { total: number; entries: { name: string }[] } };
};
const get = async (store: Store, query: string) => {
  const response = await handle(new Request(`https://x.test/api/times?${query}`), store, NOON);
  return (await response.json()) as { total: number; ghost?: { name: string; time: number; car: string; data: string } | null };
};
const daily = (date: string, change: object = {}) => ({ ...dailyFor(date), daily: date, mode: 'arcade', time: 200, splits: [], name: 'Anna', driver: ANNA, ...change });

describe('challenge leaderboard', () => {
  it('has a table for each day, apart from the usual ones', async () => {
    const store = memoryStore();
    expect((await post(store, daily('2026-12-25'))).body.total).toBe(1);
    expect((await get(store, 'daily=2026-12-25')).total).toBe(1);
    expect((await get(store, 'daily=2026-12-24')).total).toBe(0);
    const { stage, weather } = dailyFor('2026-12-25');
    expect((await get(store, `stage=${stage}&weather=${weather}&mode=arcade`)).total).toBe(0);
  });

  it('accepts a run that started just before midnight', async () => {
    expect((await post(memoryStore(), daily('2026-12-24'))).status).toBe(200);
  });

  it.each([
    daily('2026-12-23'), daily('2026-12-26'), daily('2026-12-25', { car: 'retry4' }), daily('2026-12-25', { stage: 'x' }),
    daily('2026-12-25', { mode: 'simcade' }), daily('nonsense'), daily('2026-12-25', { daily: 5 }),
  ])('refuses a run that is not the challenge: %#', async (run) => {
    expect((await post(memoryStore(), run)).status).toBe(400);
  });
});

/** A made-up run that lasts `seconds`. */
const ghost = (seconds: number): string => encodeGhost(Array.from({ length: Math.floor(seconds * 7.5 + 1) * 7 }, (_, i) => (i % 7 === 6 ? 1 : 0)));
const free = (change: object = {}) => ({ stage: 'mulini', weather: 'sun', mode: 'arcade', car: 'yfour', time: 150, splits: [], name: 'Anna', driver: ANNA, ghost: ghost(150), ...change });
const BOARD = 'stage=mulini&weather=sun&mode=arcade&ghost=1';

describe('ghost of the leader', () => {
  it('is the recording of the fastest run', async () => {
    const store = memoryStore();
    await post(store, free());
    await post(store, free({ driver: LUCA, name: 'Luca', time: 170, ghost: ghost(170) }));
    expect((await get(store, BOARD)).ghost).toEqual({ name: 'Anna', time: 150, car: 'yfour', data: ghost(150) });
    await post(store, free({ driver: LUCA, name: 'Luca', time: 140, ghost: ghost(140) }));
    expect((await get(store, BOARD)).ghost).toMatchObject({ name: 'Luca', time: 140 });
  });

  it('is not replaced by a slower run of the leader', async () => {
    const store = memoryStore();
    await post(store, free());
    await post(store, free({ time: 160, ghost: ghost(160) }));
    expect((await get(store, BOARD)).ghost?.data).toBe(ghost(150));
  });

  it('is missing rather than wrong when the leader sent none', async () => {
    const store = memoryStore();
    await post(store, free());
    await post(store, free({ driver: LUCA, name: 'Luca', time: 140, ghost: undefined }));
    expect((await get(store, BOARD)).ghost).toBeNull();
  });

  it.each([{ ghost: 'zzz' }, { ghost: ghost(20) }, { ghost: 5 }, { ghost: `${ghost(150).slice(0, -4)}!!!!` }])('refuses a recording that does not fit the run: %#', async (change) => {
    expect((await post(memoryStore(), free(change))).status).toBe(400);
  });

  it('is only sent when asked for', async () => {
    const store = memoryStore();
    await post(store, free());
    expect(await get(store, BOARD.replace('&ghost=1', ''))).not.toHaveProperty('ghost');
  });

  it('is kept in the database, for a week when it is a challenge', async () => {
    const sent: unknown[][] = [];
    const store = redisStore('https://db.test', 'key', (_url, init) => {
      const commands = JSON.parse(String(init?.body)) as unknown[][];
      sent.push(...commands);
      return Promise.resolve(Response.json(commands.map(() => ({ result: 1 }))));
    });
    await store.save('daily:2026-12-25', 'a', { name: 'Anna', car: 'yfour', time: 150 });
    await store.setGhost('daily:2026-12-25', { driver: 'a', time: 150, data: 'xyz' });
    await store.setGhost('mulini:sun:arcade', { driver: 'a', time: 150, data: 'xyz' });
    const names = sent.map(([command, key]) => `${String(command)} ${String(key)}`);
    expect(names).toContain('EXPIRE times:daily:2026-12-25');
    expect(names).toContain('EXPIRE cars:daily:2026-12-25');
    expect(sent.find((c) => c[0] === 'SET' && c[1] === 'ghost:daily:2026-12-25')).toContain('EX');
    expect(sent.find((c) => c[0] === 'SET' && c[1] === 'ghost:mulini:sun:arcade')).not.toContain('EX');
  });
});
