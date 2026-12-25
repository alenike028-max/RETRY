import { beforeAll, describe, expect, it } from 'vitest';
import { KeyboardDriver } from '../src/input/keyboard';
import type { DrivingMode } from '../src/physics/assists';
import { SURFACES, type SurfaceId } from '../src/physics/surfaces';
import { initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { WEATHER, WEATHER_IDS } from '../src/world/weather';
import { flat, makeCar } from './helpers';

beforeAll(initPhysics);

const [GAS, LEFT, RIGHT, HANDBRAKE] = ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'Space'];
type Script = readonly (readonly [seconds: number, ...keys: string[]])[];

/** Drives with keys held down, as a player does. Angles in degrees: the widest slide of each part, and the turn made. */
function play(surface: SurfaceId, grip: number, mode: DrivingMode, kmh: number, script: Script): { slides: number[]; turned: number } {
  const { car, run } = makeCar(flat(surface));
  car.mode = mode;
  car.conditions[surface] = grip;
  run(0.5, {});
  const v = kmh / 3.6;
  car.body.setLinvel({ x: 0, y: 0, z: v }, true);
  for (const w of car.wheels) w.spin = v / 0.32;
  car.drivetrain.gear = v > 20 ? 3 : 2;
  const keys = new KeyboardDriver();
  let turned = 0;
  const slides = script.map(([seconds, ...held]) => {
    keys.releaseAll();
    for (const k of held) keys.setKey(k, true);
    let widest = 0;
    run(seconds, () => (keys.update(PHYSICS_DT, mode, car.speed), keys.drive), () => {
      widest = Math.max(widest, Math.abs(car.slideAngle));
      turned += car.body.angvel().y * PHYSICS_DT;
      return false;
    });
    return (widest * 180) / Math.PI;
  });
  return { slides, turned: (turned * 180) / Math.PI };
}

const LONG_BEND: Script = [[3, GAS, LEFT], [1.5, GAS]];
const BEND: Script = [[1.2, GAS, LEFT], [1.2, GAS]];
const FLICK: Script = [[0.6, GAS, LEFT], [0.6, GAS, RIGHT], [1.2, GAS]];

const grounds = (Object.keys(SURFACES) as SurfaceId[]).flatMap((surface) =>
  [...new Set(WEATHER_IDS.map((w) => WEATHER[w].grip[surface]))].map((grip) => ({ surface, grip })),
);

describe.each(grounds)('$surface with grip $grip', ({ surface, grip }) => {
  it('arcade follows the wheel and hardly slides, whatever the player does', () => {
    for (const [kmh, script] of [[60, LONG_BEND], [90, BEND], [100, FLICK]] as const) {
      expect(Math.max(...play(surface, grip, 'arcade', kmh, script).slides)).toBeLessThan(11);
    }
    expect(play(surface, grip, 'arcade', 60, LONG_BEND).turned).toBeGreaterThan(50);
  });

  it('simcade slides, but the player can catch it', () => {
    const [hard = 0] = play(surface, grip, 'simcade', 60, LONG_BEND).slides;
    expect(hard).toBeLessThan(42);
    if (surface !== 'asphalt') expect(hard).toBeGreaterThan(14);
    // Letting go of the wheel does not end in a spin.
    for (const [kmh, script] of [[90, BEND], [100, FLICK]] as const) expect(Math.max(...play(surface, grip, 'simcade', kmh, script).slides)).toBeLessThan(27);
  });
});

describe('driving modes', () => {
  it('arcade is the calmer one on every loose surface', () => {
    for (const { surface, grip } of grounds.filter((g) => g.surface !== 'asphalt')) {
      expect(play(surface, grip, 'arcade', 60, LONG_BEND).slides[0]).toBeLessThan(play(surface, grip, 'simcade', 60, LONG_BEND).slides[0] ?? 0);
    }
  });

  it('the handbrake still turns the car around a hairpin in both', () => {
    for (const mode of ['arcade', 'simcade'] as const) {
      const { slides, turned } = play('gravel', 1, mode, 55, [[1.1, LEFT, HANDBRAKE], [1, GAS]]);
      expect(slides[0], mode).toBeGreaterThan(20);
      expect(turned, mode).toBeGreaterThan(45);
    }
  });

  it('asphalt holds best, snow and mud least', () => {
    const { asphalt, gravel, mud, snow } = SURFACES;
    expect(asphalt.mu).toBeGreaterThan(gravel.mu);
    expect(gravel.mu).toBeGreaterThan(mud.mu);
    expect(mud.mu).toBeGreaterThan(snow.mu);
  });
});
