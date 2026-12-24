import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Object3D } from 'three/webgpu';
import { Deer } from '../render/props';
import { WORLD_GROUP } from '../world/colliders';
import { RAPIER } from '../world/physicsWorld';
import type { Stage } from '../world/stage';

const HEIGHT = 0.98;
/** The car's distance that startles the animal into crossing. */
const STARTLED = 75;

interface Animal {
  readonly deer: Deer;
  readonly body: RAPIER_NS.RigidBody;
  readonly at: number;
  readonly dx: number;
  readonly dz: number;
  readonly pace: number;
  state: 'waiting' | 'running' | 'hit';
  phase: number;
}

/** Deer that cross the road where the signs warn about them. */
export class Wildlife {
  private readonly animals: Animal[] = [];
  private seen = 0;

  constructor(
    private readonly stage: Stage,
    private readonly world: RAPIER_NS.World,
    private readonly scene: { add(o: Object3D): void; remove(o: Object3D): void },
  ) {}

  /** Call before each physics step. */
  step(dt: number, index: number): void {
    const { features } = this.stage.route;
    for (let f = features[this.seen]; f && f.from < index + 260; f = features[this.seen]) {
      this.seen++;
      if (f.kind !== 'animals' || f.to < index) continue;
      const count = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) this.place((f.from + f.to) / 2 + i * 3.5);
    }
    for (const a of this.animals) {
      if (a.state === 'hit' || (a.state === 'waiting' && a.at - index > STARTLED)) continue;
      a.state = 'running';
      const v = a.body.linvel();
      const moved = Math.hypot(v.x - a.dx * a.pace, v.z - a.dz * a.pace);
      if (a.phase > 0 && moved > 1.2) {
        a.state = 'hit';
        a.body.setGravityScale(1, true);
        a.body.lockRotations(false, true);
        continue;
      }
      a.phase += dt * a.pace * 1.9;
      const p = a.body.translation();
      const y = this.stage.heightAt(p.x, p.z) + HEIGHT + Math.abs(Math.sin(a.phase / 2)) * 0.18;
      a.body.setTranslation({ x: p.x, y, z: p.z }, true);
      a.body.setLinvel({ x: a.dx * a.pace, y: 0, z: a.dz * a.pace }, true);
    }
  }

  update(): void {
    for (const a of this.animals) {
      a.deer.root.position.copy(a.body.translation());
      a.deer.root.quaternion.copy(a.body.rotation());
      a.deer.gallop(a.phase, a.state === 'running' ? 0.75 : 0.04);
    }
  }

  dispose(): void {
    for (const { deer } of this.animals) this.scene.remove(deer.root);
    this.animals.length = 0;
  }

  private place(at: number): void {
    const { route } = this.stage;
    const side = Math.random() < 0.5 ? 1 : -1;
    const h = route.headingAt(at);
    const out = (route.half(at) + 4 + Math.random() * 3) * side;
    const x = route.x(at) + Math.cos(h) * out;
    const z = route.z(at) - Math.sin(h) * out;
    const [dx, dz] = [-Math.cos(h) * side, Math.sin(h) * side];
    const yaw = Math.atan2(dx, dz);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, this.stage.heightAt(x, z) + HEIGHT, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setGravityScale(0)
        .lockRotations(),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.4, 0.3).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setMass(85).setCollisionGroups(WORLD_GROUP),
      body,
    );
    const deer = new Deer();
    this.scene.add(deer.root);
    this.animals.push({ deer, body, at, dx, dz, pace: 5 + Math.random() * 3, state: 'waiting', phase: 0 });
  }
}
