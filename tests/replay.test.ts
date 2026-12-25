import { Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Director, type Shot } from '../src/game/director';
import { Tape, TAPE_RATE } from '../src/game/tape';
import { initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { Stage } from '../src/world/stage';
import { STAGES } from '../src/world/stages';
import { flat, makeCar } from './helpers';

beforeAll(initPhysics);

describe('tape of a run', () => {
  function record() {
    const { car, run, world } = makeCar(flat('gravel'));
    const tape = new Tape();
    const seen: { time: number; z: number; rpm: number; spin: number }[] = [];
    let time = 0;
    run(6, () => {
      time += PHYSICS_DT;
      const drive = { steer: 0.2, throttle: 1, brake: 0, handbrake: 0 };
      tape.record(time, time, car, drive);
      seen.push({ time, z: car.body.translation().z, rpm: car.drivetrain.rpm, spin: car.wheels[0]?.spin ?? 0 });
      return drive;
    });
    world.free();
    return { tape, seen };
  }

  it('puts the car back where it was, with the same revs and wheels', () => {
    const { tape, seen } = record();
    for (const s of seen.filter((_, i) => i % 97 === 0 && i > 0)) {
      if (s.time > tape.length) continue;
      const f = tape.at(s.time);
      expect(f.position.z).toBeCloseTo(s.z, 0);
      expect(Math.abs((f.wheels[0]?.spin ?? NaN) - s.spin)).toBeLessThan(12);
    }
    const late = tape.at(5);
    expect(late.drive).toMatchObject({ throttle: 1 });
    expect(late.drive.steer).toBeCloseTo(0.2);
    expect(late.gear).toBeGreaterThan(1);
    expect(late.velocity.length()).toBeGreaterThan(8);
    expect(late.raceTime).toBeCloseTo(5, 1);
  });

  it('keeps every frame of the run', () => {
    const { tape } = record();
    expect(tape.length).toBeGreaterThan(6 - 2 / TAPE_RATE);
    expect(tape.length).toBeLessThanOrEqual(6);
  });

  it('gives out each crash once, in order', () => {
    const { tape } = record();
    const impact = { dv: { x: 0, y: 0, z: -5 }, point: { x: 0, y: 0, z: 2 } };
    tape.hit(1, impact);
    tape.hit(2.5, impact);
    expect(tape.hits(0, 1)).toHaveLength(1);
    expect(tape.hits(1, 2)).toHaveLength(0);
    expect(tape.hits(2, 3)).toHaveLength(1);
  });

  it('does not smear the car across the map when it is put back on the road', () => {
    const { world, car } = makeCar(flat('gravel'));
    const tape = new Tape();
    const rest = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
    for (let t = PHYSICS_DT; t < 4; t += PHYSICS_DT) {
      if (Math.abs(t - 2) < PHYSICS_DT / 2) car.place(300, 0, 0);
      tape.record(t, t, car, rest);
    }
    for (let t = 1.8; t < 2.2; t += 0.004) {
      const { x } = tape.at(t).position;
      expect(x < 1 || x > 299).toBe(true);
      expect(tape.at(t).velocity.length()).toBeLessThan(1);
    }
    world.free();
  });
});

describe('replay director', () => {
  const [spec] = STAGES;
  if (!spec) throw new Error();
  const stage = new Stage(spec, false);
  const director = new Director(stage);
  const pose = (index: number) => {
    const p = stage.poseAt(index);
    return { position: new Vector3(p.x, stage.heightAt(p.x, p.z) + 0.5, p.z), rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.heading) };
  };

  it('changes shot often, and uses every kind of camera', () => {
    const shots: Shot[] = [];
    for (let i = stage.start; i < stage.finish; i += 5) {
      const shot = director.shotAt(i);
      if (shots.at(-1) !== shot) shots.push(shot);
    }
    expect(shots.length).toBeGreaterThan(20);
    expect(new Set(shots.map((s) => s.kind))).toEqual(new Set(['trackside', 'helicopter', 'drone', 'onboard']));
    expect(shots.filter((s) => s.kind === 'trackside').length).toBeGreaterThan(shots.length * 0.4);
  });

  it('keeps cameras above the ground and looking at the car', () => {
    for (const kind of ['trackside', 'helicopter', 'drone'] as const) {
      for (let i = stage.start + 20; i < stage.finish; i += 45) {
        const car = pose(i);
        const cam = director.view(kind, i, car, 3);
        expect(cam.position.y).toBeGreaterThan(stage.heightAt(cam.position.x, cam.position.z) + 0.8);
        expect(cam.at.distanceTo(car.position)).toBeLessThan(3);
        expect(cam.position.distanceTo(car.position)).toBeLessThan(130);
        expect(cam.position.distanceTo(car.position)).toBeGreaterThan(3);
        expect(cam.fov).toBeGreaterThan(5);
        expect(cam.fov).toBeLessThan(70);
      }
    }
  });

  it('puts trackside cameras beside the road, never on it', () => {
    for (let i = stage.start; i < stage.finish; i += 30) {
      const { x, z } = director.view('trackside', i, pose(i), 0).position;
      const near = stage.road(x, z);
      expect(near.distance).toBeGreaterThan(stage.route.half(near.index) + 1);
    }
  });
});
