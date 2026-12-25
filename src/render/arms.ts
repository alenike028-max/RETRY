import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  BoxGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, MeshStandardNodeMaterial, type Object3D, Quaternion, Vector3,
} from 'three/webgpu';
import type { Model } from './assets';
import { LOCK } from './cockpit';

/** Which arm: 1 is the left one, on the side of positive X. */
type Side = 1 | -1;

const SIDES: readonly Side[] = [1, -1];
const UP = new Vector3(0, 1, 0);

/** Elbow of an arm that reaches from the shoulder to the wrist. It points towards `pole`. */
export function bend(shoulder: Vector3, wrist: Vector3, upper: number, fore: number, pole: Vector3, out: Vector3): Vector3 {
  const line = new Vector3().subVectors(wrist, shoulder);
  const reach = Math.min(Math.max(line.length(), Math.abs(upper - fore) + 1e-4), upper + fore - 1e-5);
  line.normalize();
  const along = (reach * reach + upper * upper - fore * fore) / (2 * reach);
  const off = Math.sqrt(Math.max(0, upper * upper - along * along));
  const aside = new Vector3().copy(pole).addScaledVector(line, -pole.dot(line)).normalize();
  return out.copy(shoulder).addScaledVector(line, along).addScaledVector(aside, off);
}

/** A place to hold: Y runs along the bar to the thumb, and Z out of the back of the hand. */
export interface Grip {
  readonly at: Vector3;
  readonly turned: Quaternion;
}

const basis = new Matrix4();
const across = new Vector3();

function facing(along: Vector3, back: Vector3, out: Quaternion): Quaternion {
  const y = along.clone().normalize();
  const z = back.clone().addScaledVector(y, -back.dot(y)).normalize();
  return out.setFromRotationMatrix(basis.makeBasis(across.crossVectors(y, z), y, z));
}

/** Radians above the middle where the hands hold the rim. */
const HOLD = 0.16;
/** Most the hands go round with the wheel, in radians. */
const FURTHEST = 1.05;

/** The rim of the steering wheel. `axis` points at the driver. */
export class Wheel {
  private readonly right: Vector3;
  private readonly up: Vector3;

  constructor(
    readonly centre: Vector3,
    private readonly axis: Vector3,
    private readonly radius: number,
  ) {
    this.up = UP.clone().addScaledVector(axis, -UP.dot(axis)).normalize();
    this.right = new Vector3().crossVectors(this.up, axis).normalize();
    if (this.right.x < 0) this.right.negate();
  }

  /** `turn` is the rotation of the wheel about its axis. */
  grip(side: Side, turn: number, at: Vector3, turned: Quaternion): Grip {
    const spin = new Quaternion().setFromAxisAngle(this.axis, turn);
    const out = new Vector3().addScaledVector(this.right, side * Math.cos(HOLD)).addScaledVector(this.up, Math.sin(HOLD)).applyQuaternion(spin);
    const along = new Vector3().addScaledVector(this.up, Math.cos(HOLD)).addScaledVector(this.right, -side * Math.sin(HOLD)).applyQuaternion(spin);
    at.copy(this.centre).addScaledVector(out, this.radius);
    facing(along, out.multiplyScalar(0.85).addScaledVector(this.axis, 0.5), turned);
    return { at, turned };
  }
}

/** How long the hand rests on the lever after letting it go, in seconds. */
const LINGER = 0.22;

/** Moves the right hand between the wheel and the handbrake. */
export class LeverHand {
  /** 0 on the wheel, 1 on the lever. */
  away = 0;
  /** 0 at rest, 1 pulled right back. */
  pulled = 0;
  private rest = 0;

  update(dt: number, pull: number): void {
    this.rest = pull > 0.05 ? LINGER : Math.max(0, this.rest - dt);
    const going = this.rest > 0 ? 1 : 0;
    this.away += (going - this.away) * (1 - Math.exp(-dt * (going ? 17 : 9)));
    const held = Math.max(0, (this.away - 0.75) / 0.25) * pull;
    this.pulled += (held - this.pulled) * (1 - Math.exp(-dt * 24));
  }
}

const LEAN = 0.42;
const TILT = 0.12;

/** An upright rally handbrake next to the wheel. */
class Lever {
  readonly root = new Group();
  private readonly arm = new Group();

  constructor(place: Vector3, private readonly length: number) {
    const metal = new MeshStandardNodeMaterial({ color: '#23262a', roughness: 0.42, metalness: 0.75 });
    const rubber = new MeshStandardNodeMaterial({ color: '#111214', roughness: 0.85 });
    const red = new MeshStandardNodeMaterial({ color: '#b3201a', roughness: 0.5 });
    const add = (geometry: BoxGeometry | CylinderGeometry, material: MeshStandardNodeMaterial, y: number, to: Group = this.arm): void => {
      const mesh = new Mesh(geometry, material);
      mesh.position.y = y;
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
    };
    add(new BoxGeometry(0.05, 0.035, 0.12), metal, -0.01, this.root);
    add(new BoxGeometry(0.014, length - 0.1, 0.028), metal, (length - 0.1) / 2);
    add(new CylinderGeometry(0.0145, 0.0155, 0.13, 16), rubber, length - 0.045);
    add(new CylinderGeometry(0.0165, 0.0165, 0.012, 16), red, length + 0.026);
    this.root.add(this.arm);
    this.root.position.copy(place);
  }

  pull(amount: number): void {
    this.arm.rotation.x = TILT - LEAN * amount;
    this.arm.updateMatrix();
  }

  /** Where the right hand holds it. */
  grip(at: Vector3, turned: Quaternion): Grip {
    at.set(0, this.length - 0.045, 0).applyQuaternion(this.arm.quaternion).add(this.root.position);
    const along = new Vector3(0, 1, 0).applyQuaternion(this.arm.quaternion);
    facing(along, new Vector3(-0.92, 0, -0.38), turned);
    return { at, turned };
  }
}

/** One arm of the model, as it was at rest. */
interface Limb {
  readonly side: Side;
  readonly bones: readonly [upper: Object3D, fore: Object3D, hand: Object3D];
  readonly rest: readonly [Quaternion, Quaternion, Quaternion];
  readonly upper: Vector3;
  readonly fore: Vector3;
  /** From the wrist to the bar, and how the bar lies. */
  readonly toBar: Vector3;
  readonly bar: Quaternion;
  readonly shoulder: Vector3;
}

/** The driver's arms in the inside view: suit, gloves, and what they do. */
export class Arms {
  readonly root = new Group();
  private readonly limbs: Limb[] = [];
  private readonly lever: Lever;
  private readonly hand = new LeverHand();
  private readonly at = new Vector3();
  private readonly turned = new Quaternion();
  private readonly leverAt = new Vector3();
  private readonly leverTurned = new Quaternion();
  private readonly wrist = new Vector3();
  private readonly elbow = new Vector3();
  private readonly from = new Vector3();
  private readonly spin = new Quaternion();
  private readonly held = new Quaternion();

  constructor(model: Model, private readonly wheel: Wheel, hips: readonly [number, number, number]) {
    const body = clone(model.scene);
    body.updateMatrixWorld(true);
    body.traverse((o) => {
      o.frustumCulled = false;
      if (!(o instanceof Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      const { material } = o;
      if (material instanceof MeshStandardMaterial) {
        material.emissive.set(0x000000);
        material.metalness = 0;
      }
    });
    this.root.add(body);
    const { centre } = wheel;
    this.lever = new Lever(new Vector3(centre.x - 0.29, centre.y - 0.24, centre.z + 0.06), 0.27);
    this.root.add(this.lever.root);
    for (const side of SIDES) {
      const bone = (name: string): Object3D => {
        const found = body.getObjectByName(`${name}_${side > 0 ? 'L' : 'R'}`);
        if (!found) throw new Error(`The arms have no ${name}`);
        return found;
      };
      const place = (name: string): Vector3 => bone(name).getWorldPosition(new Vector3());
      const bones = [bone('upper'), bone('fore'), bone('hand')] as const;
      const [shoulder, elbow, wrist, bar] = [place('upper'), place('fore'), place('hand'), place('bar')];
      const rest = bones.map((b) => b.getWorldQuaternion(new Quaternion())) as [Quaternion, Quaternion, Quaternion];
      this.limbs.push({
        side, bones, rest,
        upper: elbow.clone().sub(shoulder),
        fore: wrist.clone().sub(elbow),
        toBar: bar.clone().sub(wrist),
        bar: facing(place('along').sub(bar), place('behind').sub(bar), new Quaternion()),
        shoulder: new Vector3(hips[0] + side * 0.17, Math.max(hips[1] + 0.42, centre.y - 0.12), hips[2] + 0.02),
      });
    }
  }

  update(dt: number, steer: number, handbrake: number): void {
    this.hand.update(dt, handbrake);
    this.lever.pull(this.hand.pulled);
    for (const limb of this.limbs) {
      // Past a quarter turn the hands let the rim slide through instead of crossing.
      this.wheel.grip(limb.side, -Math.tanh((steer * LOCK) / FURTHEST) * FURTHEST, this.at, this.turned);
      if (limb.side < 0 && this.hand.away > 0.001) {
        const t = this.hand.away;
        this.lever.grip(this.leverAt, this.leverTurned);
        this.at.lerp(this.leverAt, t);
        // Clear of the rim on the way.
        this.at.z -= Math.sin(t * Math.PI) * 0.05;
        this.turned.slerp(this.leverTurned, t);
      }
      this.reach(limb);
    }
  }

  private reach({ side, bones, rest, upper, fore, toBar, bar, shoulder }: Limb): void {
    // How far the hand has turned since rest.
    this.spin.copy(this.turned).multiply(this.held.copy(bar).invert());
    this.wrist.copy(toBar).applyQuaternion(this.spin).negate().add(this.at);
    const [a, b] = [upper.length(), fore.length()];
    // The driver leans towards whatever is out of reach.
    const line = this.from.copy(this.wrist).sub(shoulder);
    const short = line.length() - (a + b) * 0.985;
    const start = new Vector3().copy(shoulder);
    if (short > 0) start.addScaledVector(line.normalize(), short);
    bend(start, this.wrist, a, b, new Vector3(side * 0.55, -1, -0.1), this.elbow);
    const arc = (was: Vector3, now: Vector3): Quaternion => new Quaternion().setFromUnitVectors(was.clone().normalize(), now.clone().normalize());
    const high = arc(upper, this.elbow.clone().sub(start));
    const lowRest = fore.clone().applyQuaternion(high);
    const lowLine = this.wrist.clone().sub(this.elbow);
    const low = arc(lowRest, lowLine).multiply(high);
    // The forearm takes half of the hand's twist, as real ones do.
    const twist = this.spin.clone().multiply(low.clone().invert());
    const axis = lowLine.normalize();
    const angle = 2 * Math.atan2(twist.x * axis.x + twist.y * axis.y + twist.z * axis.z, twist.w);
    low.premultiply(new Quaternion().setFromAxisAngle(axis, Math.atan2(Math.sin(angle), Math.cos(angle)) * 0.55));
    const world = [high, low, this.spin].map((q, i) => q.clone().multiply(rest[i] ?? q));
    const [one, two, three] = bones;
    const [q1, q2, q3] = world as [Quaternion, Quaternion, Quaternion];
    const base = one.parent;
    if (!base) return;
    // The bones' parent stands still in the car.
    one.position.copy(start).applyMatrix4(this.toParent(base));
    one.quaternion.copy(this.parentTurn(base).invert().multiply(q1));
    two.quaternion.copy(q1.clone().invert().multiply(q2));
    three.quaternion.copy(q2.clone().invert().multiply(q3));
  }

  /** From the car's frame to the frame of the bones. */
  private toParent(base: Object3D): Matrix4 {
    const m = new Matrix4();
    for (let o: Object3D | null = base; o && o !== this.root; o = o.parent) {
      o.updateMatrix();
      m.premultiply(o.matrix);
    }
    return m.invert();
  }

  private parentTurn(base: Object3D): Quaternion {
    const q = new Quaternion();
    for (let o: Object3D | null = base; o && o !== this.root; o = o.parent) q.premultiply(o.quaternion);
    return q;
  }
}
