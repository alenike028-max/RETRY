import { describe, expect, it } from 'vitest';
import { Drivetrain, engineTorque, gearRatio, TOP_GEAR } from '../src/physics/drivetrain';

describe('drivetrain', () => {
  it('interpolates the torque curve', () => {
    expect(engineTorque(4000)).toBe(425);
    expect(engineTorque(3500)).toBeCloseTo(405);
    expect(engineTorque(500)).toBe(170);
  });

  it('has a negative reverse ratio and a neutral gear', () => {
    expect(gearRatio(-1)).toBeLessThan(0);
    expect(gearRatio(0)).toBe(0);
  });

  it('refuses reverse at speed and over-revving downshifts', () => {
    const d = new Drivetrain();
    d.gear = 0;
    expect(d.requestShift(-1, 20)).toBe(false);
    d.gear = 5;
    expect(d.requestShift(-1, 55)).toBe(false);
    expect(d.requestShift(-1, 30)).toBe(true);
  });

  it('does not hunt between gears at constant speed', () => {
    for (let speed = 2; speed < 55; speed += 0.5) {
      const d = new Drivetrain();
      const seen: number[] = [];
      for (let i = 0; i < 2400; i++) {
        d.autoShift(speed, 1);
        d.update(1 / 240, 1, speed / 0.32, false);
        seen.push(d.gear);
      }
      expect(new Set(seen.slice(-600)).size).toBe(1);
      expect(d.gear).toBeLessThanOrEqual(TOP_GEAR);
    }
  });
});
