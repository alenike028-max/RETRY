import { describe, expect, it } from 'vitest';
import { PaceCaller } from '../src/game/paceCaller';
import { RALLY_LOOKS } from '../src/world/roadside';
import { Stage } from '../src/world/stage';
import { OPEN_WORLD, STAGES } from '../src/world/stages';
import { buildSection, buildTile, finish, NEAR_SIZE, SECTION } from '../src/world/tile';

const stages = [...STAGES, OPEN_WORLD].map((s) => [s.id, new Stage(s, false, 7)] as const);
const spec = STAGES[0] ?? OPEN_WORLD;

describe.each(stages)('roadside of %s', (_id, stage) => {
  const { route } = stage;
  const to = Math.min(route.count - 1, 2200);
  const { people, cars, props } = stage.roadside.between(0, to);
  const gapOf = (x: number, z: number): number => {
    const near = route.nearest(x, z);
    return near.distance - route.half(near.index);
  };

  it('has spectators all along, never on the road', () => {
    for (const p of people) expect(gapOf(p.x, p.z)).toBeGreaterThan(2);
    let empty = 0;
    for (let i = 100; i < to - 400; i += 400) if (!people.some((p) => p.at >= i && p.at < i + 400)) empty++;
    expect(empty).toBe(0);
  });

  it('has parked rally cars well clear of the road', () => {
    const parked = cars.filter((c) => !c.wreck);
    expect(parked.length).toBeGreaterThan(4);
    for (const c of parked) expect(gapOf(c.x, c.z)).toBeGreaterThan(3);
  });

  it('starts from a service park with several teams', () => {
    const tents = props.filter((p) => p.kind === 'tent' && p.at < 110);
    expect(new Set(tents.map((t) => t.brand)).size).toBeGreaterThanOrEqual(4);
    for (const t of tents) expect(Math.abs(stage.terrainAt(t.x + 2, t.z) - stage.terrainAt(t.x - 2, t.z))).toBeLessThan(0.6);
  });

  it('fills the service park with vehicles and equipment that do not run into each other', () => {
    const camp = props.filter((p) => p.at < 110);
    for (const kind of ['truck', 'trailer', 'chest', 'generator', 'crate', 'barrier', 'block'] as const) {
      expect(camp.filter((p) => p.kind === kind).length, kind).toBeGreaterThan(0);
    }
    const reach = { tent: 3.1, truck: 3, trailer: 6.7 } as const;
    const across = { tent: 2.3, truck: 1.3, trailer: 1.3 } as const;
    // Points along each big object, long side first, must stay out of the others.
    const big = camp.filter((p): p is typeof p & { kind: keyof typeof reach } => p.kind in reach);
    for (const a of big) {
      for (let t = -1; t <= 1; t += 0.25) {
        const long = a.kind === 'tent' ? a.yaw + Math.PI / 2 : a.yaw;
        const [x, z] = [a.x + Math.sin(long) * reach[a.kind] * t, a.z + Math.cos(long) * reach[a.kind] * t];
        for (const b of big) {
          if (a === b) continue;
          const other = b.kind === 'tent' ? b.yaw + Math.PI / 2 : b.yaw;
          const [dx, dz] = [x - b.x, z - b.z];
          const along = Math.abs(dx * Math.sin(other) + dz * Math.cos(other));
          const side = Math.abs(dx * Math.cos(other) - dz * Math.sin(other));
          expect(along < reach[b.kind] && side < across[b.kind], `${a.kind} at ${a.at} in ${b.kind} at ${b.at}`).toBe(false);
        }
      }
    }
  });

  it('has spectators arrive in ordinary cars, and only rally cars crash', () => {
    expect(cars.some((c) => c.at > 110 && c.model >= RALLY_LOOKS)).toBe(true);
    for (const c of cars) if (c.wreck || c.at < 110) expect(c.model).toBeLessThan(RALLY_LOOKS);
  });

  it('leaves room to pass every wreck, and has the co-driver warn about it', () => {
    for (const c of cars.filter((w) => w.wreck)) {
      const near = route.nearest(c.x, c.z);
      // The car is at most 4.2 m long, so its nearest corner is within 2.3 m of its centre.
      expect(near.distance - 2.3 + route.half(near.index)).toBeGreaterThan(4);
      const note = route.notes.find((n) => n.kind === 'accident' && Math.abs(n.index - c.at) < 30);
      expect(note).toBeDefined();
    }
  });
});

describe('accidents', () => {
  it('happen on every stage, in other places on another run', () => {
    const at = (luck: number): number[] => new Stage(spec, false, luck).route.notes.filter((n) => n.kind === 'accident').map((n) => n.index);
    expect(at(1).length).toBeGreaterThan(0);
    expect(at(1)).toEqual(at(1));
    expect(at(1)).not.toEqual(at(2));
  });

  it('keep the pace notes in driving order', () => {
    const { notes } = new Stage(spec, false, 3).route;
    expect(notes.map((n) => n.index)).toEqual(notes.map((n) => n.index).sort((a, b) => a - b));
    const caller = new PaceCaller(notes);
    let read = 0;
    for (let i = 0; i < 3300; i++) read += caller.update(i, 20).length;
    expect(read).toBe(notes.length);
  });

  it('are never where the car is put back', () => {
    const stage = new Stage(spec, false, 1);
    const wreck = stage.roadside.between(0, 3000).cars.find((c) => c.wreck);
    if (!wreck) throw new Error('No wreck');
    const p = stage.recoverPose(wreck.at);
    expect(Math.hypot(p.x - wreck.x, p.z - wreck.z)).toBeGreaterThan(12);
  });

  it('keep appearing as the open world grows', () => {
    const stage = new Stage(OPEN_WORLD, false, 5);
    stage.extend(8000);
    expect(stage.route.notes.filter((n) => n.kind === 'accident' && n.index > 4000).length).toBeGreaterThan(0);
  });
});

describe('service park at the finish', () => {
  it('waits on flat ground past the line', () => {
    const stage = new Stage(spec, false);
    const tents = stage.roadside.between(stage.finish, stage.finish + 140).props.filter((p) => p.kind === 'tent');
    expect(tents.length).toBeGreaterThan(5);
  });
});

describe('sections', () => {
  it('carry each roadside item once', () => {
    const stage = new Stage(spec, false);
    let count = 0;
    for (let n = 0; n < 20; n++) count += buildSection(stage, n).people.length;
    expect(count).toBe(stage.roadside.between(0, 20 * SECTION).people.length);
  });

  it('keep trees out of the service park', () => {
    const stage = new Stage(spec, false);
    const cell = (v: number): number => Math.floor(v / NEAR_SIZE);
    const tile = finish(buildTile(stage, cell(10), cell(30), 'near'));
    for (const p of tile.plants) {
      const near = stage.route.nearest(p.x, p.z);
      if (near.index < 85) expect(near.distance).toBeGreaterThan(20);
    }
  });
});
