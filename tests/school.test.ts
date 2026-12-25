import { planRun } from '../src/game/event';
import { defaultProfile } from '../src/state/profile';
import { beforeAll, describe, expect, it } from 'vitest';
import { LESSONS, type LessonId, type LessonMoment, Trainer } from '../src/game/school';
import { StyleJudge } from '../src/game/style';
import { Damage } from '../src/physics/damage';
import type { DriveInput } from '../src/physics/vehicle';
import { parseProfile } from '../src/state/profile';
import { DEFAULT_BINDINGS } from '../src/input/bindings';
import { handbrakeKey, taskText } from '../src/ui/lessons';
import { PHYSICS_DT, initPhysics } from '../src/world/physicsWorld';
import type { PaceNote } from '../src/world/route';
import { Stage } from '../src/world/stage';
import { followRoad } from './driver';
import { makeCar } from './helpers';

beforeAll(initPhysics);

const still: LessonMoment = { speed: 0, heading: 0, handbrake: false, onRoad: true, airborne: false, index: 0, drifts: 0, lastDrift: 0 };
const lesson = (id: LessonId) => {
  const found = LESSONS.find((l) => l.id === id);
  if (!found) throw new Error(id);
  return found;
};
const bend = (index: number, grade: number): PaceNote => ({ index, kind: 'left', grade, long: false, length: 20 });

/** Drives a lesson with the real car on the real road. */
function attempt(id: LessonId, seconds: number, drive: (time: number, trainer: Trainer, road: Partial<DriveInput>, speed: number, slip: number, bend: number) => Partial<DriveInput>): Trainer {
  const l = lesson(id);
  const stage = new Stage(l.spec, l.spec.frozen === true, 1);
  const { car, world, run } = makeCar(stage);
  const pose = stage.startPose();
  car.place(pose.x, pose.z, pose.heading);
  const trainer = new Trainer(l, stage.route.notes);
  const style = new StyleJudge();
  let time = 0;
  run(seconds, () => {
    time += PHYSICS_DT;
    const { x: qx, y, z, w } = car.body.rotation();
    const p = car.body.translation();
    const v = car.body.linvel();
    const near = stage.road(p.x, p.z);
    const onRoad = near.distance < stage.route.half(near.index) + 1.5;
    const sideways = v.x * (1 - 2 * (y * y + z * z)) + v.y * 2 * (qx * y + z * w) + v.z * 2 * (qx * z - y * w);
    style.step(PHYSICS_DT, { forward: car.speed, sideways, airborne: car.wheels.every((k) => !k.grounded), onRoad });
    const index = near.index;
    const road = followRoad(stage, car).input;
    const input = trainer.finished ? { steer: 0, throttle: 0, brake: 0 } : drive(time, trainer, road, car.speed, Math.atan2(sideways, Math.max(car.speed, 1)), stage.route.curvature(index + 8));
    trainer.step(PHYSICS_DT, {
      speed: Math.hypot(v.x, v.z), heading: Math.atan2(2 * (qx * z + w * y), 1 - 2 * (qx * qx + y * y)), handbrake: (input.handbrake ?? 0) > 0.5,
      onRoad, airborne: car.wheels.every((k) => !k.grounded), index, drifts: style.drifts, lastDrift: style.lastDrift,
    });
    return input;
  });
  world.free();
  return trainer;
}

describe('rally school', () => {
  it('moves on when a task is done', () => {
    const t = new Trainer(lesson('handbrake'), []);
    t.step(0.1, { ...still, speed: 10 });
    expect(t.news()).toEqual([]);
    t.step(0.1, { ...still, speed: 15 });
    expect(t.news()).toEqual(['task']);
    expect(t.view).toMatchObject({ task: 1, tasks: 3, done: 0 });
  });

  it('counts a turn only while sliding on the handbrake', () => {
    const t = new Trainer(lesson('handbrake'), []);
    t.step(0.1, { ...still, speed: 15 });
    t.news();
    let heading = 0;
    const turn = (handbrake: boolean, seconds: number, rate: number): void => {
      for (let s = 0; s < seconds; s += 0.05) t.step(0.05, { ...still, speed: 10, handbrake, heading: (heading += rate * 0.05) });
    };
    turn(false, 3, 1);
    expect(t.news()).toEqual([]);
    // Two half turns with a straight between them are not one turn.
    turn(true, 0.5, 1.5);
    turn(false, 1, 0);
    turn(true, 0.5, 1.5);
    turn(false, 1, 0);
    expect(t.news()).toEqual([]);
    turn(true, 1.2, -1.6);
    expect(t.news()).toEqual(['task']);
  });

  it('wants bends driven cleanly, and not at walking pace', () => {
    const notes = [bend(100, 3), bend(200, 4), bend(300, 5), bend(400, 5), bend(500, 5)];
    const t = new Trainer(lesson('notes'), notes);
    const drive = (from: number, to: number, change: Partial<LessonMoment> = {}): void => {
      for (let i = from; i < to; i++) t.step(0.05, { ...still, index: i, speed: 16, ...change });
    };
    drive(0, 130);
    expect(t.news()).toEqual(['good']);
    drive(130, 230, { onRoad: false });
    expect(t.news()).toEqual(['wide']);
    drive(230, 330, { speed: 3 });
    expect(t.news()).toEqual(['slow']);
    drive(330, 410);
    t.crashed();
    drive(410, 430);
    expect(t.news()).toEqual(['wide']);
    expect(t.view.done).toBe(1);
    expect(t.view.advice).toBe(90);
  });

  it('starts the row of clean bends again after a mistake', () => {
    const notes = Array.from({ length: 30 }, (_, i) => bend(100 + i * 100, 4));
    const t = new Trainer(lesson('notes'), notes);
    let i = 0;
    const until = (to: number, onRoad = true): void => {
      for (; i < to; i++) t.step(0.05, { ...still, index: i, speed: 16, onRoad });
    };
    until(330);
    expect(t.view.task).toBe(1);
    until(530);
    expect(t.view.done).toBe(2);
    until(630, false);
    expect(t.view.done).toBe(0);
    until(1240);
    expect(t.finished).toBe(true);
    expect(t.news().at(-1)).toBe('finished');
  });

  it('teaches drifting in the mode that lets the car slide', () => {
    const profile = { ...defaultProfile('it'), mode: 'arcade' as const };
    expect(planRun({ kind: 'school', lesson: 'drift' }, profile, Math.random).mode).toBe('simcade');
    expect(planRun({ kind: 'school', lesson: 'notes' }, profile, Math.random).mode).toBeNull();
  });

  it('has a quiet road for every lesson', () => {
    for (const l of LESSONS) {
      const stage = new Stage(l.spec, l.spec.frozen === true, 7);
      expect(stage.roadside.between(0, stage.finish).cars.some((c) => c.wreck)).toBe(false);
      expect(stage.route.notes.some((n) => n.kind === 'animals' || n.kind === 'accident')).toBe(false);
    }
  });

  it('can be passed by reading the notes', () => {
    expect(attempt('notes', 150, (_, __, road) => road).finished).toBe(true);
  }, 30_000);

  it('can be passed with the handbrake', () => {
    let pulling = false;
    const t = attempt('handbrake', 90, (_, __, road, speed) => {
      if (speed > 17) pulling = true;
      if (speed < 2) pulling = false;
      return pulling ? { steer: 1, throttle: 0, brake: 0, handbrake: 1 } : { ...road, throttle: 1, brake: 0 };
    });
    expect(t.finished).toBe(true);
  }, 30_000);

  it('can be passed by drifting', () => {
    let until = 0;
    let next = 0;
    const t = attempt('drift', 200, (time, _, road, speed, slip, bend) => {
      if (time > next && Math.abs(bend) > 0.012 && speed > 12) {
        until = time + 2.6;
        next = time + 4;
      }
      if (time > until) return road;
      // Swing the tail out, then hold it there with the throttle.
      if (time < until - 2.1 && Math.abs(slip) < 0.3) return { steer: -Math.sign(bend), throttle: 0.2, handbrake: 1 };
      return { ...road, throttle: 1, brake: 0 };
    });
    expect(t.finished).toBe(true);
  }, 40_000);

  it('breaks the car much less than a race', () => {
    const impact = { dv: { x: 0, y: 0, z: -14 }, point: { x: 0, y: 0, z: 2 } };
    const [race, school] = [new Damage(1), new Damage(0.15)];
    race.apply(impact);
    school.apply(impact);
    expect(school.panels.front).toBeLessThan(race.panels.front * 0.5);
  });

  it('names the handbrake key in words', () => {
    expect(handbrakeKey(DEFAULT_BINDINGS, 'it')).toBe('barra spaziatrice');
    expect(handbrakeKey({ ...DEFAULT_BINDINGS, handbrake: ['KeyB'] }, 'it')).toBe('B');
  });

  it('remembers the lessons passed, and explains every task', () => {
    expect(parseProfile('{"lessons":["drift","nonsense"]}', 'it').lessons).toEqual(['drift']);
    for (const l of LESSONS) {
      for (const task of l.tasks) for (const language of ['it', 'en'] as const) expect(taskText(task, 'Space', language).length).toBeGreaterThan(20);
    }
  });
});

describe('drifts', () => {
  it('are counted when they end well', () => {
    const style = new StyleJudge();
    const step = (sideways: number, seconds: number): void => {
      for (let t = 0; t < seconds; t += 0.05) style.step(0.05, { forward: 15, sideways, airborne: false, onRoad: true });
    };
    step(6, 1);
    expect(style.drifts).toBe(0);
    step(0, 1);
    expect(style.drifts).toBe(1);
    expect(style.lastDrift).toBeGreaterThan(20);
  });
});

describe('the newer lessons', () => {
  it('measures a stop from the last moment at speed', () => {
    const t = new Trainer(lesson('braking'), []);
    const drive = (from: number, to: number, speed: number): void => {
      for (let i = from; i <= to; i++) t.step(0.05, { ...still, index: i, speed });
    };
    drive(0, 100, 21);
    drive(101, 160, 10);
    drive(160, 160, 0);
    expect(t.news()).toEqual(['long']);
    drive(160, 300, 21);
    drive(301, 330, 10);
    drive(330, 330, 0);
    expect(t.news()).toEqual(['task']);
  });

  it('counts a jump only after a clean landing', () => {
    const t = new Trainer(lesson('jumps'), []);
    const fly = (after: Partial<LessonMoment> = {}): void => {
      for (let i = 0; i < 10; i++) t.step(0.05, { ...still, speed: 20, airborne: true });
      for (let i = 0; i < 25; i++) t.step(0.05, { ...still, speed: 20, ...after });
    };
    fly({ onRoad: false });
    expect(t.news()).toEqual([]);
    fly();
    expect(t.news()).toEqual(['task']);
  });

  it('starts the exam again when the time runs out', () => {
    const t = new Trainer(lesson('exam'), []);
    const { within = 0 } = lesson('exam').tasks[0] ?? {};
    for (let s = 0; s < within + 0.2; s += 0.1) t.step(0.1, still);
    expect(t.news()).toEqual(['late']);
    expect(t.view.left).toBeGreaterThan(within - 1);
  });

  it('can stop, jump, and drive on snow with the real car', () => {
    let braking = false;
    const stop = (_: number, t: Trainer, road: Partial<DriveInput>, speed: number): Partial<DriveInput> => {
      const { goal, from = 0 } = t.view.goal;
      if (goal !== 'stop') return road;
      if (speed * 3.6 > from + 1) braking = true;
      if (speed < 0.3) braking = false;
      return braking ? { ...road, throttle: 0, brake: 1 } : { ...road, throttle: 1, brake: 0 };
    };
    expect(attempt('braking', 90, stop).finished).toBe(true);
    expect(attempt('snow', 160, stop).finished).toBe(true);
  }, 60_000);

  it('can be passed by jumping', () => {
    const t = attempt('jumps', 200, (_, __, road, speed, ___, bend) => ({ ...road, throttle: Math.abs(bend) < 0.006 && speed < 27 ? 1 : (road.throttle ?? 0), brake: Math.abs(bend) < 0.006 ? 0 : (road.brake ?? 0) }));
    expect(t.view).toMatchObject({ task: 1 });
    expect(t.finished).toBe(true);
  }, 40_000);
});
