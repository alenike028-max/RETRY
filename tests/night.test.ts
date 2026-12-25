import { describe, expect, it } from 'vitest';
import { buyLamps, fitted, LAMPS_PRICE } from '../src/game/economy';
import { STOCK_SETUP } from '../src/game/cars';
import { chooseLights } from '../src/render/nightCrowd';
import { defaultProfile, parseProfile } from '../src/state/profile';
import { STAGES } from '../src/world/stages';
import type { Spectator } from '../src/world/roadside';

describe('extra lamps', () => {
  const rich = { ...defaultProfile('it'), credits: LAMPS_PRICE + 10 };

  it('are bought once for a car, and fitted at once', () => {
    const after = buyLamps(rich, 'yfour');
    expect(after?.credits).toBe(10);
    expect(after?.lamps).toEqual(['yfour']);
    expect(after?.setups.yfour.lamps).toBe(true);
    expect(after && buyLamps({ ...after, credits: 1e6 }, 'yfour')).toBeNull();
    expect(buyLamps({ ...rich, credits: 0 }, 'yfour')).toBeNull();
  });

  it('survive saving, but cannot be fitted without buying them', () => {
    const after = buyLamps(rich, 'yfour');
    expect(parseProfile(JSON.stringify(after), 'it').setups.yfour.lamps).toBe(true);
    const cheat = parseProfile(JSON.stringify({ ...after, lamps: [] }), 'it');
    expect(cheat.setups.yfour.lamps).toBe(false);
    expect(fitted({ ...STOCK_SETUP, lamps: true }, STOCK_SETUP.levels, false).lamps).toBe(false);
  });
});

describe('crowd at night', () => {
  const people = Array.from({ length: 300 }, (_, i): Spectator => ({ at: 0, x: i, y: 0, z: 0, yaw: 0, look: (i % 100) / 100, mood: (['watch', 'cheer', 'wave', 'warn', 'work'] as const)[i % 5] ?? 'watch' }));

  it('holds flares and phones, but only the fans do', () => {
    const lights = chooseLights(people);
    const flares = lights.filter((l) => l.flare).length;
    expect(flares).toBeGreaterThan(20);
    expect(lights.length - flares).toBeGreaterThan(20);
    expect(lights.length).toBeLessThan(180);
    for (const l of lights) {
      expect(l.y).toBeGreaterThan(1.2);
      expect(l.y).toBeLessThan(2.4);
    }
  });

  it('has a stage of its own', () => {
    expect(STAGES.find((s) => s.id === 'lanterne')).toMatchObject({ weather: 'night' });
  });
});
