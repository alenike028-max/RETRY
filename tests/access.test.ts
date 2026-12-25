import { describe, expect, it } from 'vitest';
import { FREE_CARS, FREE_STAGES, lockOnCar, lockOnStage, newlyOpen, playable, progressOf, xpOf } from '../src/game/access';
import { CARS } from '../src/game/cars';
import { defaultProfile, type Profile, readSave, writeSave } from '../src/state/profile';
import { OPEN_WORLD, STAGES } from '../src/world/stages';

const fresh = defaultProfile('it');
const drove = (metres: number, change: Partial<Profile> = {}): Profile => ({ ...fresh, stats: { ...fresh.stats, metres }, ...change });

describe('levels', () => {
  it('start at 1 and grow with everything the player does', () => {
    expect(progressOf(fresh)).toMatchObject({ level: 1, xp: 0 });
    expect(xpOf(drove(4000))).toBeGreaterThan(0);
    for (const change of [{ awards: ['x'] }, { lessons: ['x'] }, { trophies: { a: 1 } }]) expect(xpOf({ ...fresh, ...change })).toBeGreaterThan(0);
  });

  it('take longer each time, and tell how far the next one is', () => {
    const levels = [2, 3, 4, 5].map((n) => {
      let metres = 0;
      while (progressOf(drove(metres)).level < n) metres += 500;
      return metres;
    });
    const steps = levels.map((m, i) => m - (levels[i - 1] ?? 0));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    const { part } = progressOf(drove(1000));
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(1);
  });
});

describe('what is open', () => {
  it('offers a few stages and cars without an account', () => {
    const open = [...STAGES, OPEN_WORLD].filter((s) => lockOnStage(fresh, true, s.id) === null).map((s) => s.id);
    expect(open.sort()).toEqual([...FREE_STAGES].sort());
    expect(CARS.filter((c) => lockOnCar(fresh, true, c.id) === null).map((c) => c.id).sort()).toEqual([...FREE_CARS].sort());
    expect(lockOnStage(fresh, true, 'borgo')).toBe('account');
    expect(lockOnStage(fresh, true, 'my:abc1234')).toBe('account');
  });

  it('opens the rest with levels, and everything in the end', () => {
    expect(lockOnStage(fresh, false, 'borgo')).toBeGreaterThan(1);
    const expert = drove(1e6);
    for (const s of [...STAGES, OPEN_WORLD]) expect(lockOnStage(expert, false, s.id)).toBeNull();
    for (const c of CARS) expect(lockOnCar(expert, false, c.id)).toBeNull();
  });

  it('never takes away what a player has already driven', () => {
    const veteran = { ...fresh, stats: { ...fresh.stats, stages: ['borgo'], cars: ['hfour'] } };
    expect(lockOnStage(veteran, false, 'borgo')).toBeNull();
    expect(lockOnCar(veteran, false, 'hfour')).toBeNull();
  });

  it('names what a new level opens', () => {
    const all = Array.from({ length: 12 }, (_, i) => newlyOpen(i + 1)).flat();
    expect(all).toContain('Borgo dei Falchi');
    expect(new Set(all).size).toBe(all.length);
  });

  it('moves a player off a stage or car that is locked', () => {
    const p = playable({ ...fresh, stage: 'borgo', car: 'hfour' }, true);
    expect(FREE_STAGES).toContain(p.stage);
    expect(FREE_CARS).toContain(p.car);
    expect(playable({ ...fresh, stage: 'dune' }, true).stage).toBe('dune');
  });
});

describe('saves', () => {
  it('come back as they were, with the moment they were made', () => {
    const { profile, savedAt } = readSave(writeSave({ ...fresh, credits: 77 }, 123), 'it');
    expect(profile.credits).toBe(77);
    expect(savedAt).toBe(123);
  });

  it('start afresh from nothing', () => {
    expect(readSave(null, 'it')).toEqual({ profile: fresh, savedAt: 0 });
  });
});
