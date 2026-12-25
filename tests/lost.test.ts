import { describe, expect, it } from 'vitest';
import { GapTrace } from '../src/game/lost';
import type { PaceNote } from '../src/world/route';

const bend = (index: number, grade: number): PaceNote => ({ index, kind: 'left', grade, long: false, length: 30 });

/** Drives past the ghost, losing time as told. */
function trace(gapAt: (index: number) => number | null, start = 45, finish = 1645): GapTrace {
  const t = new GapTrace(start);
  for (let i = start; i <= finish; i += 3) t.add(i, gapAt(i));
  return t;
}

describe('where time went', () => {
  it('finds the stretch in which time was lost, and its tightest bend', () => {
    // A second and a half goes between 600 and 700 m.
    const t = trace((i) => 1.5 * Math.min(1, Math.max(0, (i - 645) / 100)));
    const all = t.stretches(1645, [bend(300, 2), bend(680, 5), bend(700, 3)]);
    const worst = all.reduce((a, b) => (b.change > a.change ? b : a));
    expect(worst.change).toBeCloseTo(1.5, 1);
    expect(worst.from).toBeLessThanOrEqual(645);
    expect(worst.to).toBeGreaterThanOrEqual(745);
    expect(worst.note?.grade).toBe(3);
  });

  it('covers the whole stage, and adds up to the final gap', () => {
    const all = trace((i) => (i - 45) / 800).stretches(1645, []);
    expect(all[0]?.from).toBe(45);
    expect(all.at(-1)?.to).toBe(1645);
    all.slice(1).forEach((s, i) => expect(s.from).toBe(all[i]?.to));
    expect(all.reduce((sum, s) => sum + s.change, 0)).toBeCloseTo(2, 1);
  });

  it('says nothing without a ghost', () => {
    expect(trace(() => null).stretches(1645, [])).toEqual([]);
  });

  it('bridges places where the ghost never went, and going back', () => {
    const t = trace((i) => (i > 800 && i < 900 ? null : 1));
    t.add(500, 9);
    const all = t.stretches(1645, []);
    expect(all.reduce((sum, s) => sum + s.change, 0)).toBeCloseTo(1, 1);
  });
});
