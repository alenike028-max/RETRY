import type { SurfaceId } from '../src/physics/surfaces';
import { type DriveInput, type Ground, STOCK_TUNE, type Tune, Vehicle } from '../src/physics/vehicle';
import { createWorld, PHYSICS_DT, RAPIER } from '../src/world/physicsWorld';

export const IDLE: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

export function flat(surface: SurfaceId, slope = 0): Ground {
  return { heightAt: (_x, z) => z * slope, surfaceAt: () => surface };
}

export function makeCar(ground: Ground, tune: Tune = STOCK_TUNE) {
  const world = createWorld();
  const car = new Vehicle(RAPIER, world, ground, tune);
  car.place(0, 0, 0);
  const run = (seconds: number, input: Partial<DriveInput> | (() => Partial<DriveInput>), until?: () => boolean) => {
    const steps = Math.round(seconds / PHYSICS_DT);
    for (let i = 0; i < steps; i++) {
      const partial = typeof input === 'function' ? input() : input;
      car.step(PHYSICS_DT, { ...IDLE, ...partial });
      world.step();
      if (until?.()) return (i + 1) * PHYSICS_DT;
    }
    return seconds;
  };
  return { world, car, run };
}
