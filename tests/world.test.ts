import { beforeAll, describe, expect, it } from 'vitest';
import { addTileColliders, addSectionColliders } from '../src/world/colliders';
import { createWorld, initPhysics, PHYSICS_DT, RAPIER } from '../src/world/physicsWorld';
import { Stage } from '../src/world/stage';
import { STAGES } from '../src/world/stages';
import { buildSection, buildTile, finish, NEAR_SIZE, SECTION } from '../src/world/tile';
import { Streamer } from '../src/world/streamer';
import { Vehicle } from '../src/physics/vehicle';
import { IDLE } from './helpers';

beforeAll(initPhysics);

const spec = STAGES[0];
if (!spec) throw new Error('no stages');
const stage = new Stage(spec, false);
const { route } = stage;
const tileAt = (i: number) => finish(buildTile(stage, Math.floor(route.x(i) / NEAR_SIZE), Math.floor(route.z(i) / NEAR_SIZE), 'near'));

describe('terrain tiles', () => {
  it('neighbours share the same edge heights', () => {
    const a = finish(buildTile(stage, 3, 4, 'near'));
    const b = finish(buildTile(stage, 4, 4, 'near'));
    const n = a.cells + 1;
    for (let j = 0; j < n; j++) expect(a.heights[j * n + n - 1]).toBeCloseTo(b.heights[j * n] ?? NaN, 5);
  });

  it('grow plants beside the road, never on it', () => {
    let plants = 0;
    for (let i = 100; i < 1500; i += 60) {
      const tile = tileAt(i);
      for (const p of tile.plants) {
        const near = route.nearest(p.x, p.z);
        expect(near.distance).toBeGreaterThan(route.half(near.index) + 1.5);
        plants++;
      }
    }
    expect(plants).toBeGreaterThan(100);
  });
});

describe('road sections', () => {
  it('road mesh faces up', () => {
    const s = buildSection(stage, 4);
    const [a = 0, b = 0, c = 0] = s.index;
    const p = (i: number) => [s.position[i * 3] ?? 0, s.position[i * 3 + 2] ?? 0] as const;
    const [ax, az] = p(a);
    const [bx, bz] = p(b);
    const [cx, cz] = p(c);
    expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(0);
  });

  it('signs announce what is coming', () => {
    const kinds = new Set<string>();
    for (let n = 0; n * SECTION < route.count; n++) for (const s of buildSection(stage, n).signs) kinds.add(s.kind);
    for (const kind of ['animals', 'jump', 'narrow', 'left', 'right']) expect(kinds).toContain(kind);
  });

  it('nothing grows through a bridge', () => {
    const bridge = route.features.find((f) => f.kind === 'bridge');
    if (!bridge) throw new Error('no bridge');
    let onDeck = 0;
    for (const at of [bridge.from, bridge.to]) {
      const { grass } = tileAt(at);
      for (let i = 0; i < grass.length; i += 4) {
        const near = route.nearest(grass[i] ?? 0, grass[i + 2] ?? 0, 20);
        if (route.deck(near.index) && near.distance < route.half(near.index)) onDeck++;
      }
    }
    expect(onDeck).toBe(0);
  });

  it('a barrier stops the car', () => {
    const barrier = route.barriers.find((b) => b.kind !== 'bridge' && b.to - b.from > 16);
    if (!barrier) throw new Error('no barrier');
    const world = createWorld();
    const middle = Math.round((barrier.from + barrier.to) / 2);
    for (const n of [-1, 0, 1]) addSectionColliders(world, buildSection(stage, Math.floor(middle / SECTION) + n));
    addTileColliders(world, tileAt(middle));
    const car = new Vehicle(RAPIER, world, stage);
    const h = route.headingAt(middle) + (barrier.side * Math.PI) / 2;
    car.place(route.x(middle), route.z(middle), h);
    let farthest = 0;
    for (let i = 0; i < 240 * 4; i++) {
      car.step(PHYSICS_DT, { ...IDLE, throttle: 1 });
      world.step();
      const { x, z } = car.body.translation();
      farthest = Math.max(farthest, (x - route.x(middle)) * Math.sin(h) + (z - route.z(middle)) * Math.cos(h));
    }
    expect(farthest).toBeLessThan(barrier.offset + 0.6);
  });
});

describe('streamer', () => {
  it('loads around the car, then drops what is left behind', () => {
    const live = new Set<string>();
    const s = new Streamer(stage, { add: (c) => live.add(c.key), remove: (c) => live.delete(c.key) });
    s.loadAround(60, 250);
    const first = [...live];
    expect(first.length).toBeGreaterThan(10);
    const here = `near:${Math.floor(route.x(60) / NEAR_SIZE)}:${Math.floor(route.z(60) / NEAR_SIZE)}`;
    expect(live).toContain(here);
    for (let i = 60; i < 1800; i += 20) for (let k = 0; k < 10; k++) s.update(i, 4);
    expect(live).not.toContain(here);
    expect(live).toContain(`near:${Math.floor(route.x(1800) / NEAR_SIZE)}:${Math.floor(route.z(1800) / NEAR_SIZE)}`);
  });
});
