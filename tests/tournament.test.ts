import { Group } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { COUNTDOWN, Countdown } from '../src/game/countdown';
import { CUPS, cupById, finishStage, legsOf, newCup, parseCup, prizeOf, rivalsOf, standings, startStage } from '../src/game/cup';
import { planRun } from '../src/game/event';
import { ARENAS, arenaOf, heatAt, newKnockout, opponentTime, parseKnockout } from '../src/game/knockout';
import { LEVELS, type LevelId, RULES } from '../src/game/legs';
import { parTime, timesAlong } from '../src/game/pace';
import { GRID_PLAYER, Rivals } from '../src/game/rivals';
import { Damage } from '../src/physics/damage';
import { defaultProfile } from '../src/state/profile';
import { isCustom, stageById } from '../src/world/customStage';
import { createWorld, initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { Stage } from '../src/world/stage';
import { STAGES, weatherOn } from '../src/world/stages';

beforeAll(initPhysics);

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 977 + 3);
const clean = new Damage().save();
const every = <T>(use: (cup: string, level: LevelId, seed: number) => T): T[] => CUPS.flatMap((c) => LEVELS.flatMap((level) => SEEDS.map((seed) => use(c.id, level, seed))));

describe('the stages of a championship', () => {
  it('are drawn anew for each entry, and stay the same during it', () => {
    const routes = SEEDS.map((seed) => JSON.stringify(legsOf(newCup('nord', 'yfour', seed, 'pro'))));
    expect(new Set(routes).size).toBe(SEEDS.length);
    expect(legsOf(newCup('nord', 'yfour', 5, 'pro'))).toEqual(legsOf(newCup('nord', 'yfour', 5, 'pro')));
  });
  it('exist, never repeat, and mix known roads with roads never seen before', () => {
    every((id, level, seed) => {
      const legs = legsOf(newCup(id, 'yfour', seed, level));
      expect(legs).toHaveLength(cupById(id)?.stages.length ?? 0);
      expect(new Set(legs.map((l) => l.stage)).size).toBe(legs.length);
      expect(legs.some((l) => isCustom(l.stage))).toBe(true);
      expect(legs.some((l) => !isCustom(l.stage))).toBe(true);
      for (const { stage, weather } of legs) {
        const spec = stageById(stage);
        expect(isCustom(stage) || STAGES.includes(spec)).toBe(true);
        expect(weatherOn(spec, weather)).toBe(weather);
      }
    });
  });
  it('have more bends and slopes at the higher levels', () => {
    const twist = (level: LevelId): number => {
      const own = SEEDS.flatMap((seed) => legsOf(newCup('mondiale', 'yfour', seed, level))).filter((l) => isCustom(l.stage)).map((l) => stageById(l.stage));
      return own.reduce((sum, s) => sum + s.twist + s.hills, 0) / own.length;
    };
    const all = LEVELS.map(twist);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect((all[3] ?? 0) - (all[0] ?? 0)).toBeGreaterThan(0.4);
  });
  it('are the old ones in a championship begun before', () => {
    const old = newCup('appennino', 'yfour', 7);
    expect(legsOf(old)).toEqual(cupById('appennino')?.stages);
    expect(parseCup(JSON.parse(JSON.stringify(old)))).toEqual(old);
  });
  it('are saved with the championship, and nonsense is dropped', () => {
    const state = finishStage(startStage(newCup('nord', 'yfour', 5, 'legend')), 200, clean);
    expect(parseCup(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const [first, ...rest] = state.legs ?? [];
    for (const legs of [[], 'x', [{ ...first, stage: 'nowhere' }, ...rest], [{ ...first, weather: 'hail' }, ...rest], [{ ...first, start: 'rocket' }, ...rest]]) expect(parseCup({ ...state, legs })).toBeNull();
    expect(parseCup({ ...state, level: 'god' })).toBeNull();
  });
});

describe('the level of a championship', () => {
  const best = (level: LevelId): number => Math.min(...standings(finishStage(startStage({ ...newCup('mondiale', 'yfour', 5, level), legs: cupById('mondiale')?.stages ?? [], mishaps: undefined }), 9999, clean)).map((r) => r.time));
  it('makes rivals faster and closer together, and pays more', () => {
    const times = LEVELS.map(best);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect((times[3] ?? 0) / (times[0] ?? 1)).toBeLessThan(0.92);
    const [cup] = CUPS;
    if (!cup) throw new Error();
    const prizes = LEVELS.map((l) => prizeOf(cup, 1, l));
    expect(prizes).toEqual([...prizes].sort((a, b) => a - b));
    expect(LEVELS.map((l) => newCup('nord', 'yfour', 1, l).retries)).toEqual(LEVELS.map((l) => RULES[l].retries));
    expect(RULES.legend.step).toBeLessThan(RULES.rookie.step);
  });
  it('never asks for the impossible', () => {
    for (const { id, pace } of CUPS) for (const level of LEVELS) expect(`${id} ${pace + RULES[level].pace > 0.86}`).toBe(`${id} true`);
  });
});

describe('starts', () => {
  const kinds = (level: LevelId): Set<string> => new Set(SEEDS.flatMap((s) => legsOf(newCup('mondiale', 'yfour', s, level)).map((l) => l.start ?? 'classic')));
  it('are all of the usual kind for a rookie, and more varied after that', () => {
    expect([...kinds('rookie')]).toEqual(['classic']);
    expect(kinds('pro')).toEqual(new Set(['classic', 'snap', 'grid']));
    expect(kinds('legend')).toEqual(new Set(['snap', 'grid']));
  });
  it('can keep the light red for a moment longer', () => {
    const wait = (hold: number): number => {
      const countdown = new Countdown(hold);
      let t = 0;
      while (countdown.update(0.01) !== 0) t += 0.01;
      expect(countdown.released).toBe(true);
      return t;
    };
    expect(wait(0)).toBeCloseTo(COUNTDOWN, 1);
    expect(wait(1.7)).toBeCloseTo(COUNTDOWN + 1.7, 1);
  });
  it('reach the plan of the run, always the same for the same stage', () => {
    const found = new Map<string, ReturnType<typeof planRun>>();
    for (const seed of SEEDS) {
      const cup = newCup('nord', 'yfour', seed, 'pro');
      const plan = planRun({ kind: 'cup' }, { ...defaultProfile('it'), cup }, Math.random);
      expect(planRun({ kind: 'cup' }, { ...defaultProfile('it'), cup }, Math.random)).toEqual(plan);
      found.set(legsOf(cup)[0]?.start ?? 'classic', plan);
    }
    expect(found.get('classic')?.start).toBeUndefined();
    expect(found.get('snap')?.start).toMatchObject({ place: null });
    expect(found.get('grid')?.start).toMatchObject({ place: GRID_PLAYER });
    for (const kind of ['snap', 'grid']) {
      const hold = found.get(kind)?.start?.hold ?? 0;
      expect(hold).toBeGreaterThan(0.3);
      expect(hold).toBeLessThan(3);
    }
    expect(found.get('grid')?.rivals?.map((r) => r.grid)).toEqual([0, 1, 2, 3]);
  });
  it('from a grid leaves four cars ahead, which wait for the go and do not touch each other', () => {
    const seed = SEEDS.find((s) => legsOf(newCup('nord', 'yfour', s, 'pro'))[0]?.start === 'grid') ?? 0;
    const cup = newCup('nord', 'yfour', seed, 'pro');
    const spec = stageById('mulini');
    const stage = new Stage(spec, false, 3);
    const world = createWorld();
    const plans = rivalsOf(cup).map((p, i) => ({ ...p, time: 150 * (1 + i * 0.02), mishap: null }));
    const rivals = new Rivals(stage, world, { add: () => undefined, remove: () => undefined }, plans, timesAlong(spec, 'sun'), () => new Group(), 3);
    const from = rivals.cars.map((c) => c.index);
    let closest = Infinity;
    for (let i = 0; i < 25 / PHYSICS_DT; i++) {
      rivals.step(PHYSICS_DT, { index: stage.start - 14, across: 1.45, speed: 0 });
      world.step();
      rivals.settle();
      if (i === Math.floor(2.8 / PHYSICS_DT)) rivals.cars.forEach((c, n) => expect(Math.abs(c.index - (from[n] ?? 0))).toBeLessThan(0.2));
      for (const a of rivals.cars) for (const b of rivals.cars) {
        if (a === b) continue;
        const [along, side] = [Math.abs(a.index - b.index), Math.abs(a.across - b.across)];
        if (side < 1.7) closest = Math.min(closest, along);
      }
    }
    expect(closest).toBeGreaterThan(4);
    for (const car of rivals.cars) expect(car.index).toBeGreaterThan(stage.start + 150);
    world.free();
  }, 30_000);
  it('from a grid have room for five cars on every road', () => {
    for (const spec of STAGES) {
      const stage = new Stage(spec, false, 1);
      for (let i = stage.start - 18; i < stage.start + 40; i++) expect(stage.route.half(i)).toBeGreaterThan(2.4);
    }
  });
});

describe('rivals at a higher level', () => {
  it('do not slow down to let the player through', () => {
    const drive = (firm: boolean): number => {
      const spec = stageById('mulini');
      const stage = new Stage(spec, false, 1);
      const world = createWorld();
      const rivals = new Rivals(stage, world, { add: () => undefined, remove: () => undefined }, [{ name: 'Rossi', time: 180, head: 10, firm }], timesAlong(spec, 'sun'), () => new Group());
      const [car] = rivals.cars;
      for (let t = 0; t < 12; t += PHYSICS_DT) {
        rivals.step(PHYSICS_DT, { index: (car?.index ?? 0) - 8, across: 0, speed: 30 });
        world.step();
        rivals.settle();
      }
      world.free();
      return car?.index ?? 0;
    };
    expect(drive(true)).toBeGreaterThan(drive(false) + 30);
    expect(rivalsOf(newCup('nord', 'yfour', 5, 'rookie')).some((r) => r.firm)).toBe(false);
    expect(rivalsOf(newCup('nord', 'yfour', 5, 'expert')).every((r) => r.firm)).toBe(true);
  });
});

describe('the knock-out', () => {
  it('changes arena with each entry and each round', () => {
    expect(new Set(SEEDS.map((s) => arenaOf(newKnockout('yfour', s, 'pro')).seed)).size).toBeGreaterThan(3);
    const state = newKnockout('yfour', 8, 'pro');
    expect(new Set([0, 1, 2].map((next) => arenaOf({ ...state, next }).seed)).size).toBe(3);
    expect(arenaOf(newKnockout('yfour', 8))).toBe(ARENAS[0]);
  });
  it('visits many places, each with its own ground and sky', () => {
    expect(ARENAS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(ARENAS.map((a) => a.name)).size).toBe(ARENAS.length);
    expect(new Set(ARENAS.map((a) => a.biome)).size).toBe(5);
    expect(new Set(ARENAS.map((a) => a.surfaces[0]?.[1])).size).toBeGreaterThanOrEqual(5);
    const skies = new Set<string>();
    for (const seed of SEEDS) for (const next of [0, 1, 2]) {
      const { spec, weather } = heatAt(newKnockout('yfour', seed, 'pro'), next);
      expect(weatherOn(spec, weather)).toBe(weather);
      if (spec.biome === 'desert') expect(['rain', 'snow']).not.toContain(weather);
      skies.add(weather);
    }
    expect(skies.size).toBeGreaterThanOrEqual(6);
    expect(heatAt(newKnockout('yfour', 8), 2)).toEqual({ spec: ARENAS[0], weather: 'night' });
  });
  it('drives in the place and weather that the bracket shows', () => {
    const knockout = newKnockout('yfour', 8, 'pro');
    const plan = planRun({ kind: 'knockout' }, { ...defaultProfile('it'), knockout }, Math.random);
    expect(plan).toMatchObject(heatAt(knockout, 0));
  });
  it('is harder at the higher levels', () => {
    const paces = LEVELS.map((l) => {
      const s = newKnockout('yfour', 8, l);
      return opponentTime(s) / parTime(arenaOf(s), heatAt(s, 0).weather);
    });
    expect(paces).toEqual([...paces].sort((a, b) => b - a));
    const saved = newKnockout('yfour', 8, 'legend');
    expect(parseKnockout(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(parseKnockout({ ...saved, level: 'god' })).toBeNull();
  });
  it.each(ARENAS.map((a) => [a.name, a] as const))('has a fair arena: %s', (_, spec) => {
    const { route, start, finish } = new Stage(spec, false);
    for (let i = start; i < finish; i++) expect(Math.abs(route.curvature(i))).toBeLessThan(1 / 28);
    expect(route.notes.some((n) => n.kind === 'hairpin')).toBe(false);
    expect(route.features.filter((f) => f.kind === 'narrow').length).toBeGreaterThanOrEqual(1);
    for (const f of route.features.filter((x) => x.kind === 'narrow')) expect(route.half((f.from + f.to) / 2)).toBeGreaterThan(2.6);
    const time = parTime(spec, spec.weather);
    expect(time).toBeGreaterThan(40);
    expect(time).toBeLessThan(110);
  });
});
