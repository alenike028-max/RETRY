import { Quaternion, Vector3 } from 'three';
import { Group } from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { planRun } from '../src/game/event';
import { packPose, Remotes, unpackPose } from '../src/game/remotes';
import { defaultProfile } from '../src/state/profile';
import { createWorld, initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { gridPose } from '../src/game/rivals';
import { Stage } from '../src/world/stage';
import { STAGES } from '../src/world/stages';

beforeAll(initPhysics);

const spec = STAGES[0];
if (!spec) throw new Error('No stages');
const stage = new Stage(spec, false, 1);
const scene = { add: () => undefined, remove: () => undefined };
const others = [{ id: 'b', name: 'Bruno', place: 1 }, { id: 'c', name: 'Carla', place: 2 }];
const at = (x: number, z: number, vz = 0, index = 45, clock = 0) => packPose({ clock, index, position: { x, y: 1, z }, rotation: new Quaternion(), velocity: { x: 0, y: 0, z: vz }, spin: 0 });

function race(solid: boolean) {
  const world = createWorld();
  let clock = 0;
  const remotes = new Remotes(stage, world, scene, others, () => new Group(), solid, () => clock);
  const run = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds; t += PHYSICS_DT) {
      each?.();
      remotes.step(PHYSICS_DT, { index: 45, across: 0, speed: 0 });
      world.step();
      remotes.settle();
      clock += PHYSICS_DT;
    }
  };
  const [first] = remotes.cars;
  if (!first) throw new Error('No cars');
  return { remotes, run, first, now: () => clock };
}

describe('messages about where a car is', () => {
  it('come back as they were sent', () => {
    const pose = { clock: 12.5, index: 300, position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 1, z: 0, w: 0 }, velocity: { x: 4, y: 5, z: 6 }, spin: 0.5 };
    expect(unpackPose(packPose(pose))).toEqual(pose);
  });

  it('are ignored when they are broken', () => {
    expect(unpackPose(new ArrayBuffer(3))).toBeNull();
    expect(unpackPose(at(NaN, 0))).toBeNull();
    expect(unpackPose('testo')).toBeNull();
  });
});

describe('the starting grid', () => {
  it('has room for six cars on the road behind the line', () => {
    const places = [0, 1, 2, 3, 4, 5].map((i) => gridPose(stage, i));
    places.forEach((a, i) => {
      expect(stage.road(a.x, a.z).distance).toBeLessThan(stage.route.half(stage.start) - 0.6);
      for (const b of places.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2.3);
    });
  });
});

describe("other players' cars", () => {
  it('follow the messages smoothly, also between two of them', () => {
    const { remotes, run, first, now } = race(true);
    const start = first.position.z;
    let sent = -1;
    run(3, () => {
      if (now() - sent < 0.1) return;
      sent = now();
      remotes.receive('b', at(first.position.x, start + 20 * sent, 20, 45 + 20 * sent, sent));
    });
    expect(first.position.z).toBeGreaterThan(start + 57);
    expect(first.position.z).toBeLessThan(start + 63);
    expect(first.speed).toBeCloseTo(20, 0);
  });

  it('stay smooth and close to the truth on a slow connection that loses messages', () => {
    const { remotes, run, first, now } = race(true);
    const start = first.position.z;
    // A car that brakes and speeds up again: 10 to 30 m/s.
    const speed = (t: number): number => 20 + 10 * Math.sin(t * 0.9);
    const place = (t: number): number => start + 20 * t + (10 / 0.9) * (1 - Math.cos(t * 0.9));
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const post: { due: number; data: ArrayBuffer }[] = [];
    let [sent, before, worst, jolt] = [-1, 0, 0, 0];
    run(20, () => {
      const t = now();
      if (t - sent >= 0.05) {
        sent = t;
        // 120 ms on the way, up to 60 more by chance, and one message in ten lost.
        if (random() > 0.1) post.push({ due: t + 0.12 + random() * 0.06, data: at(first.position.x, place(t), speed(t), 45, t) });
      }
      for (const m of post.filter((p) => p.due <= t)) {
        remotes.receive('b', m.data);
        post.splice(post.indexOf(m), 1);
      }
      if (t > 2) {
        worst = Math.max(worst, Math.abs(first.position.z - place(t)));
        jolt = Math.max(jolt, Math.abs(first.body.linvel().z - before));
      }
      before = first.body.linvel().z;
    });
    expect(worst).toBeLessThan(1.5);
    // No faster change of speed in one step than the pull allows.
    expect(jolt).toBeLessThan(0.2);
  });

  it('jump when they are far from where they should be', () => {
    const { remotes, run, first } = race(true);
    remotes.receive('b', at(500, 900));
    run(0.1);
    expect(new Vector3().copy(first.position).distanceTo(new Vector3(500, 1, 900))).toBeLessThan(0.5);
  });

  it('disappear when their player has not been heard of for a while, and come back', () => {
    const { remotes, run, first } = race(true);
    remotes.receive('b', at(0, 0));
    run(0.1);
    expect(first.view.visible).toBe(true);
    run(7);
    expect(first.view.visible).toBe(false);
    remotes.receive('b', at(0, 0, 0, 45, 7.1));
    run(0.1);
    expect(first.view.visible).toBe(true);
  });

  it('tell who is ahead', () => {
    const { remotes, run } = race(false);
    remotes.receive('b', at(0, 0, 0, 80));
    remotes.receive('c', at(0, 0, 0, 20));
    run(0.05);
    expect(remotes.placeOf(45)).toBe(2);
    expect(remotes.nearest(45, 150)).toMatchObject({ name: 'Carla', gap: -25 });
  });
});

describe('the plan of a live race', () => {
  it('gives everybody the same road and a place of their own', () => {
    const runners = ['a', 'b', 'c'].map((id) => ({ id, name: id, car: 'yfour' }));
    const race = { round: 1, luck: 77, setup: { stage: 'lupo', weather: 'rain', mode: 'together', driving: 'simcade' }, runners } as const;
    const plans = runners.map(({ id }) => planRun({ kind: 'online', race: { ...race, me: id } }, defaultProfile('it'), Math.random));
    for (const plan of plans) expect(plan).toMatchObject({ spec: { id: 'lupo' }, weather: 'rain', luck: 77, mode: 'simcade', change: null, online: { solid: true } });
    expect(plans.map((p) => p.online?.place)).toEqual([0, 1, 2]);
    expect(plans[1]?.online?.others.map((o) => [o.id, o.place])).toEqual([['a', 0], ['c', 2]]);
  });
});
