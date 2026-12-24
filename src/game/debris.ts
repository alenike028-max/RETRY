import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Object3D } from 'three/webgpu';
import type { Vector3 } from 'three';
import type { LoosePiece } from '../render/carModel';
import { DEBRIS_GROUP } from '../world/colliders';
import { RAPIER } from '../world/physicsWorld';

/** Car parts lying or tumbling on the road. */
export class Debris {
  private readonly items: { object: Object3D; body: RAPIER_NS.RigidBody }[] = [];

  constructor(
    private readonly world: RAPIER_NS.World,
    private readonly scene: { add(o: Object3D): void; remove(o: Object3D): void },
  ) {}

  drop({ object, half, wheel }: LoosePiece, velocity: Readonly<{ x: number; y: number; z: number }>, away: Vector3): void {
    const { position: p, quaternion: q } = object;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y + 0.08, p.z)
        .setRotation(q)
        .setLinvel(velocity.x * 0.9 + away.x, velocity.y + 1.6 + Math.random(), velocity.z * 0.9 + away.z)
        .setAngvel({ x: (Math.random() - 0.5) * 9, y: (Math.random() - 0.5) * 7, z: (Math.random() - 0.5) * 9 })
        .setAngularDamping(0.4)
        .setCcdEnabled(true),
    );
    const thin = (v: number): number => Math.max(v, 0.05);
    const shape = wheel
      ? RAPIER.ColliderDesc.cylinder(thin(half.x), thin(half.y)).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 })
      : RAPIER.ColliderDesc.cuboid(thin(half.x), thin(half.y), thin(half.z));
    this.world.createCollider(shape.setMass(wheel ? 19 : 9).setFriction(0.7).setRestitution(wheel ? 0.5 : 0.25).setCollisionGroups(DEBRIS_GROUP), body);
    this.scene.add(object);
    this.items.push({ object, body });
  }

  update(): void {
    for (const { object, body } of this.items) {
      if (body.isSleeping()) continue;
      object.position.copy(body.translation());
      object.quaternion.copy(body.rotation());
    }
  }

  dispose(): void {
    for (const { object } of this.items) this.scene.remove(object);
    this.items.length = 0;
  }
}
