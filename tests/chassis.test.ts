import { beforeAll, describe, expect, it } from 'vitest';
import { carById, CHASSIS, PRESETS, presetOf, STOCK_SETUP, statsFor, tuneFor } from '../src/game/cars';
import { planRun } from '../src/game/event';
import { defaultProfile, parseProfile } from '../src/state/profile';
import { initPhysics } from '../src/world/physicsWorld';
import { flat, makeCar } from './helpers';

beforeAll(initPhysics);

const car = carById('rx20');
const tune = (chassis: Partial<typeof STOCK_SETUP.chassis>) => tuneFor(car, { ...STOCK_SETUP, chassis: { ...STOCK_SETUP.chassis, ...chassis } });

describe('chassis set-up', () => {
  it('leaves the car as it was when nothing is changed', () => {
    expect(tune({})).toMatchObject({ ...car.tune, ride: 0, gearing: 1, balance: 0 });
  });

  it('raises and lowers the body', () => {
    const height = (steps: number): number => {
      const { car: v, run } = makeCar(flat('asphalt'), tune({ height: steps }));
      run(3, {});
      return v.body.translation().y;
    };
    expect(height(2) - height(0)).toBeCloseTo(0.04, 2);
    expect(height(0) - height(-2)).toBeCloseTo(0.04, 2);
  });

  it('softer springs lean more in a bend', () => {
    const lean = (steps: number): number => {
      const { car: v, run } = makeCar(flat('asphalt'), tune({ stiffness: steps }));
      run(4, { throttle: 0.6 });
      let most = 0;
      run(1.5, { steer: 0.8, throttle: 0.3 }, () => {
        const { x, z } = v.body.rotation();
        most = Math.max(most, Math.hypot(x, z));
        return false;
      });
      return most;
    };
    expect(lean(-2)).toBeGreaterThan(lean(2) * 1.15);
  });

  it('short gears pull harder, long gears go faster', () => {
    const drive = (steps: number): { sprint: number; top: number } => {
      const { car: v, run } = makeCar(flat('asphalt'), tune({ gearing: steps }));
      const sprint = run(20, { throttle: 1 }, () => v.speed > 100 / 3.6);
      run(45, { throttle: 1 });
      return { sprint, top: v.speed * 3.6 };
    };
    const [short, long] = [drive(-2), drive(2)];
    expect(short.sprint).toBeLessThan(long.sprint);
    expect(long.top).toBeGreaterThan(short.top + 10);
  });

  it('moves the braking between the axles without changing its total', () => {
    const lock = (steps: number): [number, number] => {
      const { car: v, run } = makeCar(flat('gravel'), tune({ balance: steps }));
      v.mode = 'simcade';
      run(0.5, {});
      v.body.setLinvel({ x: 0, y: 0, z: 25 }, true);
      for (const w of v.wheels) w.spin = 25 / 0.32;
      run(0.12, { brake: 0.5 });
      return [v.wheels[0]?.spin ?? 0, v.wheels[2]?.spin ?? 0];
    };
    const [front, rear] = [lock(2), lock(-2)];
    expect(front[0]).toBeLessThan(rear[0]);
    expect(front[1]).toBeGreaterThan(rear[1]);
  });

  it('offers a ready-made set-up for each kind of road', () => {
    expect(Object.keys(PRESETS)).toEqual(['standard', 'asphalt', 'gravel', 'snow']);
    for (const [id, chassis] of Object.entries(PRESETS)) {
      expect(presetOf(chassis)).toBe(id);
      for (const c of CHASSIS) expect(Math.abs(chassis[c])).toBeLessThanOrEqual(2);
    }
    expect(presetOf({ ...PRESETS.gravel, height: -2 })).toBeNull();
  });

  it('shows the effect of the gears in the garage', () => {
    const stats = (gearing: number) => statsFor(car, { ...STOCK_SETUP, chassis: { ...STOCK_SETUP.chassis, gearing } });
    expect(stats(-2).topSpeed).toBeLessThan(stats(2).topSpeed);
    expect(stats(-2).acceleration).toBeGreaterThan(stats(2).acceleration);
  });

  it('is saved, and repaired when the saved data is wrong', () => {
    const base = defaultProfile('it');
    const chassis = { height: 1, stiffness: -2, gearing: 2, balance: 0 };
    const saved = { ...base, setups: { ...base.setups, yfour: { ...STOCK_SETUP, chassis } } };
    expect(parseProfile(JSON.stringify(saved), 'it').setups.yfour.chassis).toEqual(chassis);
    const broken = { ...base, setups: { ...base.setups, yfour: { ...STOCK_SETUP, chassis: { height: 99, stiffness: 'x', gearing: 0.4 } } } };
    expect(parseProfile(JSON.stringify(broken), 'it').setups.yfour.chassis).toEqual({ height: 2, stiffness: 0, gearing: 0, balance: 0 });
    // Profiles from before the set-up existed.
    expect(parseProfile('{"setups":{"yfour":{"paint":"#ff0000"}}}', 'it').setups.yfour.chassis).toEqual(PRESETS.standard);
  });

  it('is neutral in the challenge of the day', () => {
    const base = defaultProfile('it');
    const setups = Object.fromEntries(Object.keys(base.setups).map((k) => [k, { ...STOCK_SETUP, chassis: PRESETS.snow }])) as typeof base.setups;
    expect(planRun({ kind: 'daily', date: '2026-12-25' }, { ...base, setups }, Math.random).setup.chassis).toEqual(PRESETS.standard);
  });
});
