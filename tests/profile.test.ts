import { describe, expect, it } from 'vitest';
import { bestKey } from '../src/game/bestKey';
import { drawMap } from '../src/game/readout';
import { defaultProfile, parseProfile } from '../src/state/profile';
import { Stage } from '../src/world/stage';
import { STAGES } from '../src/world/stages';

describe('saved profile', () => {
  it('starts with the first car, and follows the browser language', () => {
    expect(defaultProfile('it-IT')).toMatchObject({ car: 'yfour', language: 'it' });
    expect(defaultProfile('de')).toMatchObject({ language: 'en' });
  });

  it('survives a round trip', () => {
    const saved = { ...defaultProfile('it'), car: 'rx20' as const, weather: 'rain' as const, volume: 0.2, bests: { 'lupo:sun': 201.5 }, bestSplits: { 'lupo:sun': [41.2, 90.5] }, driverName: 'Anna', driverId: 'code' };
    expect(parseProfile(JSON.stringify(saved), 'en')).toEqual(saved);
  });

  it.each([null, 'not json', '3', 'null', '{"car":"tank","volume":9,"setups":{"rx20":{"levels":{"engine":99},"paint":"javascript:"}}}'])(
    'falls back to safe values for %s',
    (text) => {
      const p = parseProfile(text, 'it');
      expect(p.car).toBe('yfour');
      expect(p.volume).toBeLessThanOrEqual(1);
      expect(p.setups.rx20.levels.engine).toBeLessThanOrEqual(3);
      expect(p.setups.rx20.paint).toBeNull();
    },
  );

  it('keeps one record per weather, and a single one for the open world', () => {
    expect(bestKey('lupo', 'rain')).not.toBe(bestKey('lupo', 'sun'));
    expect(bestKey('open', 'rain')).toBe(bestKey('open', 'sun'));
  });
});

describe('minimap', () => {
  it('draws a right-hand bend to the right, going up', () => {
    const spec = STAGES[0];
    if (!spec) throw new Error('No stages');
    const stage = new Stage(spec, false);
    const bend = stage.route.notes.find((n) => n.kind === 'right' && n.grade <= 4);
    if (!bend) throw new Error('No bend');
    const points = drawMap({ stage, index: bend.index - 30 }).path.split(/[ML]/).slice(1).map((p) => p.split(' ').map(Number));
    const after = points[Math.floor((60 + 30 + bend.length + 25) / 8)] ?? [];
    expect(after[0]).toBeGreaterThan(3);
    expect(after[1]).toBeLessThan(0);
  });
});

describe('music settings', () => {
  it('keeps a valid volume, order, and playlist', () => {
    const saved = parseProfile(JSON.stringify({ musicVolume: 3, shuffle: true, playlist: 'p1' }), 'it');
    expect(saved).toMatchObject({ musicVolume: 1, shuffle: true, playlist: 'p1' });
    expect(parseProfile(JSON.stringify({ musicVolume: 'x', playlist: 4 }), 'it')).toMatchObject({ musicVolume: 0.5, shuffle: false, playlist: null });
  });

  it('keeps the number, name, and graphics of each car, within limits', () => {
    const setup = (change: object) => parseProfile(JSON.stringify({ setups: { rx20: change } }), 'it').setups.rx20;
    expect(setup({ number: 46, name: 'A. Fina', graphic: 'wave', accent: '#123456' })).toMatchObject({ number: 46, name: 'A. Fina', graphic: 'wave', accent: '#123456' });
    expect(setup({ number: 5000, name: 'x'.repeat(50), graphic: 'flames', accent: 'red' })).toMatchObject({ number: null, name: 'x'.repeat(14), graphic: 'none', accent: '#ff5a2b' });
  });
});
