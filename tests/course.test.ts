import { describe, expect, it } from 'vitest';
import { Course, type CourseEvent } from '../src/game/course';
import { Stage } from '../src/world/stage';
import { OPEN_WORLD, STAGES } from '../src/world/stages';

const spec = STAGES[0] ?? OPEN_WORLD;

/** Drives a line given as route points with an offset to the left of the road. */
function drive(stage: Stage, course: Course, points: readonly (readonly [index: number, across: number])[]): CourseEvent[] {
  const events: CourseEvent[] = [];
  const { route } = stage;
  const place = ([i, across]: readonly [number, number]): [number, number] => {
    const h = route.headingAt(i);
    return [route.x(i) + Math.cos(h) * across, route.z(i) - Math.sin(h) * across];
  };
  points.forEach((point, n) => {
    const [x, z] = place(point);
    const next = points[n + 1];
    const [tx, tz] = next ? place(next) : [x, z];
    const steps = Math.max(1, Math.round(Math.hypot(tx - x, tz - z)));
    for (let s = 0; s < steps; s++) events.push(...course.update(x + ((tx - x) * s) / steps, z + ((tz - z) * s) / steps));
  });
  return events;
}

const along = (from: number, to: number, across = 0): [number, number][] =>
  Array.from({ length: to - from + 1 }, (_, k) => [from + k, across]);

describe('checkpoints', () => {
  it.each(STAGES)('are spread along $id, on straight clear road', (s) => {
    const stage = new Stage(s, false);
    const gates = [];
    for (let n = 0; stage.checkpoint(n) < stage.finish; n++) gates.push(stage.checkpoint(n));
    expect(gates.length).toBeGreaterThanOrEqual(3);
    [stage.start, ...gates, stage.finish].forEach((at, i, all) => {
      const next = all[i + 1];
      if (next !== undefined) expect(next - at).toBeGreaterThan(350);
      if (next !== undefined) expect(next - at).toBeLessThan(1150);
    });
    for (const at of gates) expect(Math.abs(stage.route.curvature(at))).toBeLessThan(0.02);
  });

  it('keep coming in the open world', () => {
    const stage = new Stage(OPEN_WORLD, false);
    expect(stage.checkpoint(0)).toBeGreaterThan(stage.start + 500);
    expect(stage.checkpoint(1)).toBeGreaterThan(stage.checkpoint(0) + 500);
  });

  it('are reached in order by a car that stays on the road, then the finish', () => {
    const stage = new Stage(spec, false);
    const course = new Course(stage);
    const events = drive(stage, course, along(stage.start, stage.finish + 3));
    const splits = events.filter((e) => e.kind === 'split').map((e) => e.number);
    expect(splits).toEqual(splits.map((_, i) => i));
    expect(splits.length).toBeGreaterThanOrEqual(3);
    expect(events.filter((e) => e.kind !== 'split').map((e) => e.kind)).toEqual(['finish']);
  });

  it('send the car back when it drives around one', () => {
    const stage = new Stage(spec, false);
    const course = new Course(stage);
    const gate = stage.checkpoint(0);
    const events = drive(stage, course, [...along(gate - 60, gate - 30), ...along(gate - 20, gate + 20, 12), ...along(gate + 30, gate + 40)]);
    const [back] = events;
    if (back?.kind !== 'back') throw new Error('The car was not sent back');
    expect(back.index).toBeLessThan(gate);
    expect(back.index).toBeGreaterThan(gate - 60);
  });
});

describe('cutting', () => {
  const stage = new Stage(STAGES[1] ?? spec, false);
  const hairpin = stage.route.notes.find((n) => n.kind === 'hairpin' && n.index > 300);
  if (!hairpin) throw new Error('No hairpin to cut');
  const middle = hairpin.index + Math.round(hairpin.length / 2);

  it('a whole hairpin sends the car back to where it left the road', () => {
    const course = new Course(stage);
    const [from, to] = [middle - 55, middle + 55];
    const events = drive(stage, course, [...along(from - 20, from), [to, 0] as const, ...along(to, to + 5)]);
    const back = events.find((e) => e.kind === 'back');
    expect(back).toBeDefined();
    expect(Math.abs((back?.index ?? 0) - from)).toBeLessThan(15);
  });

  it('following the same hairpin costs nothing', () => {
    const course = new Course(stage);
    expect(drive(stage, course, along(middle - 70, middle + 70)).filter((e) => e.kind !== 'split')).toEqual([]);
  });

  it('running wide and coming back costs nothing', () => {
    const course = new Course(stage);
    const at = stage.checkpoint(0) - 40;
    expect(drive(stage, course, [...along(at - 60, at - 50), [at - 30, 9], ...along(at - 10, at)])).toEqual([]);
  });
});
