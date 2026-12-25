import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  type AnimationAction,
  AnimationMixer,
  CapsuleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  type Object3D,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import type { Model } from './assets';
import { reachFor, type Roadbook } from './roadbook';

export type Pose = 'stand' | 'stop' | 'show' | 'hold' | 'rest' | 'raise' | 'go' | 'drive' | 'drive_left' | 'drive_right' | 'codrive';

/** Feet to crotch, the origin of the driver model. */
export const LEG_LENGTH = 0.86;

/** A posable person. */
export class Person {
  readonly root = new Group();
  private readonly mixer: AnimationMixer | null = null;
  private readonly actions = new Map<string, AnimationAction>();
  private readonly weights = new Map<string, number>();
  /** Right arm of the stand-in, used when the model is missing. */
  readonly arm: Object3D | null = null;
  private wanted: Partial<Record<Pose, number>> = { stand: 1 };
  private readonly at = new Vector3();
  private readonly pole = new Vector3();

  constructor(model: Model | null) {
    if (!model) {
      this.arm = this.buildStandIn();
      return;
    }
    const body = clone(model.scene);
    body.traverse((o) => {
      o.castShadow = true;
      // Skinned bounds are computed for the standing pose only.
      o.frustumCulled = false;
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) {
        // The source model glows, which suits a viewer but not daylight.
        o.material.emissive.set(0x000000);
        o.material.color.set(0xffffff);
        o.material.roughness = 0.78;
      }
    });
    this.root.add(body);
    this.mixer = new AnimationMixer(body);
    for (const clip of model.animations) {
      const action = this.mixer.clipAction(clip);
      action.play();
      action.setEffectiveWeight(0);
      this.actions.set(clip.name, action);
      this.weights.set(clip.name, 0);
    }
    this.snap({ stand: 1 });
  }

  /** Blends toward a mix of poses. */
  pose(mix: Partial<Record<Pose, number>>): void {
    this.wanted = mix;
  }

  snap(mix: Partial<Record<Pose, number>>): void {
    this.wanted = mix;
    this.update(10);
  }

  update(dt: number): void {
    const rate = 1 - Math.exp(-dt * 9);
    for (const [name, action] of this.actions) {
      const target = this.wanted[name as Pose] ?? 0;
      const weight = (this.weights.get(name) ?? 0) + (target - (this.weights.get(name) ?? 0)) * rate;
      this.weights.set(name, weight);
      action.setEffectiveWeight(weight);
    }
    this.mixer?.update(dt);
    if (this.arm) {
      const lift = (this.wanted.raise ?? 0) * 3 + ((this.wanted.show ?? 0) + (this.wanted.hold ?? 0)) * 1.5 + (this.wanted.go ?? 0) * 1.4;
      this.arm.rotation.x += (-lift - this.arm.rotation.x) * rate;
    }
  }

  /** Holds something by its sides with both hands. Call after `update`. */
  hold(book: Roadbook): void {
    if (!this.mixer) return;
    for (const side of [1, -1] as const) {
      const bone = (name: string): Object3D | undefined => this.root.getObjectByName(`${name}_${side > 0 ? 'L' : 'R'}`);
      const [upper, fore, hand] = [bone('upper_arm'), bone('forearm'), bone('hand')];
      if (!upper || !fore || !hand) return;
      this.pole.set(side * 0.7, -1, -0.2).transformDirection(this.root.matrixWorld);
      reachFor([upper, fore, hand], book.edge(side, this.at), this.pole);
    }
  }

  private buildStandIn(): Object3D {
    const suit = new MeshStandardNodeMaterial({ color: '#c4461c', roughness: 0.8 });
    const helmet = new MeshStandardNodeMaterial({ color: '#f3f1ec', roughness: 0.3 });
    const limb = (length: number, x: number, y: number): Mesh => {
      const mesh = new Mesh(new CapsuleGeometry(0.07, length, 4, 8).translate(0, -length / 2, 0), suit);
      mesh.position.set(x, y, 0);
      this.root.add(mesh);
      return mesh;
    };
    limb(0.72, 0.11, 0);
    limb(0.72, -0.11, 0);
    limb(0.5, 0.27, 0.5);
    const arm = limb(0.5, -0.27, 0.5);
    const torso = new Mesh(new CapsuleGeometry(0.19, 0.32, 6, 12).translate(0, 0.26, 0), suit);
    const head = new Mesh(new SphereGeometry(0.15, 20, 14).translate(0, 0.74, 0), helmet);
    this.root.add(torso, head);
    this.root.traverse((o) => (o.castShadow = true));
    return arm;
  }
}
