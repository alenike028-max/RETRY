import { Group, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/game/cars';
import { reachFor, sketch } from '../src/render/roadbook';
import { Route, START_INDEX } from '../src/world/route';
import { STAGES } from '../src/world/stages';

describe('sketch', () => {
  const stage = STAGES.find((s) => !s.endless);
  if (!stage) throw new Error('No stage');
  const route = new Route(stage);
  const end = START_INDEX + stage.length;

  it('fits the whole stage on the screen', () => {
    const { points } = sketch(route, START_INDEX, end, START_INDEX, 400, 240);
    expect(points.length).toBeGreaterThan(50);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(400);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(240);
    }
  });

  it('shows where the car is', () => {
    const { points, me } = sketch(route, START_INDEX, end, end, 400, 240);
    const last = points.at(-1) ?? [0, 0];
    expect(Math.hypot(me[0] - last[0], me[1] - last[1])).toBeLessThan(6);
  });

  it('draws left bends to the left', () => {
    const { points } = sketch(route, START_INDEX, end, START_INDEX, 400, 240);
    const cross = (a: readonly number[], b: readonly number[]): number => (a[0] ?? 0) * (b[1] ?? 0) - (a[1] ?? 0) * (b[0] ?? 0);
    const bend = route.notes.find((n) => n.kind === 'left' && n.length > 30);
    if (!bend) throw new Error('No left bend');
    const step = (end - START_INDEX) / (points.length - 1);
    const at = (i: number): readonly number[] => points[Math.round((i - START_INDEX) / step)] ?? [0, 0];
    const [a, b, c] = [at(bend.index - 25), at(bend.index + bend.length / 2), at(bend.index + bend.length + 25)];
    const line = (p: readonly number[], q: readonly number[]): number[] => [(q[0] ?? 0) - (p[0] ?? 0), (q[1] ?? 0) - (p[1] ?? 0)];
    // Y points down on a screen, so a turn to the left is negative.
    expect(cross(line(a, b), line(b, c))).toBeLessThan(0);
  });
});

describe('reachFor', () => {
  it('puts the wrist where it is wanted, however the car stands', () => {
    const car = new Group();
    car.position.set(40, 3, -20);
    car.quaternion.setFromAxisAngle(new Vector3(0.2, 1, 0.1).normalize(), 2);
    const [upper, fore, hand] = [new Group(), new Group(), new Group()];
    upper.position.set(0.2, 0.5, 0);
    fore.position.set(0, -0.28, 0);
    hand.position.set(0, -0.25, 0);
    car.add(upper);
    upper.add(fore);
    fore.add(hand);
    car.updateMatrixWorld(true);
    const wanted = car.localToWorld(new Vector3(0.1, 0.3, 0.3));
    reachFor([upper, fore, hand], wanted, new Vector3(1, -1, 0).applyQuaternion(car.quaternion));
    car.updateMatrixWorld(true);
    expect(hand.getWorldPosition(new Vector3()).distanceTo(wanted)).toBeLessThan(1e-4);
    expect(hand.getWorldQuaternion(new Quaternion()).length()).toBeCloseTo(1, 5);
  });
});

describe('co-driver seat', () => {
  // Front of the passenger's backrest at chest height, measured on the models.
  const BACKREST: Readonly<Record<string, number>> = { yfour: -0.38, rx20: -0.42, tr3: -0.4, hfour: -0.19 };
  it.each(CARS.filter((c) => c.model).map((c) => [c.id, c] as const))('%s keeps the back out of the seat', (id, car) => {
    const back = BACKREST[id] ?? NaN;
    expect((car.mate?.[2] ?? -1) - back).toBeGreaterThan(0.08);
    expect((car.mate?.[2] ?? -1) - back).toBeLessThan(0.24);
  });
});
