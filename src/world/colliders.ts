import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Euler, Quaternion } from 'three';
import { RAPIER } from './physicsWorld';
import { HOUSES, type Prop, type PropKind } from './roadside';
import type { Section, Tile } from './tile';

/** Collision groups: membership in the high half, what it touches in the low half. */
const group = (member: number, touches: number): number => (member << 16) | touches;
const WORLD = 1;
const DEBRIS = 4;
const RIVAL = 8;
/** The player's car. The same number is used by `CAR_COLLISIONS` in vehicle.ts. */
const PLAYER = 2;
export const WORLD_GROUP = group(WORLD, 0xffff);
/** Broken parts hit the ground and barriers but never the car. */
export const DEBRIS_GROUP = group(DEBRIS, WORLD);
/** Rival cars steer clear of the scenery by themselves, so they only touch cars. */
export const RIVAL_GROUP = group(RIVAL, RIVAL | PLAYER);

const TRUNK: Readonly<Record<string, number>> = { tree_a: 0.3, tree_b: 0.22, spruce: 0.2 };
export const BARRIER_HEIGHT = 1;

/** Boxes as half width, half height, half depth, and centre, for roadside objects that stop a car. */
const SOLID: Readonly<Partial<Record<PropKind, readonly (readonly [number, number, number, number, number, number])[]>>> = {
  tent: [[3, 1.5, 0.1, 0, 1.5, -2.2], [0.08, 1.5, 0.08, 2.95, 1.5, 2.2], [0.08, 1.5, 0.08, -2.95, 1.5, 2.2]],
  truck: [[1.1, 1.4, 3, 0, 1.4, 0]],
  trailer: [[1.25, 2, 6.7, 0, 2, 0]],
  chest: [[0.7, 0.53, 0.25, 0, 0.53, 0]],
  generator: [[0.7, 0.53, 0.34, 0, 0.53, 0]],
  tyres: [[0.29, 0.34, 0.29, 0, 0.34, 0]],
  block: [[0.62, 0.5, 0.25, 0, 0.5, 0]],
  bale: [[0.36, 0.5, 0.73, 0, 0.5, 0]],
  cabin: [[3.1, 2.2, 2.1, 0, 2.2, 0]],
  izba: [[5.4, 2.8, 3.5, 0, 2.8, 0]],
  barn: [[2.4, 2.8, 6, 0, 2.8, 0]],
  hay: [[0.95, 0.75, 0.85, 0, 0.75, 0]],
  goat: [[0.25, 0.6, 0.6, 0, 0.6, 0]],
  bighorn: [[0.25, 0.6, 0.6, 0, 0.6, 0]],
  moose: [[0.4, 1, 1.2, 0, 1, 0]],
  gate: [[0.45, 2.5, 0.45, 6.2, 2.5, 0], [0.45, 2.5, 0.45, -6.2, 2.5, 0]],
  stand: [[5.5, 1, 1.9, 0, 1, -1.9]],
  mast: [[0.25, 5, 0.25, 0, 5, 0]],
  post: [[0.25, 2.7, 0.25, 0, 2.7, 0]],
  podium: [[4.2, 0.5, 2, 0, -0.1, -0.6], [4.2, 1.8, 0.1, 0, 2.1, -2.5]],
};

const boxesOf = ({ kind, brand }: Prop): readonly (readonly [number, number, number, number, number, number])[] => {
  const house = kind === 'house' ? HOUSES[brand] : undefined;
  if (house) return [[house.width / 2, house.height / 2, house.depth / 2, 0, house.height / 2, -house.depth / 2]];
  return SOLID[kind] ?? [];
};

export function addTileColliders(world: RAPIER_NS.World, tile: Tile): RAPIER_NS.Collider[] {
  if (tile.type === 'far') return [];
  const n = tile.cells + 1;
  // Rapier stores heights column by column.
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[i * n + j] = tile.heights[j * n + i] ?? 0;
  const centre = tile.size / 2;
  const out = [
    world.createCollider(
      RAPIER.ColliderDesc.heightfield(tile.cells, tile.cells, heights, { x: tile.size, y: 1, z: tile.size })
        .setTranslation(tile.x + centre, 0, tile.z + centre)
        .setCollisionGroups(WORLD_GROUP)
        .setFriction(0.8),
    ),
  ];
  for (const p of tile.plants) {
    const radius = TRUNK[p.kind];
    if (radius === undefined && p.kind !== 'rock') continue;
    const desc =
      radius === undefined
        ? RAPIER.ColliderDesc.ball(0.75 * p.scale).setTranslation(p.x, p.y + 0.15 * p.scale, p.z)
        : RAPIER.ColliderDesc.cylinder(2, radius * p.scale).setTranslation(p.x, p.y + 1.8, p.z);
    out.push(world.createCollider(desc.setCollisionGroups(WORLD_GROUP).setFriction(0.5)));
  }
  return out;
}

export function addSectionColliders(world: RAPIER_NS.World, section: Section): RAPIER_NS.Collider[] {
  const turn = new Quaternion();
  const euler = new Euler();
  const decks = section.decks.map((d) =>
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(d.width / 2, 0.4, 1.02)
        .setTranslation(d.x, d.y - 0.45, d.z)
        .setRotation(turn.setFromEuler(euler.set(0, d.yaw, 0)))
        .setCollisionGroups(WORLD_GROUP),
    ),
  );
  const barriers = section.barriers.map((b) => {
    turn.setFromEuler(euler.set(b.pitch, b.yaw, 0, 'YXZ'));
    const thick = b.kind === 'concrete' || b.kind === 'tunnel' ? 0.24 : 0.12;
    return world.createCollider(
      RAPIER.ColliderDesc.cuboid(thick, BARRIER_HEIGHT / 2 + 0.2, b.length / 2 + 0.08)
        .setTranslation(b.x, b.y + BARRIER_HEIGHT / 2 - 0.2, b.z)
        .setRotation(turn)
        .setCollisionGroups(WORLD_GROUP)
        .setFriction(0.25)
        .setRestitution(0.12),
    );
  });
  const props = section.props.flatMap((p) =>
    boxesOf(p).map(([w, h, d, x, y, z]) => {
      const [s, c] = [Math.sin(p.yaw), Math.cos(p.yaw)];
      return world.createCollider(
        RAPIER.ColliderDesc.cuboid(w, h, d)
          .setTranslation(p.x + x * c + z * s, p.y + y, p.z + z * c - x * s)
          .setRotation(turn.setFromEuler(euler.set(0, p.yaw, 0)))
          .setCollisionGroups(WORLD_GROUP)
          .setFriction(0.4),
      );
    }),
  );
  const cars = section.cars.map((car) =>
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.86, 0.48, 1.95)
        .setTranslation(car.x, car.y + 0.15, car.z)
        .setRotation(turn.setFromEuler(euler.set(car.pitch, car.yaw, car.roll, 'YXZ')))
        .setCollisionGroups(WORLD_GROUP)
        .setFriction(0.35)
        .setRestitution(0.1),
    ),
  );
  return [...decks, ...barriers, ...props, ...cars];
}
