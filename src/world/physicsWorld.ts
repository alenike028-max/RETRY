import RAPIER from '@dimforge/rapier3d-compat';
import { GRAVITY } from '../physics/config';

export const PHYSICS_DT = 1 / 240;

let ready: Promise<void> | undefined;

/** Loads the physics WASM module once. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export function createWorld(): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = PHYSICS_DT;
  return world;
}

export { RAPIER };
