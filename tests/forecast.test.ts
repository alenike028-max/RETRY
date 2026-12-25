import { describe, expect, it } from 'vitest';
import { finishStage, newCup, outlookOf, parseCup, rivalsOf, standings } from '../src/game/cup';
import { FREE, planRun } from '../src/game/event';
import { forecastFor, weatherAt } from '../src/game/forecast';
import { parTime } from '../src/game/pace';
import { adviceFor, COMPOUNDS, compoundGrip } from '../src/game/tyres';
import { Damage } from '../src/physics/damage';
import { defaultProfile, parseProfile } from '../src/state/profile';
import { STAGES } from '../src/world/stages';
import { stageById } from '../src/world/customStage';
import { WEATHER_IDS } from '../src/world/weather';

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const mulini = stageById('mulini');

describe('forecast', () => {
  it('is the same for the same seed and never announces the present weather', () => {
    for (const spec of STAGES) {
      for (const weather of WEATHER_IDS) {
        for (const seed of SEEDS.slice(0, 20)) {
          const f = forecastFor(spec, weather, seed);
          expect(forecastFor(spec, weather, seed)).toEqual(f);
          expect(f.to).not.toBe(weather);
          if (spec.frozen) expect(f.to).not.toBe('rain');
          if (f.change) expect(f.change.at).toBeGreaterThan(0.2);
          if (f.change) expect(f.change.at).toBeLessThan(0.7);
        }
      }
    }
  });

  it('comes true about as often as it says', () => {
    const all = SEEDS.map((s) => forecastFor(mulini, 'sun', s));
    const said = all.reduce((sum, f) => sum + f.chance, 0) / all.length;
    const came = all.filter((f) => f.change).length / all.length;
    expect(Math.abs(said - came)).toBeLessThan(0.1);
  });

  it('applies from the place where the weather turns', () => {
    const change = { to: 'rain', at: 0.4 } as const;
    expect(weatherAt('sun', change, 0.39)).toBe('sun');
    expect(weatherAt('sun', change, 0.41)).toBe('rain');
    expect(weatherAt('sun', null, 0.9)).toBe('sun');
    const [dry, turning, wet] = [parTime(mulini, 'sun'), parTime(mulini, 'sun', change), parTime(mulini, 'rain')];
    expect(turning).toBeGreaterThan(dry);
    expect(turning).toBeLessThan(wet);
  });

  it('is part of the plan only when the player wants it, with a record of its own', () => {
    const base = { ...defaultProfile('it'), stage: 'mulini', weather: 'sun' } as const;
    const seed = SEEDS.find((s) => forecastFor(mulini, 'sun', s).change) ?? 0;
    const steady = planRun(FREE, base, Math.random, seed);
    const turning = planRun(FREE, { ...base, changing: true }, Math.random, seed);
    expect(steady.change).toBeNull();
    expect(turning.change).toEqual(forecastFor(mulini, 'sun', seed).change);
    expect(turning.key).not.toBe(steady.key);
  });

  it('changes the rivals of a new cup, but not of one begun before', () => {
    const seed = SEEDS.find((s) => outlookOf(newCup('appennino', 'yfour', s))?.change?.to === 'rain') ?? 0;
    const cup = newCup('appennino', 'yfour', seed);
    const old = parseCup(JSON.parse(JSON.stringify({ ...cup, changing: undefined })));
    expect(parseCup(JSON.parse(JSON.stringify(cup)))).toEqual(cup);
    if (!old) throw new Error();
    expect(outlookOf(old)).toBeNull();
    expect(rivalsOf(cup)[0]?.time).toBeGreaterThan(rivalsOf(old)[0]?.time ?? Infinity);
    const calm = { ...cup, mishaps: undefined };
    const table = standings(finishStage(calm, 100, new Damage().save()));
    expect(table.find((r) => r.name === rivalsOf(cup)[0]?.name)?.time).toBeCloseTo(rivalsOf(cup)[0]?.time ?? 0);
  });
});

describe('tyre compounds', () => {
  it('leaves the usual tyre as it was', () => {
    for (const surface of ['asphalt', 'gravel', 'snow', 'mud'] as const) for (const wet of [0, 0.5, 1]) expect(compoundGrip('mixed', surface, wet)).toBe(1);
  });

  it('makes each special tyre the best somewhere and worse elsewhere', () => {
    const best = (surface: 'asphalt' | 'gravel' | 'snow', wet: number) => [...COMPOUNDS].sort((a, b) => compoundGrip(b, surface, wet) - compoundGrip(a, surface, wet))[0];
    expect(best('asphalt', 0)).toBe('hard');
    expect(best('gravel', 0)).toBe('soft');
    expect(best('asphalt', 1)).toBe('wet');
    expect(best('snow', 0)).toBe('studs');
    for (const c of COMPOUNDS) if (c !== 'mixed') expect(Math.min(...(['asphalt', 'gravel', 'snow'] as const).flatMap((s) => [compoundGrip(c, s, 0), compoundGrip(c, s, 1)]))).toBeLessThan(0.95);
  });

  it('gives sound advice', () => {
    expect(adviceFor(stageById('lupo'), 'sun', null)).toBe('hard');
    expect(adviceFor(stageById('lupo'), 'rain', null)).toBe('wet');
    expect(adviceFor(stageById('foresta'), 'sun', null)).toBe('soft');
    expect(adviceFor(stageById('bianco'), 'sun', null)).toBe('studs');
    expect(adviceFor(stageById('lupo'), 'sun', { to: 'rain', at: 0.25 })).toBe('wet');
  });

  it('is remembered, and the same for everyone in the daily challenge', () => {
    expect(parseProfile('{"compound":"studs","changing":true}', 'it')).toMatchObject({ compound: 'studs', changing: true });
    expect(parseProfile('{"compound":"square"}', 'it')).toMatchObject({ compound: 'mixed', changing: false });
    const profile = { ...defaultProfile('it'), compound: 'hard' } as const;
    expect(planRun(FREE, profile, Math.random).compound).toBe('hard');
    expect(planRun({ kind: 'daily', date: '2026-12-25' }, profile, Math.random).compound).toBe('mixed');
  });
});
