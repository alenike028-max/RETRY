import { beforeAll, describe, expect, it } from 'vitest';
import { codeOf, parseCode, type StagePlan } from '../server/stageCode';
import { AWARDS, countRun, earned, NO_STATS, type RunFacts } from '../src/game/awards';
import { GHOST_RATE } from '../src/game/ghost';
import { GhostGap } from '../src/game/ghostGap';
import { styleCredits, StyleJudge, type StyleMoment } from '../src/game/style';
import { parseProfile } from '../src/state/profile';
import { customSpec, stageById } from '../src/world/customStage';
import { initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { Route, START_INDEX } from '../src/world/route';
import { flat, makeCar } from './helpers';

beforeAll(initPhysics);

const PLAN: StagePlan = { seed: 4321, land: 1, km: 5, twist: 3, hills: 2, road: 1 };

describe('stage codes', () => {
  it('survives a round trip, in any letter case and with spaces', () => {
    for (const plan of [PLAN, { seed: 0, land: 0, km: 2, twist: 0, hills: 0, road: 0 }, { seed: 65535, land: 4, km: 10, twist: 4, hills: 4, road: 5 }]) {
      expect(parseCode(codeOf(plan))).toEqual(plan);
      expect(parseCode(` ${codeOf(plan).toLowerCase()} `)).toEqual(plan);
    }
    expect(codeOf(PLAN)).toMatch(/^[0-9A-Z]{7}$/);
  });

  it('refuses text that is not a code, and most typing mistakes', () => {
    for (const bad of ['', 'CIAO', '!!!!!!!', 'ZZZZZZZZ', 7, null]) expect(parseCode(bad)).toBeNull();
    const code = codeOf(PLAN);
    let caught = 0;
    for (const c of '0123456789ABCDEF') if (c !== code[3] && parseCode(code.slice(0, 3) + c + code.slice(4)) === null) caught++;
    expect(caught).toBeGreaterThan(10);
  });
});

describe('custom stages', () => {
  it('gives the same stage for the same code', () => {
    const spec = customSpec(codeOf(PLAN));
    expect(spec).toMatchObject({ length: 5000, biome: 'alpine' });
    expect(spec).toEqual(customSpec(codeOf(PLAN)));
    expect(spec?.name).not.toBe('');
    expect(stageById(spec?.id ?? '')).toEqual(spec);
    expect(stageById('mulini').name).toBe('Valle dei Mulini');
    expect(stageById('mia-NOPE').id).toBe('open');
  });

  it('lays a drivable road whatever the player picks', () => {
    for (let n = 0; n < 40; n++) {
      const spec = customSpec(codeOf({ seed: n * 1601, land: n % 5, km: 2 + (n % 9), twist: n % 5, hills: (n * 3) % 5, road: n % 6 }));
      if (!spec) throw new Error();
      const route = new Route(spec);
      const end = START_INDEX + spec.length;
      expect(route.count).toBeGreaterThan(end);
      for (let i = START_INDEX; i < end; i += 5) {
        expect(Math.abs(route.y(i + 5) - route.y(i)) / 5).toBeLessThan(0.4);
        expect(Math.abs(route.curvature(i))).toBeLessThan(0.2);
      }
    }
  });

  it('is remembered in the profile', () => {
    const stage = `mia-${codeOf(PLAN)}`;
    expect(parseProfile(JSON.stringify({ stage, myStages: [codeOf(PLAN), 'junk'] }), 'it')).toMatchObject({ stage, myStages: [codeOf(PLAN)] });
    expect(parseProfile(JSON.stringify({ stage: 'mia-JUNK' }), 'it').stage).toBe('mulini');
  });
});

describe('gap to the ghost', () => {
  // A ghost at a steady 15 m/s along a straight road.
  const frames = Array.from({ length: 100 }, (_, f) => [0, 0, (f / GHOST_RATE) * 15, 0, 0, 0, 1]).flat();
  const gap = new GhostGap(frames, (_x, z) => ({ index: Math.round(z), distance: 0 }), 0);

  it('compares times at the same point of the road', () => {
    expect(gap.at(75, 5)).toBeCloseTo(0, 1);
    expect(gap.at(75, 7)).toBeCloseTo(2, 1);
    expect(gap.at(75, 4)).toBeCloseTo(-1, 1);
  });
  it('says nothing past the end of the recording', () => {
    expect(gap.at(5000, 7)).toBeNull();
  });
});

describe('style points', () => {
  const drive = (judge: StyleJudge, seconds: number, moment: Partial<StyleMoment>): void => {
    for (let t = 0; t < seconds; t += 0.01) judge.step(0.01, { forward: 20, sideways: 0, airborne: false, onRoad: true, ...moment });
  };

  it('pays for a drift once the car is straight again', () => {
    const judge = new StyleJudge();
    drive(judge, 2, { sideways: 9 });
    expect(judge.points).toBe(0);
    expect(judge.current?.kind).toBe('drift');
    drive(judge, 1, {});
    expect(judge.points).toBeGreaterThan(100);
    expect(judge.bestDrift).toBe(judge.points);
    expect(judge.current).toBeNull();
  });
  it('pays more for wider and longer drifts', () => {
    const [small, wide, long] = [[1.5, 6], [1.5, 13], [3, 6]].map(([s, sideways]) => {
      const judge = new StyleJudge();
      drive(judge, s ?? 0, { sideways: sideways ?? 0 });
      drive(judge, 1, {});
      return judge.points;
    });
    expect(wide).toBeGreaterThan(small ?? NaN);
    expect(long).toBeGreaterThan(small ?? NaN);
  });
  it('pays for a jump on landing, but not for a bump', () => {
    const judge = new StyleJudge();
    drive(judge, 0.2, { airborne: true });
    drive(judge, 1, {});
    expect(judge.points).toBe(0);
    drive(judge, 0.9, { airborne: true });
    drive(judge, 1, {});
    expect(judge.points).toBeGreaterThan(50);
    expect(judge.longestAir).toBeCloseTo(0.9, 1);
  });
  it('gives nothing for a crash, a spin, or sliding over the fields', () => {
    const crash = new StyleJudge();
    drive(crash, 2, { sideways: 9 });
    crash.spoil();
    drive(crash, 1, {});
    expect(crash.points).toBe(0);
    const spin = new StyleJudge();
    drive(spin, 1, { sideways: 9 });
    drive(spin, 0.5, { forward: -4, sideways: 12 });
    drive(spin, 1, {});
    expect(spin.points).toBe(0);
    const field = new StyleJudge();
    drive(field, 2, { sideways: 9, onRoad: false });
    drive(field, 1, {});
    expect(field.points).toBe(0);
  });
  it.each(['gravel', 'snow'] as const)('sees a handbrake turn of the real car on %s', (surface) => {
    const { car, run, world } = makeCar(flat(surface));
    const judge = new StyleJudge();
    let t = 0;
    run(12, () => {
      t += PHYSICS_DT;
      const { x, y, z, w } = car.body.rotation();
      const v = car.body.linvel();
      const sideways = v.x * (1 - 2 * (y * y + z * z)) + v.y * 2 * (x * y + z * w) + v.z * 2 * (x * z - y * w);
      judge.step(PHYSICS_DT, { forward: car.speed, sideways, airborne: false, onRoad: true });
      if (t < 5) return { throttle: 1 };
      if (t < 5.35) return { steer: 0.7, handbrake: 1 };
      if (t < 7) return { steer: 0.35, throttle: 0.8 };
      return { throttle: 0.4 };
    });
    world.free();
    expect(judge.bestDrift).toBeGreaterThan(30);
  });
  it('turns points into a limited number of credits', () => {
    expect(styleCredits(0)).toBe(0);
    expect(styleCredits(1000)).toBe(100);
    expect(styleCredits(1e6)).toBe(500);
  });
});

describe('awards', () => {
  const run: RunFacts = {
    finished: true, stage: 'mulini', custom: false, open: false, weather: 'sun', car: 'yfour', simcade: false, daily: false, metres: 3000,
    damaged: true, wheels: 4, flats: 0, lampsOut: 0, beatGhost: false, topSpeed: 30, longestAir: 0, bestDrift: 0, style: 0,
  };
  const ids = (r: Partial<RunFacts>, stats = NO_STATS, awards: string[] = [], trophies = {}): string[] => {
    const facts = { ...run, ...r };
    return earned({ awards, trophies, stats: countRun(stats, facts) }, facts).map((a) => a.id);
  };

  it('rewards each feat, and only once', () => {
    expect(ids({})).toEqual(['first']);
    expect(ids({}, NO_STATS, ['first'])).toEqual([]);
    expect(ids({ damaged: false }, NO_STATS, ['first'])).toEqual(['clean']);
    expect(ids({ wheels: 3 }, NO_STATS, ['first'])).toEqual(['tripod']);
    expect(ids({ finished: false, damaged: false, longestAir: 1.3 })).toEqual(['flyer']);
    expect(ids({ open: true, finished: false, metres: 10_500 })).toEqual(['wanderer']);
    expect(ids({ finished: false }, NO_STATS, [], { mondiale: 1 })).toEqual(['cup', 'champion']);
  });
  it('adds up what was done over many runs', () => {
    let stats = NO_STATS;
    for (const stage of ['mulini', 'lupo', 'bianco', 'dune', 'nero', 'foresta', 'lanterne']) stats = countRun(stats, { ...run, stage });
    expect(ids({ stage: 'nero' }, stats, ['first'])).toEqual([]);
    expect(ids({ stage: 'borgo' }, stats, ['first'])).toEqual(['explorer']);
    expect(ids({ finished: false, stage: 'foresta' }, stats, ['first'])).toEqual([]);
  });
  it('has a different name and a reward for each', () => {
    expect(new Set(AWARDS.map((a) => a.id)).size).toBe(AWARDS.length);
    expect(AWARDS.every((a) => a.credits > 0)).toBe(true);
  });
  it('credits old players with the stages they have already finished', () => {
    const { stats } = parseProfile(JSON.stringify({ bests: { 'mulini:sun': 200, 'lupo:rain': 300, open: 900 } }), 'it');
    expect(stats.stages).toEqual(['mulini', 'lupo']);
    expect(stats.weathers).toEqual(['sun', 'rain']);
  });
});
