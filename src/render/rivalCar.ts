import { uniform } from 'three/tsl';
import { BufferAttribute, type BufferGeometry, Group, CanvasTexture, type Material, Mesh, Quaternion, Sprite, SpriteNodeMaterial, SRGBColorSpace, Vector3 } from 'three/webgpu';
import { CAR } from '../physics/config';
import type { Model } from './assets';
import { buildCar } from './builtCar';
import { glassMaterial, glassStrength } from './ghostCar';

const AXLE_Y = -0.14;
/** Everything inside a drum this much larger than the tyre turns with the wheel. */
const SLACK = 0.04;
const HALF_WIDTH = 0.2;
const WHEELBASE = 2.54;
/** Metres in one frame that only a repositioned car can cover. */
const JUMP = 6;

export interface Hub {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

/** Middle of each wheel, measured on the tyres. Models without separate tyres have the hubs of the game's own car. */
export function hubsOf(tyres: readonly BufferGeometry[]): Hub[] {
  return CAR.wheels.map(({ x, z }) => {
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = low.clone().negate();
    const at = new Vector3();
    for (const g of tyres) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        at.fromBufferAttribute(p, i);
        // A spare wheel in the middle of the car is not on a hub.
        if (at.x * x <= 0 || at.z * z <= 0 || Math.abs(at.x) < 0.5) continue;
        low.min(at);
        high.max(at);
      }
    }
    if (low.x > high.x) return { x, y: AXLE_Y, z, radius: CAR.wheelRadius };
    at.addVectors(low, high).multiplyScalar(0.5);
    return { x: at.x, y: at.y, z: at.z, radius: (high.y - low.y) / 2 };
  });
}

/** Divides a one-piece car into its body, then one geometry for each wheel around its own hub. */
export function splitWheels(geometry: BufferGeometry, hubs: readonly Hub[] = hubsOf([])): [body: BufferGeometry, ...wheels: BufferGeometry[]] {
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index?.count ?? p.count;
  const lists: number[][] = [[], ...hubs.map(() => [])];
  const wheelOf = (v: number): number =>
    1 + hubs.findIndex(({ x, y, z, radius }) => Math.abs(p.getX(v) - x) < HALF_WIDTH && Math.hypot(p.getY(v) - y, p.getZ(v) - z) < radius + SLACK);
  for (let i = 0; i < count; i += 3) {
    const corners = [0, 1, 2].map((k) => index?.getX(i + k) ?? i + k);
    const [a = 0, b = 0, c = 0] = corners.map(wheelOf);
    lists[a === b && b === c ? a : 0]?.push(...corners);
  }
  const parts = lists.map((list, i) => {
    const part = geometry.clone();
    part.setIndex(new BufferAttribute(new Uint32Array(list), 1));
    const hub = hubs[i - 1];
    if (hub) part.translate(-hub.x, -hub.y, -hub.z);
    return part;
  });
  return parts as [BufferGeometry, ...BufferGeometry[]];
}

/** Another competitor's car. Its wheels follow its own movement, so it looks the same in a race and in a replay. */
export class RivalCarView extends Group {
  /** Metres per second forwards, and how fast that changes. */
  speed = 0;
  acceleration = 0;
  /** Set for a car that has given up. */
  silent = false;
  private readonly hubs: { readonly steer: Group; readonly spin: Group; readonly front: boolean; readonly radius: number }[] = [];
  private readonly before = new Vector3();
  private readonly facing = new Quaternion();
  private readonly step = new Vector3();
  private readonly nose = new Vector3();
  private readonly lastNose = new Vector3();
  private fresh = true;
  private lock = 0;
  private glass: { readonly strength: { value: number }; readonly material: Material } | null = null;
  private sign: { readonly map: CanvasTexture; readonly material: Material } | null = null;

  /** Without a model it uses the car built in code. */
  constructor(model: Model | null) {
    super();
    const body = model ? model.scene.clone(true) : buildCar();
    this.add(body);
    if (model) this.freeWheels(body);
    this.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
    });
  }

  /** Shows the car as glass, for races where cars pass through each other. */
  turnToGlass(): void {
    const strength = uniform(1);
    const material = glassMaterial(strength, '#ffc27a');
    this.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.material = material;
      o.castShadow = o.receiveShadow = false;
    });
    this.glass = { strength, material };
  }

  /** Writes the player's name above the car. */
  setName(name: string): void {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [512, 96];
    const c = canvas.getContext('2d');
    if (!c) return;
    c.font = '600 60px Bahnschrift, "DIN Alternate", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 12;
    c.lineJoin = 'round';
    c.strokeStyle = 'rgb(12 15 17 / 85%)';
    c.fillStyle = '#e4e2dc';
    c.strokeText(name, 256, 50, 490);
    c.fillText(name, 256, 50, 490);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const sign = new Sprite(new SpriteNodeMaterial({ map, transparent: true, depthWrite: false, fog: false }));
    sign.scale.set(2.9, 0.54, 1);
    sign.position.y = 1.75;
    this.add(sign);
    this.sign = { map, material: sign.material };
  }

  /** Call once a frame with the distance from the player's car. */
  fade(metres: number): void {
    if (this.glass) this.glass.strength.value = glassStrength(metres);
  }

  /** Frees what belongs to this car alone. The model is shared. */
  dispose(): void {
    this.glass?.material.dispose();
    this.sign?.map.dispose();
    this.sign?.material.dispose();
  }

  /** Call once a frame, after the car has been moved. */
  animate(dt: number): void {
    if (dt <= 0) return;
    this.step.copy(this.position).sub(this.before);
    this.before.copy(this.position);
    this.nose.set(0, 0, 1).applyQuaternion(this.facing.copy(this.quaternion));
    const moved = this.step.dot(this.nose);
    const turned = Math.atan2(this.lastNose.z * this.nose.x - this.lastNose.x * this.nose.z, this.lastNose.dot(this.nose));
    this.lastNose.copy(this.nose);
    if (this.fresh || this.step.length() > JUMP) {
      this.fresh = false;
      return;
    }
    const smooth = Math.min(1, dt * 8);
    const speed = this.speed + (moved / dt - this.speed) * smooth;
    this.acceleration += ((speed - this.speed) / dt - this.acceleration) * Math.min(1, dt * 5);
    this.speed = speed;
    const lock = Math.abs(speed) > 1 ? Math.min(0.5, Math.max(-0.5, Math.atan((WHEELBASE * turned) / dt / speed))) : 0;
    this.lock += (lock - this.lock) * smooth;
    for (const { steer, spin, front, radius } of this.hubs) {
      spin.rotation.x = (spin.rotation.x + moved / radius) % (Math.PI * 2);
      if (front) steer.rotation.y = this.lock;
    }
  }

  private freeWheels(body: Group): void {
    body.updateMatrixWorld(true);
    const pieces: { geometry: BufferGeometry; material: Material }[] = [];
    body.traverse((o) => {
      if (o instanceof Mesh) pieces.push({ geometry: (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld), material: o.material as Material });
    });
    const hubs = hubsOf(pieces.filter((p) => /^tire/.test(p.material.name)).map((p) => p.geometry));
    for (const { x, y, z, radius } of hubs) {
      const steer = new Group();
      const spin = new Group();
      steer.position.set(x, y, z);
      steer.add(spin);
      this.add(steer);
      this.hubs.push({ steer, spin, front: z > 0, radius });
    }
    for (const { geometry: whole, material } of pieces) {
      const [rest, ...wheels] = splitWheels(whole, hubs);
      this.add(new Mesh(rest, material));
      wheels.forEach((geometry, i) => {
        if ((geometry.getIndex()?.count ?? 0) > 0) this.hubs[i]?.spin.add(new Mesh(geometry, material));
      });
    }
    this.remove(body);
  }
}
