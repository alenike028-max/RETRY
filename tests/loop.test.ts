import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../src/game/fixedStepper';
import { PoseBuffer } from '../src/game/poseBuffer';

describe('fixed stepper', () => {
  it('runs the same number of steps whatever the frame rate', () => {
    const count = (fps: number) => {
      const s = new FixedStepper(1 / 240);
      let steps = 0;
      for (let i = 0; i < fps * 2; i++) s.advance(1 / fps, () => steps++);
      return steps;
    };
    expect(Math.abs(count(60) - 480)).toBeLessThanOrEqual(1);
    expect(Math.abs(count(144) - 480)).toBeLessThanOrEqual(1);
  });

  it('returns the leftover fraction of a step', () => {
    const s = new FixedStepper(0.01);
    expect(s.advance(0.025, () => undefined)).toBeCloseTo(0.5);
  });

  it('drops time after a long stall instead of spiralling', () => {
    const s = new FixedStepper(1 / 240);
    let steps = 0;
    s.advance(5, () => steps++);
    expect(steps).toBeLessThanOrEqual(24);
  });
});

describe('pose buffer', () => {
  it('interpolates between the last two poses', () => {
    const b = new PoseBuffer();
    const q = new Quaternion();
    b.push({ x: 0, y: 0, z: 0 }, q);
    b.push({ x: 2, y: 0, z: 0 }, q.clone().setFromAxisAngle(new Vector3(0, 1, 0), 1));
    b.sample(0.25);
    expect(b.position.x).toBeCloseTo(0.5);
    expect(2 * Math.acos(b.rotation.w)).toBeCloseTo(0.25);
  });

  it('does not smear across a teleport', () => {
    const b = new PoseBuffer();
    b.push({ x: 0, y: 0, z: 0 }, new Quaternion());
    b.reset({ x: 100, y: 0, z: 0 }, new Quaternion());
    b.sample(0);
    expect(b.position.x).toBe(100);
  });
});
