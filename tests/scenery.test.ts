import { describe, expect, it } from 'vitest';
import { STILL } from '../src/world/fauna';
import type { PropKind } from '../src/world/roadside';
import { Stage } from '../src/world/stage';
import { OPEN_WORLD, STAGES, weatherOn } from '../src/world/stages';
import { buildSection, buildTile, finish, NEAR_SIZE } from '../src/world/tile';

const HOUSES: readonly PropKind[] = ['cabin', 'izba', 'barn'];
const stages = [...STAGES, OPEN_WORLD].map((s) => [s.id, new Stage(s, false, 7)] as const);

describe.each(stages)('scenery of %s', (_id, stage) => {
  const { route } = stage;
  const { props, people } = stage.roadside.between(0, Math.min(route.count - 1, 3000));
  const gapOf = (x: number, z: number): number => {
    const near = route.nearest(x, z, 60);
    return near.distance - route.half(near.index);
  };

  it('has mechanics at work in the service park', () => {
    const crew = people.filter((p) => p.at < 110 && p.team !== undefined);
    expect(crew.filter((p) => p.mood === 'work').length).toBeGreaterThan(8);
    // Some lean over a car, some fetch tyres.
    const cars = stage.roadside.between(0, 110).cars.filter((c) => !c.wreck);
    const menders = crew.filter((p) => p.mood === 'mend');
    expect(menders.length).toBeGreaterThan(5);
    for (const m of menders) {
      const near = Math.min(...cars.map((c) => Math.hypot(c.x - m.x, c.z - m.z)));
      expect(near).toBeGreaterThan(1);
      expect(near).toBeLessThan(3);
      const car = cars.find((c) => Math.hypot(c.x - m.x, c.z - m.z) === near);
      // They face it.
      if (car) expect(Math.sin(m.yaw) * (car.x - m.x) + Math.cos(m.yaw) * (car.z - m.z)).toBeGreaterThan(0.5);
    }
    expect(crew.filter((p) => p.mood === 'carry').length).toBeGreaterThan(3);
    // Everyone wears the colours of the nearest tent.
    const tents = props.filter((p) => p.kind === 'tent' && p.at < 110);
    for (const p of crew) {
      const [own] = tents.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      expect(own?.brand).toBe(p.team);
    }
  });

  it('keeps houses and hay clear of the road, on fairly level ground', () => {
    for (const p of props.filter((o) => HOUSES.includes(o.kind) || o.kind === 'hay')) {
      const reach = p.kind === 'hay' ? 1 : 5;
      for (const [dx, dz] of [[reach, reach], [-reach, reach], [reach, -reach], [-reach, -reach]] as const) {
        expect(gapOf(p.x + dx, p.z + dz), p.kind).toBeGreaterThan(3);
        if (reach === 5) expect(Math.abs(stage.terrainAt(p.x + dx, p.z + dz) - p.y)).toBeLessThan(1.8);
      }
    }
  });

  it('grows no trees inside houses', () => {
    for (const p of props.filter((o) => HOUSES.includes(o.kind)).slice(0, 4)) {
      const tile = finish(buildTile(stage, Math.floor(p.x / NEAR_SIZE), Math.floor(p.z / NEAR_SIZE), 'near'));
      for (const plant of tile.plants) expect(Math.hypot(plant.x - p.x, plant.z - p.z)).toBeGreaterThan(4);
    }
  });

  it('only shows animals that live there', () => {
    const allowed: readonly PropKind[] = STILL[stage.spec.biome];
    for (const p of props) if (['goat', 'bighorn', 'moose', 'fox'].includes(p.kind)) expect(allowed).toContain(p.kind);
  });
});

it('has houses, hay, and animals along the green stages', () => {
  const kinds = new Set(stages.flatMap(([, s]) => s.roadside.between(0, Math.min(s.route.count - 1, 4000)).props.map((p) => p.kind)));
  for (const kind of [...HOUSES, 'hay', 'goat', 'bighorn', 'moose', 'fox']) expect(kinds).toContain(kind);
});

it('barrier pieces know which side of the road they are on', () => {
  const stage = new Stage(STAGES[1] ?? OPEN_WORLD, false);
  let seen = 0;
  for (let n = 0; n < 60; n++) {
    for (const b of buildSection(stage, n).barriers) {
      const near = stage.route.nearest(b.x, b.z);
      if (near.distance > 7) continue;
      expect(Math.sign(near.across)).toBe(b.side);
      seen++;
    }
  }
  expect(seen).toBeGreaterThan(50);
});

it('barrier pieces join up along bends', () => {
  const stage = new Stage(STAGES[1] ?? OPEN_WORLD, false);
  let bends = 0;
  for (let n = 0; n < 60; n++) {
    const { barriers } = buildSection(stage, n);
    barriers.forEach((b, i) => {
      const next = barriers[i + 1];
      if (!next || next.side !== b.side || Math.hypot(next.x - b.x, next.z - b.z) > 3.5) return;
      const end = (s: typeof b, sign: number): [number, number] => [s.x + (Math.sin(s.yaw) * s.length * sign) / 2, s.z + (Math.cos(s.yaw) * s.length * sign) / 2];
      const [a, c] = [end(b, 1), end(next, -1)];
      expect(Math.hypot(a[0] - c[0], a[1] - c[1])).toBeLessThan(0.05);
      if (Math.abs(b.length - 2) > 0.1) bends++;
    });
  }
  expect(bends).toBeGreaterThan(10);
});

describe('snow stage', () => {
  const lake = STAGES.find((s) => s.id === 'bianco') ?? OPEN_WORLD;
  const forest = STAGES[0] ?? OPEN_WORLD;

  it('is white in any weather', () => {
    const stage = new Stage(lake, false);
    expect(stage.snowy).toBe(true);
    const { x, z } = stage.poseAt(200);
    expect(stage.surfaceAt(x + 14, z)).toBe('snow');
  });

  it('gets snow instead of rain', () => {
    expect(weatherOn(lake, 'rain')).toBe('snow');
    expect(weatherOn(lake, 'night')).toBe('night');
    expect(weatherOn(forest, 'rain')).toBe('rain');
  });
});

it('gathers fans at the foot of the podium, off the road', () => {
  const [spec] = STAGES;
  if (!spec) throw new Error('no stages');
  const stage = new Stage(spec, false, 7);
  const podium = stage.roadside.podium();
  if (!podium) throw new Error('no podium');
  const near = stage.roadside.between(stage.finish, stage.finish + 90).people.filter((p) => Math.hypot(p.x - podium.x, p.z - podium.z) < 5 && p.team === undefined);
  expect(near.length).toBeGreaterThan(10);
  for (const p of near) {
    expect(Math.sin(p.yaw) * (podium.x - p.x) + Math.cos(p.yaw) * (podium.z - p.z)).toBeGreaterThan(0);
    const road = stage.route.nearest(p.x, p.z, stage.finish);
    expect(road.distance).toBeGreaterThan(stage.route.half(road.index) + 1);
  }
  expect(new Stage(OPEN_WORLD, false, 7).roadside.podium()).toBeNull();
});
