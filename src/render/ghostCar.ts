import { cameraPosition, color, normalWorld, positionWorld, uniform } from 'three/tsl';
import { AdditiveBlending, Group, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { GhostTrack } from '../game/ghost';
import type { Model } from './assets';
import { buildCar } from './builtCar';

/** Metres at which the ghost starts to fade, so it never hides the road when the two cars overlap. */
const NEAR = 4;
const CLEAR = 14;

/** A see-through car that repeats a recorded run. */
export class GhostCar {
  readonly root = new Group();
  private readonly strength = uniform(1);
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(model: Model | null, private readonly track: GhostTrack) {
    const body = model ? model.scene.clone(true) : buildCar();
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    // Bright at the outline and faint in the middle, like glass.
    const facing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).abs();
    material.colorNode = color('#7fd4ff');
    material.opacityNode = facing.oneMinus().pow(1.6).mul(0.5).add(0.09).mul(this.strength);
    body.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.material = material;
      o.castShadow = o.receiveShadow = false;
    });
    this.root.add(body);
    this.root.visible = false;
  }

  update(time: number, player: Vector3): void {
    this.root.visible = this.track.sample(time, this.position, this.rotation);
    this.root.position.copy(this.position);
    this.root.quaternion.copy(this.rotation);
    const away = this.position.distanceTo(player);
    this.strength.value = Math.min(1, Math.max(0.12, (away - NEAR) / (CLEAR - NEAR)));
  }
}
