import { color, positionGeometry, sin, time, uv, vec3 } from 'three/tsl';
import {
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import type { Model } from './assets';
import { Person } from './crew';

export type Signal = 'show' | 'hold' | 'raise' | 'go' | 'rest';

/**
 * Directions of the pole and of the cloth hanging from it. The marshal faces +Z, with the right hand at -X.
 * The poles match the poses in tools/blender/build_marshal.py, where the fist closes around them.
 */
const FLAG: Readonly<Record<Signal, readonly [pole: Vector3, cloth: Vector3]>> = {
  // Upright, for the title screen.
  show: [new Vector3(-0.12, 1, 0.1), new Vector3(-1, 0, 0.45)],
  // Level across the road, like a barrier.
  hold: [new Vector3(-1, 0.06, 0.12), new Vector3(0, -1, 0)],
  raise: [new Vector3(-0.12, 1, -0.25), new Vector3(-1, 0, 0.1)],
  go: [new Vector3(-0.75, -0.6, -0.3), new Vector3(0.3, -0.7, -0.5)],
  rest: [new Vector3(-0.2, -0.4, 0.87), new Vector3(0, -1, 0)],
};

/** Small turns of a bone, in radians, that keep a waiting person alive. */
type Sway = (time: number) => readonly [x: number, y: number, z: number];

interface Idle {
  readonly bone: Object3D;
  readonly sway: Sway;
  /** The bone as posed, before the sway. */
  readonly posed: Quaternion;
}

const breath = (t: number): number => Math.sin(t * 1.55);
/** Looks from the car to the road and back, resting in between. Bones point along +Y, so turning is around Y. */
const glance = (t: number): number => Math.tanh(3 * Math.sin(t * 0.37)) * Math.max(0, Math.sin(t * 0.21 + 1));
const IDLE: readonly (readonly [bone: string, sway: Sway])[] = [
  ['chest', (t) => [breath(t) * 0.012, 0, Math.sin(t * 0.43) * 0.012]],
  ['head', (t) => [breath(t + 0.6) * -0.012 + Math.sin(t * 0.31) * 0.03, glance(t) * 0.32, Math.sin(t * 0.27) * 0.025]],
];

/** The official who starts the stage, with a green flag. */
export class Marshal {
  readonly root: Group;
  private readonly person: Person;
  private readonly flag = createFlag();
  private readonly grip = new Object3D();
  private readonly wanted = new Quaternion();
  private readonly basis = new Matrix4();
  private readonly lean = new Quaternion();
  private readonly angles = new Euler();
  private readonly side = new Vector3();
  private readonly cloth = new Vector3();
  private readonly pole = new Vector3();
  private readonly idle: Idle[] = [];
  private clock = 0;

  constructor(model: Model | null) {
    this.person = new Person(model);
    this.root = this.person.root;
    const hand = this.root.getObjectByName('hand_R') ?? this.person.arm;
    // The middle of the closed fist.
    if (hand === this.person.arm) this.grip.position.set(0, -0.55, 0);
    else this.grip.position.set(0.032, 0.085, -0.009);
    hand?.add(this.grip);
    this.root.add(this.flag);
    for (const [name, sway] of IDLE) {
      const bone = this.root.getObjectByName(name);
      if (bone) this.idle.push({ bone, sway, posed: bone.quaternion.clone() });
    }
    this.signal('hold');
    this.update(10);
  }

  signal(signal: Signal): void {
    this.person.pose({ [signal]: 1 });
    const [pole, cloth] = FLAG[signal];
    this.pole.copy(pole).normalize();
    this.cloth.copy(cloth).projectOnPlane(this.pole).normalize();
    this.side.crossVectors(this.cloth, this.pole);
    this.wanted.setFromRotationMatrix(this.basis.makeBasis(this.cloth, this.pole, this.side));
  }

  update(dt: number): void {
    // The pose is worked out from the last one, without the small movements on top.
    for (const { bone, posed } of this.idle) bone.quaternion.copy(posed);
    this.person.update(dt);
    this.clock += Math.min(dt, 0.1);
    for (const { bone, posed, sway } of this.idle) {
      posed.copy(bone.quaternion);
      const [x, y, z] = sway(this.clock);
      bone.quaternion.multiply(this.lean.setFromEuler(this.angles.set(x, y, z)));
    }
    this.flag.quaternion.slerp(this.wanted, 1 - Math.exp(-dt * 8));
    this.root.updateWorldMatrix(false, true);
    this.root.worldToLocal(this.grip.getWorldPosition(this.flag.position));
  }
}

/** Pole along +Y from the hand, cloth along +X near its tip. */
function createFlag(): Group {
  const flag = new Group();
  const wood = new MeshStandardNodeMaterial({ color: '#cfc9bb', roughness: 0.6 });
  const pole = new Mesh(new CylinderGeometry(0.011, 0.013, 1.15, 10).translate(0, 0.42, 0), wood);
  const knob = new Mesh(new SphereGeometry(0.02, 12, 8).translate(0, 1, 0), wood);
  const cloth = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.85 });
  const free = uv().x;
  const wave = sin(free.mul(8).sub(time.mul(4)).add(uv().y.mul(2)));
  cloth.colorNode = color('#158a48').mul(wave.mul(0.2).mul(free).add(0.95));
  // Light shines through thin cloth, so it is never quite black.
  cloth.emissiveNode = color('#158a48').mul(0.035);
  cloth.positionNode = positionGeometry.add(vec3(0, 0, wave.mul(free).mul(0.045)));
  const sheet = new Mesh(new PlaneGeometry(0.46, 0.62, 20, 10).translate(0.235, 0.67, 0), cloth);
  flag.add(pole, knob, sheet);
  flag.traverse((o) => (o.castShadow = true));
  return flag;
}
