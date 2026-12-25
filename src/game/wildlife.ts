import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Object3D } from 'three/webgpu';
import type { Model } from '../render/assets';
import { Beast } from '../render/beast';
import { freeSkeletons } from '../render/effects';
import { WORLD_GROUP } from '../world/colliders';
import { type Build, BUILDS, CROSSING, type Species } from '../world/fauna';
import { seededRandom } from '../world/noise';
import { RAPIER } from '../world/physicsWorld';
import type { Stage } from '../world/stage';

export type Herd = ReadonlyMap<Species, Model | null>;

interface Animal {
  readonly beast: Beast;
  readonly build: Build;
  readonly body: RAPIER_NS.RigidBody;
  readonly at: number;
  readonly dx: number;
  readonly dz: number;
  readonly pace: number;
  state: 'waiting' | 'running' | 'hit';
  phase: number;
}

/** Animals that cross the road where the signs warn about them. */
export class Wildlife {
  private readonly animals: Animal[] = [];
  private seen = 0;
  /** The same run meets the same animals, so a replay shows them too. */
  private readonly random: () => number;

  constructor(
    private readonly stage: Stage,
    private readonly world: RAPIER_NS.World,
    private readonly scene: { add(o: Object3D): void; remove(o: Object3D): void },
    /** Models of the species that live here. Missing ones get a stand-in. */
    private readonly herd: Herd,
  ) {
    this.random = seededRandom(stage.luck * 7 + 3);
  }

  /** Call before each physics step. */
  step(dt: number, index: number): void {
    const { features } = this.stage.route;
    for (let f = features[this.seen]; f && f.from < index + 260; f = features[this.seen]) {
      this.seen++;
      if (f.kind !== 'animals' || f.to < index) continue;
      const kinds = CROSSING[this.stage.spec.biome];
      const species = kinds[Math.floor(this.random() * kinds.length)] ?? 'doe';
      const count = 1 + Math.floor(this.random() * 3);
      for (let i = 0; i < count; i++) this.place(species, (f.from + f.to) / 2 + i * 3.5);
    }
    for (const a of this.animals) {
      if (a.state === 'hit' || (a.state === 'waiting' && a.at - index > a.build.startled)) continue;
      a.state = 'running';
      const v = a.body.linvel();
      const moved = Math.hypot(v.x - a.dx * a.pace, v.z - a.dz * a.pace);
      if (a.phase > 0 && moved > 1.2) {
        a.state = 'hit';
        a.body.setGravityScale(1, true);
        a.body.lockRotations(false, true);
        continue;
      }
      a.phase += dt;
      const p = a.body.translation();
      const y = this.stage.heightAt(p.x, p.z) + a.build.centre;
      a.body.setTranslation({ x: p.x, y, z: p.z }, true);
      a.body.setLinvel({ x: a.dx * a.pace, y: 0, z: a.dz * a.pace }, true);
    }
  }

  update(dt: number): void {
    for (const a of this.animals) {
      a.beast.root.position.copy(a.body.translation());
      a.beast.root.quaternion.copy(a.body.rotation());
      if (a.state !== 'hit') a.beast.update(dt, a.state === 'running' ? a.pace : 0);
    }
  }

  dispose(): void {
    for (const { beast } of this.animals) {
      this.scene.remove(beast.root);
      freeSkeletons(beast.root);
    }
    this.animals.length = 0;
  }

  private place(species: Species, at: number): void {
    const build = BUILDS[species];
    const { route } = this.stage;
    const side = this.random() < 0.5 ? 1 : -1;
    const h = route.headingAt(at);
    const out = (route.half(at) + 4 + this.random() * 3) * side;
    const x = route.x(at) + Math.cos(h) * out;
    const z = route.z(at) - Math.sin(h) * out;
    const [dx, dz] = [-Math.cos(h) * side, Math.sin(h) * side];
    const yaw = Math.atan2(dx, dz);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, this.stage.heightAt(x, z) + build.centre, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setGravityScale(0)
        .lockRotations(),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(build.half, build.radius).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setMass(build.mass).setCollisionGroups(WORLD_GROUP),
      body,
    );
    const beast = new Beast(species, this.herd.get(species) ?? null);
    this.scene.add(beast.root);
    const [slow, fast] = build.pace;
    this.animals.push({ beast, build, body, at, dx, dz, pace: slow + this.random() * (fast - slow), state: 'waiting', phase: 0 });
  }
}
