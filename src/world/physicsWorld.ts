import RAPIER from '@dimforge/rapier3d-compat';
import { GRAVITY } from '../physics/config';
import type { Ground } from '../physics/vehicle';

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

/** Heightfield for chassis and prop collisions. Wheels sample the ground directly. */
export function addTerrainCollider(world: RAPIER.World, ground: Ground, halfSize: number, cells: number): void {
  const heights = new Float32Array((cells + 1) * (cells + 1));
  const step = (halfSize * 2) / cells;
  for (let col = 0; col <= cells; col++) {
    for (let row = 0; row <= cells; row++) {
      heights[col * (cells + 1) + row] = ground.heightAt(col * step - halfSize, row * step - halfSize);
    }
  }
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(cells, cells, heights, { x: halfSize * 2, y: 1, z: halfSize * 2 }).setFriction(0.8),
  );
}

export { RAPIER };
