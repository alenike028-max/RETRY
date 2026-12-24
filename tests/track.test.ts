import { beforeAll, describe, expect, it } from 'vitest';
import { SECTORS, TestTrack, WORLD_HALF } from '../src/world/track';
import { addTerrainCollider, createWorld, initPhysics, RAPIER } from '../src/world/physicsWorld';
import { makeCar } from './helpers';

const track = new TestTrack();
beforeAll(initPhysics);

describe('test track', () => {
  it('offers every surface in order', () => {
    SECTORS.forEach((surface, i) => {
      const s = track.spawn(i);
      expect(track.surfaceAt(s.x, s.z)).toBe(surface);
    });
  });

  it('keeps separate parts of the circuit apart', () => {
    const n = track.points.length;
    let min = Infinity;
    for (let i = 0; i < n; i += 4) {
      for (let j = i + 90; j < n; j += 4) {
        if (n - j + i < 90) continue;
        const a = track.point(i);
        const b = track.point(j);
        min = Math.min(min, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
    expect(min).toBeGreaterThan(45);
  });

  it('has no steps along the road', () => {
    track.points.forEach((p, i) => {
      const q = track.point(i + 1);
      expect(Math.abs(track.heightAt(p.x, p.z) - track.heightAt(q.x, q.z))).toBeLessThan(0.2);
    });
  });

  it('collider matches the terrain, including axis order', () => {
    const world = createWorld();
    addTerrainCollider(world, track, WORLD_HALF, 340);
    world.step();
    // Offsets keep rays off triangle seams, where a zero-width ray can miss.
    for (const [x, z] of [[100.3, -200.2], [-200.3, 100.2], [60.3, 250.2], [-10.3, 5.2]] as const) {
      const hit = world.castRay(new RAPIER.Ray({ x, y: 500, z }, { x: 0, y: -1, z: 0 }), 1000, true);
      expect(500 - (hit?.timeOfImpact ?? 0)).toBeCloseTo(track.heightAt(x, z), 0);
    }
  });

  it.each(['arcade', 'simcade'] as const)('a simple driver completes a lap in %s', (mode) => {
    const { car, run } = makeCar(track);
    car.mode = mode;
    const s = track.spawn(0);
    car.place(s.x, s.z, s.heading);
    let progress = 0;
    let last = track.road(s.x, s.z).index;
    let offRoad = 0;
    const n = track.points.length;
    const time = run(
      240,
      () => {
        const p = car.body.translation();
        const q = track.road(p.x, p.z);
        const { index, distance } = q;
        progress += ((index - last + n * 1.5) % n) - n / 2;
        last = index;
        offRoad = Math.max(offRoad, distance);
        const v = Math.max(car.speed, 1);
        const target = track.point(index + 7 + v * 0.45);
        const r = car.body.rotation();
        const fx = 2 * (r.x * r.z + r.w * r.y);
        const fz = 1 - 2 * (r.x * r.x + r.y * r.y);
        const dx = target.x - p.x;
        const dz = target.z - p.z;
        const error = Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz);
        const wanted = 13;
        return {
          steer: Math.max(-1, Math.min(1, -error * 3)),
          throttle: v < wanted ? 0.6 : 0,
          brake: v > wanted + 2 ? 0.4 : 0,
        };
      },
      () => progress > n,
    );
    expect(time).toBeLessThan(200);
    expect(offRoad).toBeLessThan(6);
  });
});
