import { cameraPosition, color, normalWorld, positionWorld, uniform } from 'three/tsl';
import { AdditiveBlending, type UniformNode, Group, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { GhostTrack } from '../game/ghost';
import type { Model } from './assets';
import { buildCar } from './builtCar';

/** Metres at which the ghost starts to fade, so it never hides the road when the two cars overlap. */
const NEAR = 4;
const CLEAR = 14;

/** Bright at the outline and faint in the middle, like glass. */
export function glassMaterial(strength: UniformNode<'float', number>, tint = '#7fd4ff'): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
  const facing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).abs();
  material.colorNode = color(tint);
  material.opacityNode = facing.oneMinus().pow(1.6).mul(0.5).add(0.09).mul(strength);
  return material;
}

/** How clearly a see-through car shows at this distance from the player. */
export const glassStrength = (metres: number): number => Math.min(1, Math.max(0.12, (metres - NEAR) / (CLEAR - NEAR)));

/** A see-through car that repeats a recorded run. */
export class GhostCar {
  readonly root = new Group();
  private readonly strength = uniform(1);
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(model: Model | null, private readonly track: GhostTrack) {
    const body = model ? model.scene.clone(true) : buildCar();
    const material = glassMaterial(this.strength);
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
    this.strength.value = glassStrength(this.position.distanceTo(player));
  }
}
