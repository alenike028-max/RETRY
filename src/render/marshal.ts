import { attribute, color, float, mix, positionGeometry, sin, smoothstep, time, uv, vec3 } from 'three/tsl';
import {
  BufferAttribute,
  type BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import type { Model } from './assets';
import { Person } from './crew';

export type Signal = 'show' | 'hold' | 'raise' | 'go' | 'rest';

const BODY = { show: { stop: 1 }, hold: { stop: 1 }, raise: { raise: 1 }, go: { go: 1 }, rest: { stand: 1 } } as const;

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

/** The official who starts the stage: plain work clothes, hi-vis vest, and a green flag. */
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
    if (model) markLimbs(model.scene);
    this.person = new Person(model, workClothes());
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

/** Notes how strongly each vertex follows the arm and hand bones. */
function markLimbs(scene: Object3D): void {
  scene.traverse((o) => {
    if (!(o instanceof SkinnedMesh)) return;
    const geometry = o.geometry as BufferGeometry;
    const names = o.skeleton.bones.map((b) => b.name);
    const index = geometry.getAttribute('skinIndex');
    const weight = geometry.getAttribute('skinWeight');
    const limb = new Float32Array(index.count * 2);
    for (let i = 0; i < index.count; i++) {
      for (let k = 0; k < 4; k++) {
        const name = names[index.getComponent(i, k)] ?? '';
        const w = weight.getComponent(i, k);
        if (/arm|hand/.test(name)) limb[i * 2] = (limb[i * 2] ?? 0) + w;
        if (name.startsWith('hand')) limb[i * 2 + 1] = (limb[i * 2 + 1] ?? 0) + w;
      }
    }
    geometry.setAttribute('limb', new BufferAttribute(limb, 2));
  });
}

/** Colours the driver model by height, so it shares nothing with the race suit. */
function workClothes(): MeshStandardNodeMaterial {
  const p = positionGeometry;
  const across = p.x.abs();
  // Share of the vertex that follows the arms and the hands.
  const limb = attribute<'vec2'>('limb', 'vec2');
  const band = (value: typeof p.y, from: number, to: number) => smoothstep(from - 0.004, from + 0.004, value).mul(smoothstep(to - 0.004, to + 0.004, value).oneMinus());
  const trousers = color('#3d444a');
  const sleeves = color('#59636a');
  const vest = color('#c8d422');
  const tape = color('#c9ced0');
  const arm = smoothstep(0.45, 0.55, limb.x);
  const torso = mix(vest, tape, band(p.y, 0.13, 0.18).max(band(p.y, 0.29, 0.34)).max(band(across, 0.09, 0.13).mul(smoothstep(0.34, 0.35, p.y))));
  let shade = mix(trousers, torso, smoothstep(0.015, 0.025, p.y));
  shade = mix(shade, sleeves, arm);
  shade = mix(shade, color('#15181a'), smoothstep(0.45, 0.55, limb.y));
  shade = mix(shade, color('#17130f'), smoothstep(-0.74, -0.73, p.y).oneMinus());
  const visor = band(p.y, 0.735, 0.83).mul(smoothstep(0.05, 0.06, p.z));
  const helmet = mix(color('#d9d9d4'), color('#0d1013'), visor);
  const head = smoothstep(0.625, 0.635, p.y);
  const material = new MeshStandardNodeMaterial();
  material.colorNode = mix(shade, helmet, head);
  material.roughnessNode = mix(float(0.88), mix(float(0.4), float(0.15), visor), head);
  return material;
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
