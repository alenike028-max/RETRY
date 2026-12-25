import { beforeAll, describe, expect, it } from 'vitest';
import { newCup, jobsFor, mended, parseCup } from '../src/game/cup';
import { healthOf } from '../src/game/readout';
import { Damage, type Impact } from '../src/physics/damage';
import { EngineHeat } from '../src/physics/heat';
import { initPhysics } from '../src/world/physicsWorld';
import { flat, makeCar } from './helpers';

beforeAll(initPhysics);

const hit = (x: number, z: number, px: number, pz: number): Impact => ({ dv: { x, y: 0, z }, point: { x: px, y: 0.1, z: pz } });

describe('radiator', () => {
  it('breaks in a frontal crash and not from behind', () => {
    const front = new Damage();
    front.apply(hit(0, -9, 0, 1.9));
    expect(front.radiator).toBeGreaterThan(0.4);
    const rear = new Damage();
    rear.apply(hit(0, 9, 0, -1.9));
    expect(rear.radiator).toBe(0);
  });

  it('is announced once it leaks', () => {
    const d = new Damage();
    expect(d.apply(hit(0, -10, 0, 1.9))).toContain('radiator');
    expect(d.apply(hit(0, -10, 0, 1.9))).not.toContain('radiator');
  });

  it('is saved with the rest of the damage, and mended with the engine', () => {
    const d = new Damage();
    d.apply(hit(0, -10, 0, 1.9));
    const saved = d.save();
    expect(new Damage(1, saved).radiator).toBe(d.radiator);
    expect(jobsFor(saved).map((j) => j.id)).toContain('engine');
    expect(mended(saved, ['engine']).radiator).toBe(0);
    expect(mended(saved, []).radiator).toBeGreaterThan(0);
  });

  it('reads championships saved before it existed', () => {
    const cup = newCup('nord', 'rx20', 4);
    const old = { ...cup.damage, radiator: undefined, lamps: undefined };
    const read = parseCup(JSON.parse(JSON.stringify({ ...cup, damage: old })));
    expect(new Damage(1, read?.damage).radiator).toBe(0);
    expect(new Damage(1, read?.damage).lamps).toEqual([0, 0]);
  });
});

describe('engine heat', () => {
  const after = (seconds: number, radiator: number, throttle: number, from = 0): EngineHeat => {
    const heat = new EngineHeat();
    heat.level = from;
    for (let t = 0; t < seconds; t += 0.05) heat.step(0.05, { throttle, speed: 25, radiator });
    return heat;
  };

  it('stays cool with a sound radiator', () => {
    expect(after(300, 0, 1).power).toBe(1);
  });

  it('loses power at full throttle with a broken radiator', () => {
    const heat = after(60, 1, 1);
    expect(heat.level).toBeGreaterThan(0.9);
    expect(heat.power).toBeLessThan(0.75);
    expect(heat.power).toBeGreaterThan(0.4);
  });

  it('recovers when the driver eases off', () => {
    expect(after(30, 1, 0.1, 1).level).toBeLessThan(0.6);
  });

  it('wears the engine only in the red', () => {
    expect(after(60, 1, 1).wear).toBeGreaterThan(0);
    expect(after(60, 0.4, 1).wear).toBe(0);
  });

  it('can finally kill the engine', () => {
    const d = new Damage();
    expect(d.overheat(0.5)).toEqual([]);
    expect(d.overheat(0.6)).toContain('engine');
    expect(d.retired).toBe(true);
  });
});

describe('headlights', () => {
  it('goes out on the side that was struck', () => {
    const d = new Damage();
    expect(d.apply(hit(3, -12, -0.75, 1.9))).toContain('lights');
    expect(d.lamps[0]).toBeLessThan(1);
    expect(d.lamps[1]).toBe(1);
    expect(healthOf(d).lamps).toEqual([true, false]);
  });

  it('survives a hit from the side or behind', () => {
    const d = new Damage();
    d.apply(hit(8, 0, -0.86, 0));
    d.apply(hit(0, 12, 0, -1.9));
    expect(d.lamps).toEqual([0, 0]);
  });
});

describe('bent suspension', () => {
  const drift = (mode: 'arcade' | 'simcade', wheel: number, level: number): number => {
    const { car, run } = makeCar(flat('gravel'));
    car.mode = mode;
    run(0.5, {});
    const w = car.wheels[wheel];
    const d = new Damage();
    d.apply(hit(0, -1.6 - level, wheel === 0 ? 0.79 : -0.79, 1.24));
    if (w) {
      w.toe = d.wheels[wheel]?.toe ?? 0;
      w.bent = d.wheels[wheel]?.level ?? 0;
    }
    run(5, { throttle: 0.6 });
    return car.body.translation().x;
  };

  it.each(['arcade', 'simcade'] as const)('pulls the car towards one side in %s', (mode) => {
    const [left, right] = [drift(mode, 0, 5), drift(mode, 1, 5)];
    expect(Math.sign(left)).toBe(-Math.sign(right));
    expect(Math.abs(left)).toBeGreaterThan(1.5);
    // Still possible to drive.
    expect(Math.abs(left)).toBeLessThan(25);
  });

  it('sags on the broken corner', () => {
    const { car, run } = makeCar(flat('asphalt'));
    const w = car.wheels[0];
    if (w) w.bent = 0.8;
    run(3, {});
    expect(car.wheels[0]?.length ?? 1).toBeLessThan((car.wheels[1]?.length ?? 0) - 0.01);
  });
});
