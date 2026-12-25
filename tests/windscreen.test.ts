import { describe, expect, it } from 'vitest';
import { Windscreen } from '../src/game/windscreen';

const DRY = { rain: 0, snow: 0, wipers: false };
function run(glass: Windscreen, seconds: number, air: Partial<typeof DRY>): number {
  let strokes = 0;
  for (let t = 0; t < seconds; t += 1 / 60) if (glass.update(1 / 60, { ...DRY, ...air })) strokes++;
  return strokes;
}

describe('windscreen', () => {
  it('gathers snow while the wipers are off, and keeps it outside their reach', () => {
    const glass = new Windscreen();
    run(glass, 20, { snow: 1 });
    expect(glass.snow).toBeGreaterThan(0.5);
    expect(glass.idle).toBeGreaterThan(19);
    run(glass, 3, { snow: 1, wipers: true });
    expect(glass.snow).toBeGreaterThan(0.5);
    expect(glass.idle).toBe(0);
  });

  it('melts and dries when the sky clears', () => {
    const glass = new Windscreen();
    run(glass, 30, { snow: 1 });
    run(glass, 3, { rain: 1 });
    expect(glass.water).toBeGreaterThan(0.6);
    run(glass, 60, {});
    expect(glass.snow).toBeLessThan(0.05);
    expect(glass.water).toBeLessThan(0.05);
  });

  it('wipes mud away over a few strokes, but only where the blades reach', () => {
    const glass = new Windscreen();
    glass.splash(0.8);
    expect(glass.mudSwept).toBe(0.8);
    const strokes = run(glass, 2.2, { wipers: true });
    expect(strokes).toBeGreaterThanOrEqual(4);
    expect(glass.mudSwept).toBeLessThan(0.1);
    expect(glass.mud).toBeGreaterThan(0.7);
  });

  it('washes mud off in the rain', () => {
    const glass = new Windscreen();
    glass.splash(0.8);
    run(glass, 20, { rain: 1 });
    expect(glass.mud).toBeLessThan(0.3);
  });

  it('parks the wipers at the end of the stroke when they are switched off', () => {
    const glass = new Windscreen();
    run(glass, 0.3, { wipers: true });
    expect(glass.phase).toBeGreaterThan(0);
    run(glass, 2, {});
    expect(glass.phase).toBe(0);
  });
});
