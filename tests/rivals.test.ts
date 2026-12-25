import { Group } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { newCup, rivalsOf } from '../src/game/cup';
import { timesAlong } from '../src/game/pace';
import { Vehicle } from '../src/physics/vehicle';
import { type RivalPlan, Rivals } from '../src/game/rivals';
import { createWorld, initPhysics, PHYSICS_DT, RAPIER } from '../src/world/physicsWorld';
import { Stage } from '../src/world/stage';
import { stageById } from '../src/world/customStage';

beforeAll(initPhysics);

const spec = stageById('mulini');
const scene = { add: () => undefined, remove: () => undefined };

function setUp(plans: readonly RivalPlan[], luck = 1) {
  const stage = new Stage(spec, false, luck);
  const world = createWorld();
  const rivals = new Rivals(stage, world, scene, plans, timesAlong(spec, 'sun'), () => new Group());
  const run = (seconds: number, player: (t: number) => { index: number; across: number; speed: number }, each?: () => void): void => {
    for (let i = 0; i < seconds / PHYSICS_DT; i++) {
      rivals.step(PHYSICS_DT, player(i * PHYSICS_DT));
      world.step();
      rivals.settle();
      each?.();
    }
  };
  return { stage, world, rivals, run };
}
const far = { index: -9999, across: 0, speed: 0 };
const plan = (change: Partial<RivalPlan> = {}): RivalPlan => ({ name: 'Rossi', time: 180, head: 0, ...change });

describe('rivals on the road', () => {
  it('drives the stage in the time of the standings, on the road', () => {
    const { stage, rivals, run, world } = setUp([plan()]);
    let finish = 0;
    let t = 0;
    run(200, () => far, () => {
      t += PHYSICS_DT;
      const [car] = rivals.cars;
      if (!car) return;
      if (!finish && car.index >= stage.finish) finish = t;
      const { x, y, z } = car.position;
      const near = stage.road(x, z);
      expect(near.distance).toBeLessThan(stage.route.half(near.index) + 0.4);
      expect(y - stage.heightAt(x, z)).toBeGreaterThan(0.4);
    });
    expect(Math.abs(finish - 180)).toBeLessThan(9);
    // It parks past the line instead of blocking it.
    expect(rivals.cars[0]?.index).toBeGreaterThan(stage.finish + 30);
    expect(rivals.cars[0]?.speed).toBeLessThan(0.5);
    world.free();
  }, 30_000);

  it('starts ahead of the player, or behind and later', () => {
    const { stage, rivals, run, world } = setUp([plan({ head: 10 }), plan({ head: -6 })]);
    const [first, second] = rivals.cars;
    expect(first?.index).toBeGreaterThan(stage.start + 40);
    expect(second?.index).toBeLessThan(stage.start);
    run(5, () => far);
    expect(second?.speed).toBeLessThan(0.1);
    run(5, () => far);
    expect(second?.speed).toBeGreaterThan(5);
    world.free();
  });

  it.each([['on a grid', { grid: 0 }], ['behind the player', { head: -1 }], ['in a lane', { lane: 1.8 }]] as const)('launches as hard as a rally car can: %s', (_, how) => {
    const { rivals, run, world } = setUp([plan(how)]);
    const [car] = rivals.cars;
    const from = car?.index ?? 0;
    run(3 - (car?.plan.head ?? 0), () => far);
    // The player's car reaches 100 km/h on gravel in 4.4 s, which is 28 m in the first three.
    expect((car?.index ?? 0) - from).toBeGreaterThan(24);
    expect((car?.index ?? 0) - from).toBeLessThan(34);
    expect(car?.speed).toBeGreaterThan(16);
    world.free();
  });

  it('gives back what the launch gained, so the standings stay true', () => {
    const { stage, rivals, run, world } = setUp([plan({ grid: 0, time: 170 })]);
    let [t, finish] = [0, 0];
    run(180, () => far, () => {
      t += PHYSICS_DT;
      if (!finish && (rivals.cars[0]?.index ?? 0) >= stage.finish) finish = t;
    });
    expect(Math.abs(finish - 170)).toBeLessThan(1.5);
    world.free();
  }, 30_000);

  it('is seen leaving during the countdown', () => {
    const { stage, world } = setUp([]);
    const times = timesAlong(spec, 'sun');
    const [early] = new Rivals(stage, world, scene, [plan({ head: 10 })], times, () => new Group(), 5).cars;
    const [late] = new Rivals(stage, world, scene, [plan({ head: 10 })], times, () => new Group()).cars;
    expect(early?.index).toBeLessThan((late?.index ?? 0) - 20);
    world.free();
  });

  it('announces a slow car once, before it is caught', () => {
    const { rivals, world } = setUp([plan({ head: 10 })]);
    const at = rivals.cars[0]?.index ?? 0;
    expect(rivals.catching(at - 200, 40)).toBeNull();
    expect(rivals.catching(at - 50, 1)).toBeNull();
    expect(rivals.catching(at - 50, 40)).toBe('Rossi');
    expect(rivals.catching(at - 45, 40)).toBeNull();
    world.free();
  });

  it('makes room for a faster player and says who was passed', () => {
    const { stage, rivals, run, world } = setUp([plan({ head: 6, time: 230 })]);
    const passes: unknown[] = [];
    let index = stage.start;
    let closest = Infinity;
    run(40, () => {
      index += 24 * PHYSICS_DT;
      return { index, across: 0, speed: 24 };
    }, () => {
      passes.push(...rivals.passes());
      const [car] = rivals.cars;
      if (!car) return;
      const p = { x: stage.route.x(index), z: stage.route.z(index) };
      closest = Math.min(closest, Math.hypot(car.position.x - p.x, car.position.z - p.z));
    });
    expect(passes).toEqual([{ name: 'Rossi', ahead: false }]);
    expect(closest).toBeGreaterThan(1.9);
    world.free();
  });

  it('does not run into a player who has stopped, and gets past', () => {
    const { stage, rivals, run, world } = setUp([plan({ head: 0 })]);
    const index = stage.start + 100;
    let closest = Infinity;
    run(40, () => ({ index, across: 1, speed: 0 }), () => {
      const [car] = rivals.cars;
      const h = stage.route.headingAt(index);
      if (car) closest = Math.min(closest, Math.hypot(car.position.x - stage.route.x(index) - Math.cos(h), car.position.z - stage.route.z(index) + Math.sin(h)));
    });
    expect(closest).toBeGreaterThan(1.9);
    expect(rivals.cars[0]?.index).toBeGreaterThan(index + 50);
    world.free();
  });

  it('drives around crashed cars', () => {
    for (const luck of [1, 2, 3]) {
      const { stage, rivals, run, world } = setUp([plan()], luck);
      const wrecks = stage.roadside.between(stage.start, stage.finish).cars.filter((c) => c.wreck);
      expect(wrecks.length).toBeGreaterThan(0);
      let closest = Infinity;
      run(100, () => far, () => {
        const p = rivals.cars[0]?.position;
        if (p) for (const w of wrecks) closest = Math.min(closest, Math.hypot(p.x - w.x, p.z - w.z));
      });
      expect(closest).toBeGreaterThan(2);
      world.free();
    }
  }, 30_000);

  it('gives way when it is hit, then goes on', () => {
    const { rivals, run, world } = setUp([plan({ head: 10 })]);
    run(3, () => far);
    const [car] = rivals.cars;
    if (!car) throw new Error();
    const across = car.across;
    const ram = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(car.position.x + 3, car.position.y, car.position.z).setLinvel(-12, 0, car.speed).setGravityScale(0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.6, 2).setMass(1200), ram);
    let most = 0;
    run(1, () => far, () => (most = Math.max(most, Math.abs(car.across - across))));
    world.removeRigidBody(ram);
    expect(most).toBeGreaterThan(0.3);
    run(6, () => far);
    expect(car.speed).toBeGreaterThan(6);
    world.free();
  });

  it("cannot be driven through by the player's own car", () => {
    const { stage, rivals, run, world } = setUp([plan({ head: 10 })]);
    const [car] = rivals.cars;
    if (!car) throw new Error('No car');
    run(3, () => far);
    const player = new Vehicle(RAPIER, world, stage);
    const h = stage.route.headingAt(Math.round(car.index));
    const [side, up] = [{ x: Math.cos(h), z: -Math.sin(h) }, car.position];
    // Level with the rival, three metres to its left, moving into it.
    player.place(up.x + side.x * 3, up.z + side.z * 3, h);
    const v = car.body.linvel();
    player.body.setLinvel({ x: v.x - side.x * 5, y: 0, z: v.z - side.z * 5 }, true);
    let least = Infinity;
    const input = { throttle: 0.5, brake: 0, steer: 0, handbrake: 0 };
    run(1.2, () => {
      player.step(PHYSICS_DT, input);
      return far;
    }, () => {
      const at = player.body.translation();
      least = Math.min(least, (at.x - car.position.x) * side.x + (at.z - car.position.z) * side.z);
    });
    expect(least).toBeLessThan(2.4);
    expect(least).toBeGreaterThan(1.4);
    world.free();
  });

  it.each([['wide', 9], ['puncture', 22]] as const)('loses time after a mistake: %s', (kind, lost) => {
    const { stage, rivals, run, world } = setUp([plan({ mishap: { kind, at: 0.4, lost } })]);
    const news: unknown[] = [];
    let finish = 0;
    let t = 0;
    let furthest = 0;
    run(225, () => far, () => {
      t += PHYSICS_DT;
      const [car] = rivals.cars;
      if (!car) return;
      news.push(...rivals.troubles());
      furthest = Math.max(furthest, Math.abs(car.across) - stage.route.half(Math.max(0, car.index)));
      if (!finish && car.index >= stage.finish) finish = t;
    });
    expect(Math.abs(finish - 180 - lost)).toBeLessThan(10);
    expect(news).toEqual([{ name: 'Rossi', kind }]);
    if (kind === 'wide') expect(furthest).toBeGreaterThan(0);
    world.free();
  }, 30_000);

  it('stops at the roadside when it retires, leaving room to pass', () => {
    const { stage, rivals, run, world } = setUp([plan({ mishap: { kind: 'retired', at: 0.4, lost: 0 } })]);
    run(110, () => far);
    const [car] = rivals.cars;
    if (!car) throw new Error();
    expect(car.stopped).toBe(true);
    expect(car.index).toBeLessThan(stage.finish - 200);
    expect(Math.abs(car.across)).toBeGreaterThan(stage.route.half(car.index) - 0.6);
    const at = car.index;
    rivals.makeRoom(at);
    run(3, () => ({ index: at - 10, across: 0, speed: 20 }));
    expect(car.index).toBeCloseTo(at, 0);
    world.free();
  }, 30_000);

  it('takes the times and drivers from the championship', () => {
    const cup = newCup('appennino', 'yfour', 77);
    const plans = rivalsOf(cup);
    expect(plans.length).toBeGreaterThanOrEqual(3);
    expect(new Set(plans.map((p) => p.name)).size).toBe(plans.length);
    expect(plans.some((p) => p.head > 0) && plans.some((p) => p.head < 0)).toBe(true);
    expect(rivalsOf(cup)).toEqual(plans);
  });
});
