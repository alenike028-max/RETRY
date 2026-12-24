import type RAPIER from '@dimforge/rapier3d-compat';
import { fbm, seededRandom } from './noise';
import { RAPIER as rapier } from './physicsWorld';
import { type TestTrack, WORLD_HALF } from './track';

export interface Tree {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
  /** 0..1 random tint. */
  readonly shade: number;
}

const ROAD_CLEARANCE = 9;
const NEAR_SPACING = 7.5;
const FAR_SPACING = 21;
const FAR_HALF = 900;
const TREE_LINE = 150;
/** Trees further than this from the road are scenery without a collider. */
const COLLIDER_RANGE = 70;

/** Conifers on a jittered grid, thinned by noise into woods and clearings. */
export function placeTrees(track: TestTrack): Tree[] {
  const random = seededRandom(20261);
  const trees: Tree[] = [];
  const scatter = (half: number, spacing: number, accept: (x: number, z: number) => boolean): void => {
    for (let gz = -half; gz < half; gz += spacing) {
      for (let gx = -half; gx < half; gx += spacing) {
        const x = gx + random() * spacing;
        const z = gz + random() * spacing;
        const chance = random();
        const size = random();
        const yaw = random() * Math.PI * 2;
        const shade = random();
        const density = 0.5 + 1.3 * fbm(x * 0.012 + 31, z * 0.012, 3);
        if (chance > density || !accept(x, z)) continue;
        const y = track.heightAt(x, z);
        if (y > TREE_LINE) continue;
        trees.push({ x, y, z, scale: 0.7 + size * 0.75, yaw, shade });
      }
    }
  };
  scatter(WORLD_HALF, NEAR_SPACING, (x, z) => track.road(x, z).distance > ROAD_CLEARANCE);
  scatter(FAR_HALF, FAR_SPACING, (x, z) => Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF);
  return trees;
}

/** Solid trunks near the road. */
export function addTreeColliders(world: RAPIER.World, track: TestTrack, trees: readonly Tree[]): void {
  for (const tree of trees) {
    if (Math.max(Math.abs(tree.x), Math.abs(tree.z)) > WORLD_HALF) continue;
    if (track.road(tree.x, tree.z).distance > COLLIDER_RANGE) continue;
    world.createCollider(
      rapier.ColliderDesc.cylinder(3, 0.24 * tree.scale)
        .setTranslation(tree.x, tree.y + 2.5, tree.z)
        .setFriction(0.5),
    );
  }
}
