import { describe, expect, it } from 'vitest';
import { AWARDS, earned, isOpen, NO_STATS, prizeFor, PRIZES, type RunFacts } from '../src/game/awards';
import { GRAPHICS, RIM_STYLES, STOCK_SETUP } from '../src/game/cars';
import { createRim } from '../src/render/builtCar';
import { defaultProfile, parseProfile } from '../src/state/profile';

const RUN: RunFacts = {
  finished: true, stage: 'nero', custom: false, open: false, weather: 'sun', car: 'yfour', simcade: false, daily: false, metres: 3000,
  damaged: false, wheels: 4, flats: 0, lampsOut: 0, beatGhost: false, topSpeed: 20, longestAir: 0, bestDrift: 0, style: 0,
};
const won = (run: Partial<RunFacts>): string[] => earned({ awards: [], stats: NO_STATS, trophies: {} }, { ...RUN, ...run }).map((a) => a.id);

describe('awards for hard drives', () => {
  it('honours finishing on a flat tyre, but not on a missing one', () => {
    expect(won({ flats: 1 })).toContain('flat');
    expect(won({ flats: 0, wheels: 3 })).not.toContain('flat');
    expect(won({ flats: 1, finished: false })).not.toContain('flat');
  });
  it('honours a night drive with a broken headlight', () => {
    expect(won({ lampsOut: 1, weather: 'night' })).toContain('dark');
    expect(won({ lampsOut: 1 })).not.toContain('dark');
  });
  it('honours a perfect run on snow without help', () => {
    expect(won({ weather: 'snow', simcade: true })).toContain('ice');
    expect(won({ weather: 'snow', simcade: true, damaged: true })).not.toContain('ice');
  });
});

describe('prizes', () => {
  it('belong to awards that exist, one each', () => {
    const ids = AWARDS.map((a) => a.id);
    for (const p of PRIZES) expect(ids).toContain(p.award);
    expect(new Set(PRIZES.map((p) => p.award)).size).toBe(PRIZES.length);
    expect(prizeFor('flat')?.item).toBe('turbine');
    expect(prizeFor('first')).toBeNull();
  });
  it('never lock what players always had', () => {
    for (const r of ['original', 'five', 'multi', 'disc']) expect(isOpen(r, [])).toBe(true);
    for (const g of ['none', 'stripes', 'slash', 'check', 'wave']) expect(isOpen(g, [])).toBe(true);
  });
  it('open with the award', () => {
    for (const { item, award } of PRIZES) {
      expect(isOpen(item, [])).toBe(false);
      expect(isOpen(item, [award])).toBe(true);
      expect([...RIM_STYLES, ...GRAPHICS] as string[]).toContain(item);
    }
  });
  it('are kept when saved', () => {
    const profile = defaultProfile('it');
    const setups = { ...profile.setups, yfour: { ...STOCK_SETUP, rims: 'star', graphic: 'flames' } };
    expect(parseProfile(JSON.stringify({ ...profile, setups }), 'it').setups.yfour).toMatchObject({ rims: 'star', graphic: 'flames' });
  });
  it('are rims of their own', () => {
    const size = (style: (typeof RIM_STYLES)[number]): number => {
      let n = 0;
      createRim(style, 1).traverse((o) => (n += 'geometry' in o ? (o.geometry as { getAttribute(k: string): { count: number } }).getAttribute('position').count : 0));
      return n;
    };
    expect(new Set(['five', 'multi', 'disc', 'turbine', 'star'].map((s) => size(s as 'five'))).size).toBe(5);
  });
});
