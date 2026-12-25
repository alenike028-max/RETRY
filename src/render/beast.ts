import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { type AnimationAction, AnimationMixer, Group, Mesh } from 'three/webgpu';
import { BUILDS, type Species } from '../world/fauna';
import type { Model } from './assets';
import { Deer } from './props';

/** Metres covered by one cycle of the running clip, and how far the model is turned from facing +Z. */
const GAIT: Readonly<Record<Species, readonly [stride: number, turn: number]>> = {
  stag: [4.4, 0],
  doe: [4, 0],
  boar: [1.5, 0],
  camel: [2.1, Math.PI],
};

/** An animal that grazes, runs, and freezes when hit. Its origin is the middle of the body. */
export class Beast {
  readonly root = new Group();
  private readonly mixer: AnimationMixer | null = null;
  private readonly clips = new Map<string, AnimationAction>();
  private readonly standIn: Deer | null = null;
  private stride = 0;

  constructor(
    readonly species: Species,
    model: Model | null,
  ) {
    if (!model) {
      this.standIn = new Deer();
      this.root.add(this.standIn.root);
      return;
    }
    const body = clone(model.scene);
    body.position.y = -BUILDS[species].centre;
    body.rotation.y = GAIT[species][1];
    body.traverse((o) => {
      // Skinned bounds are computed for the resting pose only.
      o.frustumCulled = false;
      if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
    });
    this.root.add(body);
    this.mixer = new AnimationMixer(body);
    for (const clip of model.animations) {
      const action = this.mixer.clipAction(clip);
      action.play();
      action.setEffectiveWeight(clip.name === 'graze' ? 1 : 0);
      this.clips.set(clip.name, action);
    }
    this.mixer.setTime(Math.random() * 5);
  }

  /** `pace` is the speed over the ground, 0 while waiting. */
  update(dt: number, pace: number): void {
    this.stride += dt * pace * 1.9;
    this.standIn?.gallop(this.stride, pace > 0 ? 0.75 : 0.04);
    const run = this.clips.get('run');
    const graze = this.clips.get('graze');
    if (!this.mixer || !run || !graze) return;
    const weight = run.getEffectiveWeight();
    const next = weight + ((pace > 0 ? 1 : 0) - weight) * (1 - Math.exp(-dt * 8));
    run.setEffectiveWeight(next);
    graze.setEffectiveWeight(1 - next);
    run.setEffectiveTimeScale((pace * run.getClip().duration) / GAIT[this.species][0]);
    this.mixer.update(dt);
  }
}
