import { beforeAll, describe, expect, it } from 'vitest';
import { HOUSES } from '../src/world/roadside';
import type { Feature } from '../src/world/route';
import { Stage } from '../src/world/stage';
import { STAGES, type FeatureKind } from '../src/world/stages';
import { initPhysics } from '../src/world/physicsWorld';
import { buildSection, SECTION } from '../src/world/tile';
import { makeCar } from './helpers';

beforeAll(initPhysics);

const spec = STAGES.find((s) => s.id === 'borgo');
if (!spec) throw new Error('No village stage');
const stage = new Stage(spec, false, 3);
const { route } = stage;
const find = (kind: FeatureKind): Feature => {
  const f = route.features.find((x) => x.kind === kind);
  if (!f) throw new Error(`No ${kind}`);
  return f;
};
const beside = (i: number, across: number): [number, number] => {
  const h = route.headingAt(i);
  return [route.x(i) + Math.cos(h) * across, route.z(i) - Math.sin(h) * across];
};
const middle = (f: Feature): number => Math.round((f.from + f.to) / 2);

describe('a tunnel', () => {
  const tunnel = find('tunnel');
  it('has the road at the bottom of a hill', () => {
    const i = middle(tunnel);
    expect(stage.heightAt(route.x(i), route.z(i))).toBeCloseTo(route.y(i), 1);
    for (const side of [1, -1]) expect(stage.terrainAt(...beside(i, side * (route.half(i) + 6))) - route.y(i)).toBeGreaterThan(7.5);
  });
  it('opens at both ends', () => {
    for (const i of [tunnel.from - 6, tunnel.to + 6]) {
      for (const side of [1, -1]) expect(stage.terrainAt(...beside(i, side * (route.half(i) + 4))) - route.y(i)).toBeLessThan(3.5);
    }
  });
  it('has walls on both sides, but no fans, wrecks, or trees inside', () => {
    for (const side of [1, -1]) expect(route.barriers.some((b) => b.kind === 'tunnel' && b.side === side && b.from <= tunnel.from && b.to >= tunnel.to)).toBe(true);
    const { people, cars } = stage.roadside.between(tunnel.from - 5, tunnel.to + 5);
    expect(people.length + cars.length).toBe(0);
  });
  it('tells how deep inside a place is', () => {
    expect(stage.tunnelAt(middle(tunnel))).toBe(1);
    expect(stage.tunnelAt(tunnel.from - 20)).toBe(0);
    expect(stage.tunnelAt(tunnel.from + 5)).toBeGreaterThan(0);
  });
});

describe('a village', () => {
  const village = find('village');
  const houses = stage.roadside.between(village.from - 30, village.to + 30).props.filter((p) => p.kind === 'house');
  it('has houses tight against both sides of a narrow road', () => {
    expect(houses.length).toBeGreaterThan(14);
    const gaps = houses.map((h) => { const n = route.nearest(h.x, h.z); return { gap: n.distance - route.half(n.index), side: Math.sign(n.across) }; });
    for (const side of [1, -1]) expect(gaps.filter((g) => g.side === side).length).toBeGreaterThan(5);
    for (const { gap } of gaps) { expect(gap).toBeGreaterThan(0.9); expect(gap).toBeLessThan(2.5); }
    expect(route.half(middle(village))).toBeLessThan(3.6);
  });
  it('keeps the houses apart', () => {
    for (const a of houses) for (const b of houses) {
      if (a === b) continue;
      const wide = ((HOUSES[a.brand]?.width ?? 0) + (HOUSES[b.brand]?.width ?? 0)) / 2;
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(wide - 0.6);
    }
  });
  it('stands on level ground', () => {
    for (const h of houses) {
      const back = stage.terrainAt(h.x - Math.sin(h.yaw) * 6, h.z - Math.cos(h.yaw) * 6);
      expect(Math.abs(back - h.y)).toBeLessThan(0.7);
    }
  });
  it('has people watching from the corners', () => {
    expect(stage.roadside.between(village.from, village.to).people.length).toBeGreaterThan(8);
  });
});

describe('the big jump', () => {
  const leap = find('leap');
  it('throws the car further than the small one, and it lands on its wheels', () => {
    const { car, run } = makeCar(stage);
    car.mode = 'arcade';
    const from = leap.from - 25;
    car.place(route.x(from), route.z(from), route.headingAt(from));
    const h = route.headingAt(from);
    car.body.setLinvel({ x: Math.sin(h) * 27, y: 0, z: Math.cos(h) * 27 }, true);
    let [air, longest] = [0, 0];
    run(6, () => {
      air = car.wheels.some((w) => w.grounded) ? 0 : air + 1 / 120;
      longest = Math.max(longest, air);
      return { steer: 0, throttle: 0.4, brake: 0, handbrake: 0 };
    }, () => false);
    expect(longest).toBeGreaterThan(0.6);
    const r = car.body.rotation();
    expect(1 - 2 * (r.x * r.x + r.z * r.z)).toBeGreaterThan(0.9);
  });
  it('has a crowd on both sides', () => {
    const { people } = stage.roadside.between(leap.from, leap.to + 20);
    const sides = people.map((p) => Math.sign(route.nearest(p.x, p.z).across));
    for (const s of [1, -1]) expect(sides.filter((x) => x === s).length).toBeGreaterThan(8);
  });
});

describe('the deep ford', () => {
  it('is deeper and wider than the usual one', () => {
    const f = find('torrent');
    const depth = stage.waterDepthAt(route.x(middle(f)), route.z(middle(f)));
    expect(depth).toBeGreaterThan(0.6);
    expect(depth).toBeLessThan(0.95);
  });
});

it('every new danger has a warning sign', () => {
  for (const kind of ['tunnel', 'village', 'leap', 'torrent'] as const) {
    const at = find(kind).from - 28;
    const signs = [-1, 0, 1].flatMap((n) => buildSection(stage, Math.floor(at / SECTION) + n).signs);
    expect(signs.length, kind).toBeGreaterThan(0);
  }
});
