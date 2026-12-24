import { beforeAll, describe, expect, it } from 'vitest';
import { Route } from '../src/world/route';
import { Stage } from '../src/world/stage';
import { OPEN_WORLD, STAGES, type StageSpec } from '../src/world/stages';
import { initPhysics } from '../src/world/physicsWorld';
import { followRoad } from './driver';
import { makeCar } from './helpers';

beforeAll(initPhysics);

const endless = new Route({ ...OPEN_WORLD, seed: 5 });
endless.extend(12000);
const routes: [string, Route][] = [...STAGES.map((s): [string, Route] => [s.id, new Route(s)]), ['endless', endless]];

describe.each(routes)('route %s', (_id, route) => {
  const n = route.count;

  it('never comes back close to itself', () => {
    let min = Infinity;
    for (let i = 0; i < n; i += 5) {
      for (let j = i + 100; j < Math.min(n, i + 3000); j += 5) {
        min = Math.min(min, Math.hypot(route.x(i) - route.x(j), route.z(i) - route.z(j)));
      }
    }
    expect(min).toBeGreaterThan(20);
  });

  it('is smooth and never too steep', () => {
    for (let i = 1; i < n; i++) {
      const step = Math.hypot(route.x(i) - route.x(i - 1), route.z(i) - route.z(i - 1));
      expect(step).toBeGreaterThan(0.95);
      expect(step).toBeLessThan(1.05);
      expect(Math.abs(route.y(i) - route.y(i - 1))).toBeLessThan(0.26);
    }
  });

  it('keeps barriers off the driving line', () => {
    for (const b of route.barriers) {
      for (let i = b.from; i <= b.to && i < n; i += 3) expect(b.offset).toBeGreaterThan(route.half(i) + 0.4);
    }
  });
});

describe('stages', () => {
  it('have the advertised length', () => {
    for (const s of STAGES) expect(new Route(s).count).toBeGreaterThanOrEqual(s.length);
    expect(STAGES.some((s) => s.length < 3500)).toBe(true);
    expect(STAGES.some((s) => s.length >= 5000)).toBe(true);
  });

  it('together offer bridges, fords, hairpins, jumps, narrows and animals', () => {
    const kinds = new Set(STAGES.flatMap((s) => new Route(s).notes.map((note) => note.kind)));
    for (const kind of ['bridge', 'ford', 'hairpin', 'jump', 'narrow', 'animals']) expect(kinds).toContain(kind);
  });

  it('repeat exactly for the same seed, and differ for another', () => {
    const spec = { ...OPEN_WORLD, seed: 9 };
    const [a, b, c] = [spec, spec, { ...spec, seed: 10 }].map((s) => {
      const r = new Route(s);
      r.extend(1500);
      return [r.x(1400), r.y(1400), r.z(1400)];
    });
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('extending in steps gives the same route as extending at once', () => {
    const whole = new Route({ ...OPEN_WORLD, seed: 3 });
    whole.extend(4000);
    const steps = new Route({ ...OPEN_WORLD, seed: 3 });
    for (let i = 500; i <= 4000; i += 500) steps.extend(i);
    expect([steps.x(3900), steps.y(3900)]).toEqual([whole.x(3900), whole.y(3900)]);
  });
});

function stageById(id: string): StageSpec {
  const spec = STAGES.find((s) => s.id === id);
  if (!spec) throw new Error(`No stage ${id}`);
  return spec;
}

describe('stage ground', () => {
  const stage = new Stage(stageById('mulini'), false);
  const { route } = stage;
  const bridge = route.features.find((f) => f.kind === 'bridge');
  const ford = route.features.find((f) => f.kind === 'ford');

  it('matches the road height on the road', () => {
    for (let i = 20; i < route.count - 20; i += 7) expect(stage.heightAt(route.x(i), route.z(i))).toBeCloseTo(route.y(i), 1);
  });

  it('a bridge carries the car above the water', () => {
    if (!bridge?.river) throw new Error('no bridge');
    const i = Math.round((bridge.from + bridge.to) / 2);
    const [x, z] = [route.x(i), route.z(i)];
    expect(stage.heightAt(x, z) - stage.terrainAt(x, z)).toBeGreaterThan(3);
    expect(bridge.river.level).toBeGreaterThan(stage.terrainAt(x, z));
    expect(stage.surfaceAt(x, z)).not.toBe('water');
  });

  it('a ford puts the road just under water', () => {
    if (!ford?.river) throw new Error('no ford');
    const i = Math.round((ford.from + ford.to) / 2);
    const depth = stage.waterDepthAt(route.x(i), route.z(i));
    expect(depth).toBeGreaterThan(0.2);
    expect(depth).toBeLessThan(0.7);
    expect(stage.surfaceAt(route.x(i), route.z(i))).toBe('water');
  });

  it('snowy weather covers the road', () => {
    const snowy = new Stage(stageById('mulini'), true);
    expect(snowy.surfaceAt(snowy.route.x(200), snowy.route.z(200))).toBe('snow');
  });
});

describe.each(STAGES.map((s) => [s.id, s] as const))('driving %s', (_id, spec) => {
  it('a careful driver reaches the finish', () => {
    const stage = new Stage(spec, false);
    const { car, run } = makeCar(stage);
    car.mode = 'arcade';
    const start = stage.startPose();
    car.place(start.x, start.z, start.heading);
    let worst = 0;
    const time = run(500, () => {
      const { input, distance } = followRoad(stage, car);
      worst = Math.max(worst, distance);
      return input;
    }, () => stage.progressAt(car.body.translation().x, car.body.translation().z) >= stage.finish);
    expect(time).toBeLessThan(480);
    expect(worst).toBeLessThan(6);
  }, 60000);
});
