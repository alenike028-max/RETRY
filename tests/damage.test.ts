import { beforeAll, describe, expect, it } from 'vitest';
import { Damage, type Impact, ImpactTracker } from '../src/physics/damage';
import { initPhysics, PHYSICS_DT, RAPIER } from '../src/world/physicsWorld';
import { flat, IDLE, makeCar } from './helpers';

beforeAll(initPhysics);

const hit = (x: number, z: number, px: number, pz: number): Impact => ({ dv: { x, y: 0, z }, point: { x: px, y: 0.1, z: pz } });

describe('damage model', () => {
  it('ignores bumps', () => {
    const d = new Damage();
    expect(d.apply(hit(0, -0.9, 0, 1.9))).toEqual([]);
    expect(d.total).toBe(0);
  });

  it('marks the side that was struck', () => {
    const d = new Damage();
    d.apply(hit(0, -7, 0, 1.9));
    expect(d.panels.front).toBeGreaterThan(0.2);
    expect(d.panels.rear).toBe(0);
    // +X is the left of the car, so being pushed to -X means a hit on the left.
    d.apply(hit(-6, 0, 0.86, 0));
    expect(d.panels.left).toBeGreaterThan(0.2);
    expect(d.panels.right).toBe(0);
  });

  it('a hard hit on the front right corner tears off that wheel only', () => {
    const d = new Damage();
    expect(d.apply(hit(4, -15, -0.8, 1.5))).toContain('wheelLost');
    expect(d.wheels.map((w) => w.attached)).toEqual([true, false, true, true]);
    expect(d.retired).toBe(false);
  });

  it('a barrier struck fast with the corner of the bumper takes the wheel behind it', () => {
    const fast = new Damage();
    // Where the front right corner of the body really touches a rail.
    expect(fast.apply(hit(6, -19, -0.88, 1.95))).toContain('wheelLost');
    const slow = new Damage();
    slow.apply(hit(3, -8, -0.88, 1.95));
    expect(slow.wheels[1]?.attached).toBe(true);
    expect(slow.wheels[1]?.level).toBeGreaterThan(0.1);
  });

  it('a medium wheel hit bends the steering first', () => {
    const d = new Damage();
    d.apply(hit(1, -6, -0.8, 1.4));
    expect(d.wheels[1]?.attached).toBe(true);
    expect(d.wheels[1]?.toe).not.toBe(0);
  });

  it('ends the run when the engine dies or two wheels are gone', () => {
    const engine = new Damage();
    for (let i = 0; i < 6; i++) engine.apply(hit(0, -12, 0, 1.9));
    expect(engine.retired).toBe(true);
    const wheels = new Damage();
    wheels.apply(hit(4, -15, -0.8, 1.5));
    wheels.apply(hit(-4, -15, 0.8, 1.5));
    expect(wheels.retired).toBe(true);
  });

  it('can be switched off', () => {
    const d = new Damage(0);
    d.apply(hit(4, -15, -0.8, 1.5));
    expect(d.total).toBe(0);
  });
});

describe('body parts', () => {
  it('a nose hit loosens the front bumper, a second one tears it off', () => {
    const d = new Damage();
    expect(d.apply(hit(0, -8, 0, 1.9))).toContain('bumper_front:loose');
    expect(d.parts.bumper_front.state).toBe('loose');
    expect(d.apply(hit(0, -9, 0, 1.9))).toContain('bumper_front:off');
    expect(d.parts.bumper_rear.state).toBe('fixed');
    expect(d.parts.door_l.state).toBe('fixed');
  });

  it('a side hit takes the door on that side', () => {
    const d = new Damage();
    const events = [...d.apply(hit(8, 0, -0.86, 0)), ...d.apply(hit(8, 0, -0.86, 0))];
    expect(events).toContain('door_r:off');
    expect(d.parts.door_l.state).toBe('fixed');
  });

  it('a rear hit takes the rear bumper and shakes the wing', () => {
    const d = new Damage();
    d.apply(hit(0, 14, 0, -1.95));
    expect(d.parts.bumper_rear.state).not.toBe('fixed');
    expect(d.parts.wing.level).toBeGreaterThan(0);
    expect(d.parts.hood.state).toBe('fixed');
  });

  it('a loose part holds when parked and is blown off at speed', () => {
    const d = new Damage();
    d.apply(hit(0, -8, 0, 1.9));
    let events: string[] = [];
    for (let i = 0; i < 600; i++) events = events.concat(d.strain(0.1, 0));
    expect(events).toEqual([]);
    for (let i = 0; i < 600; i++) events = events.concat(d.strain(0.1, 40));
    expect(events).toContain('bumper_front:off');
  });
});

describe('impact tracker', () => {
  it('adds up one crash spread over several steps', () => {
    const t = new ImpactTracker();
    const seen: Impact[] = [];
    for (const z of [-3, -4, -2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) {
      const impact = t.add({ x: 0, y: 0, z }, { x: 0, y: 0, z: 1.9 }, PHYSICS_DT);
      if (impact) seen.push(impact);
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]?.dv.z).toBeCloseTo(-9);
  });
});

describe('damaged car', () => {
  it('measures a real crash into a wall, and nothing while driving', () => {
    const { car, world } = makeCar(flat('asphalt'));
    world.createCollider(RAPIER.ColliderDesc.cuboid(20, 3, 0.5).setTranslation(0, 1, 60));
    const tracker = new ImpactTracker();
    const impacts: { impact: Impact; z: number }[] = [];
    for (let i = 0; i < 240 * 8; i++) {
      car.step(PHYSICS_DT, { ...IDLE, throttle: 1 });
      const before = car.body.linvel();
      world.step();
      const { push, point } = car.measureCollision(world, before, PHYSICS_DT);
      const impact = tracker.add(push, point, PHYSICS_DT);
      if (impact && Math.hypot(impact.dv.x, impact.dv.z) > 1) impacts.push({ impact, z: car.body.translation().z });
    }
    expect(impacts.length).toBeGreaterThan(0);
    expect(impacts.every((e) => e.z > 50)).toBe(true);
    expect(impacts[0]?.impact.dv.z).toBeLessThan(-8);
    expect(impacts[0]?.impact.point.z).toBeGreaterThan(1.5);
  });

  const drift = (wheel: number) => {
    const { car, run } = makeCar(flat('gravel'));
    run(3, { throttle: 0.7 });
    const state = car.wheels[wheel];
    if (state) state.attached = false;
    run(2, { throttle: 0.5 });
    return { x: car.body.translation().x, speed: car.speed };
  };

  it('pulls toward the side of the missing wheel, and still moves', () => {
    const right = drift(1);
    const left = drift(0);
    expect(right.x).toBeLessThan(-0.7);
    expect(left.x).toBeGreaterThan(0.7);
    expect(right.speed).toBeGreaterThan(3);
  });

  it('a stronger engine is quicker and wet tyres are slower', () => {
    const sprint = (power: number, grip: number) => {
      const { car, run } = makeCar(flat('asphalt'), { power, brake: 1, grip: 1, mass: 1, spring: 1 });
      car.conditions.asphalt = grip;
      return run(20, { throttle: 1 }, () => car.speed > 27.8);
    };
    const stock = sprint(1, 1);
    expect(sprint(1.25, 1)).toBeLessThan(stock);
    expect(sprint(1, 0.5)).toBeGreaterThan(stock);
  });
});
