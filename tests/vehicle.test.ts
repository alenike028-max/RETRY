import { beforeAll, describe, expect, it } from 'vitest';
import type { SurfaceId } from '../src/physics/surfaces';
import { initPhysics } from '../src/world/physicsWorld';
import { flat, makeCar } from './helpers';

beforeAll(initPhysics);

function stoppingDistance(surface: SurfaceId): number {
  const { car, run } = makeCar(flat(surface));
  run(0.5, {});
  car.body.setLinvel({ x: 0, y: 0, z: 25 }, true);
  for (const w of car.wheels) w.spin = 25 / 0.32;
  const start = car.body.translation().z;
  run(25, { brake: 1 }, () => car.speed < 0.7);
  return car.body.translation().z - start;
}

describe('vehicle', () => {
  it('settles level and carries its own weight', () => {
    const { car, run } = makeCar(flat('asphalt'));
    run(3, {});
    const load = car.wheels.reduce((sum, w) => sum + w.load, 0);
    expect(load / (1280 * 9.81)).toBeCloseTo(1, 1);
    expect(car.body.linvel().y).toBeCloseTo(0, 2);
    expect(Math.abs(car.speed)).toBeLessThan(0.05);
  });

  it('holds on a slope with the handbrake', () => {
    const { car, run } = makeCar(flat('asphalt', 0.12));
    run(1, { handbrake: 1 });
    const z = car.body.translation().z;
    run(4, { handbrake: 1 });
    expect(Math.abs(car.body.translation().z - z)).toBeLessThan(0.25);
  });

  it('accelerates like a rally car on asphalt', () => {
    const { car, run } = makeCar(flat('asphalt'));
    const time = run(15, { throttle: 1 }, () => car.speed > 100 / 3.6);
    expect(time).toBeGreaterThan(3);
    expect(time).toBeLessThan(5.5);
  });

  it('tops out at a believable speed', () => {
    const { car, run } = makeCar(flat('asphalt'));
    run(45, { throttle: 1 });
    expect(car.speed * 3.6).toBeGreaterThan(170);
    expect(car.speed * 3.6).toBeLessThan(215);
  });

  it('needs more room to stop as grip drops', () => {
    const [asphalt, gravel, mud, snow] = (['asphalt', 'gravel', 'mud', 'snow'] as const).map(stoppingDistance);
    expect(asphalt).toBeGreaterThan(25);
    expect(asphalt).toBeLessThan(gravel ?? 0);
    expect(gravel).toBeLessThan(mud ?? 0);
    expect(mud).toBeLessThan(snow ?? 0);
  });

  it.each(['arcade', 'simcade'] as const)('turns right for right input in %s', (mode) => {
    const { car, run } = makeCar(flat('asphalt'));
    car.mode = mode;
    run(3, { throttle: 0.6 });
    run(1, { throttle: 0.3, steer: 0.5 });
    expect(car.body.angvel().y).toBeLessThan(-0.1);
    expect(car.body.translation().x).toBeLessThan(-0.5);
  });

  it('a short tap in arcade corrects the line instead of changing lane', () => {
    const { car, run } = makeCar(flat('asphalt'));
    car.mode = 'arcade';
    run(4, { throttle: 0.7 });
    const x = car.body.translation().x;
    run(0.1, { throttle: 0.4, steer: 0.25 });
    run(0.6, { throttle: 0.4 });
    const moved = Math.abs(car.body.translation().x - x);
    expect(moved).toBeGreaterThan(0.01);
    expect(moved).toBeLessThan(1.5);
  });

  it.each(['asphalt', 'gravel', 'mud', 'snow'] as const)('arcade stays controllable at full lock on %s', (surface) => {
    const { car, run } = makeCar(flat(surface));
    car.mode = 'arcade';
    run(9, { throttle: 1 });
    let worst = 0;
    run(3, () => {
      worst = Math.max(worst, Math.abs(car.slideAngle));
      return { throttle: 0.6, steer: 1 };
    });
    expect(worst).toBeLessThan(0.7);
    expect(car.overturned).toBe(false);
  });

  it('handbrake rotates the car on gravel', () => {
    const { car, run } = makeCar(flat('gravel'));
    run(4, { throttle: 0.8 });
    let worst = 0;
    run(1.5, () => {
      worst = Math.max(worst, Math.abs(car.slideAngle));
      return { steer: 1, handbrake: 1 };
    });
    expect(worst).toBeGreaterThan(0.35);
  });

  it('reverses with the brake once stopped', () => {
    const { car, run } = makeCar(flat('gravel'));
    run(3, { brake: 1 });
    expect(car.drivetrain.gear).toBe(-1);
    expect(car.speed).toBeLessThan(-2);
  });

  it('is deterministic', () => {
    const drive = () => {
      const { car, run } = makeCar(flat('gravel'));
      run(3, { throttle: 1 });
      run(2, { throttle: 0.5, steer: 0.7 });
      return car.body.translation();
    };
    expect(drive()).toEqual(drive());
  });
});
