import { color, positionGeometry, sin, time, uv, vec3 } from 'three/tsl';
import {
  CylinderGeometry,
  DoubleSide,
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

// Holding the arm out to the side keeps the flag clear of the face, seen from the car.
const BODY = { show: { stop: 1 }, hold: { go: 1 }, raise: { raise: 1 }, go: { go: 1 }, rest: { stand: 1 } } as const;

/** Directions of the pole and of the cloth hanging from it. The marshal faces +Z, with the right hand at -X. */
const FLAG: Readonly<Record<Signal, readonly [pole: Vector3, cloth: Vector3]>> = {
  // Upright, for the title screen.
  show: [new Vector3(0, 1, 0.12), new Vector3(0, 0, 1)],
  // Level across the road, like a barrier.
  hold: [new Vector3(-1, 0.06, 0.12), new Vector3(0, -1, 0)],
  raise: [new Vector3(-0.12, 1, 0), new Vector3(-1, 0, 0.1)],
  go: [new Vector3(-0.75, -0.6, 0.2), new Vector3(0.3, -0.7, -0.5)],
  rest: [new Vector3(-0.2, -1, 0.25), new Vector3(0, 0, -1)],
};

/** The official who starts the stage, with a green flag. */
export class Marshal {
  readonly root: Group;
  private readonly person: Person;
  private readonly flag = createFlag();
  private readonly grip = new Object3D();
  private readonly wanted = new Quaternion();
  private readonly basis = new Matrix4();
  private readonly side = new Vector3();
  private readonly cloth = new Vector3();
  private readonly pole = new Vector3();

  constructor(model: Model | null) {
    this.person = new Person(model);
    this.root = this.person.root;
    const hand = this.root.getObjectByName('hand_R') ?? this.person.arm;
    this.grip.position.set(0, hand === this.person.arm ? -0.55 : 0.09, 0);
    hand?.add(this.grip);
    this.root.add(this.flag);
    this.signal('hold');
    this.update(10);
  }

  signal(signal: Signal): void {
    this.person.pose(BODY[signal]);
    const [pole, cloth] = FLAG[signal];
    this.pole.copy(pole).normalize();
    this.cloth.copy(cloth).projectOnPlane(this.pole).normalize();
    this.side.crossVectors(this.cloth, this.pole);
    this.wanted.setFromRotationMatrix(this.basis.makeBasis(this.cloth, this.pole, this.side));
  }

  update(dt: number): void {
    this.person.update(dt);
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
  cloth.colorNode = color('#1f7a45').mul(wave.mul(0.12).mul(free).add(0.95));
  cloth.positionNode = positionGeometry.add(vec3(0, 0, wave.mul(free).mul(0.035)));
  const sheet = new Mesh(new PlaneGeometry(0.46, 0.62, 20, 10).translate(0.235, 0.67, 0), cloth);
  flag.add(pole, knob, sheet);
  flag.traverse((o) => (o.castShadow = true));
  return flag;
}
