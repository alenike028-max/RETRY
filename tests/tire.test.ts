import { describe, expect, it } from 'vitest';
import { SURFACES } from '../src/physics/surfaces';
import { evaluateTire, gripCurve, loadedFriction } from '../src/physics/tire';

describe('tyre model', () => {
  it.each(Object.entries(SURFACES))('%s peaks at normalised slip 1', (_id, s) => {
    expect(gripCurve(0, s.shape)).toBe(0);
    expect(gripCurve(1, s.shape)).toBeCloseTo(1, 6);
    expect(gripCurve(0.5, s.shape)).toBeLessThan(1);
    expect(gripCurve(5, s.shape)).toBeLessThan(1);
  });

  it('loses relatively more grip when sliding on asphalt than on gravel', () => {
    expect(gripCurve(6, SURFACES.asphalt.shape)).toBeLessThan(gripCurve(6, SURFACES.gravel.shape));
  });

  it('reduces friction as load rises', () => {
    expect(loadedFriction(1, 6000, 3000)).toBeLessThan(loadedFriction(1, 3000, 3000));
  });

  it('stays finite at standstill', () => {
    const t = evaluateTire(SURFACES.asphalt, 1, 3000, 3000, 0, 0, 0);
    expect(Object.values(t).every(Number.isFinite)).toBe(true);
  });

  it('never exceeds the friction limit under combined slip', () => {
    for (const [vl, va, ws] of [[20, 5, 20], [20, 0, 40], [30, 10, 0], [1, 1, 15]] as const) {
      const t = evaluateTire(SURFACES.gravel, 1, 3000, 3000, vl, va, ws);
      const force = Math.hypot(t.stiffnessLong * (ws - vl), t.stiffnessLat * va);
      expect(force).toBeLessThanOrEqual(t.limit * 1.0001);
    }
  });
});
