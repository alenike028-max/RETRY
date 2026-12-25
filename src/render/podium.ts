import {
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  Quaternion,
  Vector2,
  Vector3,
} from 'three/webgpu';
import type { Model } from './assets';
import { LEG_LENGTH, Person } from './crew';

/** Where first, second, and third stand on the podium prop. */
const STEPS = [[0, 1.125], [1.65, 0.87], [-1.65, 0.72]] as const;
const SUITS = ['#ffd9a0', '#bcd4ff', '#ffb9ae'] as const;
const PIECES = 420;
const PAPER = ['#ff5a2b', '#f2b705', '#1f9e5d', '#2d7be0', '#e9e7e1', '#d23b7d'].map((c) => new Color(c));
/** Size of the cloud of confetti, metres. */
const CLOUD = [9, 6.5, 6] as const;

interface Piece {
  readonly at: Vector3;
  readonly axis: Vector3;
  readonly fall: number;
  readonly spin: number;
  readonly phase: number;
}

/** The three best crews of a championship, a cup, and confetti. The steps belong to the finish camp. */
export class PodiumParty {
  readonly root = new Group();
  private readonly crew: Person[];
  private readonly pieces: Piece[] = [];
  private readonly confetti: InstancedMesh;
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly place = new Vector3();
  private readonly unit = new Vector3(1, 1, 1);
  private clock = 0;

  constructor(model: Model | null) {
    this.crew = STEPS.map(([x, y], i) => {
      const person = new Person(model);
      person.root.position.set(x, y + LEG_LENGTH, -1);
      person.root.rotation.y = -x * 0.12;
      person.root.traverse((o) => {
        if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
        // Each crew has a suit of its own.
        o.material = o.material.clone();
        (o.material as MeshStandardMaterial).color.set(SUITS[i] ?? '#ffffff');
      });
      person.snap({ stop: 1 });
      this.root.add(person.root);
      return person;
    });
    const winner = this.crew[0];
    const hand = winner?.root.getObjectByName('hand_R') ?? winner?.arm;
    const trophy = cup();
    trophy.position.set(0, 0.1, 0);
    hand?.add(trophy);

    this.confetti = new InstancedMesh(new PlaneGeometry(0.07, 0.045), new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.5 }), PIECES);
    this.confetti.frustumCulled = false;
    for (let i = 0; i < PIECES; i++) {
      this.pieces.push({
        at: new Vector3((Math.random() - 0.5) * CLOUD[0], Math.random() * CLOUD[1], (Math.random() - 0.5) * CLOUD[2] + 0.5),
        axis: new Vector3().randomDirection(),
        fall: 0.7 + Math.random() * 0.7,
        spin: 3 + Math.random() * 7,
        phase: Math.random() * 9,
      });
      this.confetti.setColorAt(i, PAPER[i % PAPER.length] ?? new Color());
    }
    this.root.add(this.confetti);
  }

  update(dt: number): void {
    this.clock += dt;
    this.crew.forEach((person, i) => {
      // They cheer in turns, the winner most of the time.
      const up = Math.sin(this.clock * (1.1 + i * 0.17) + i * 2.1) > (i === 0 ? -0.6 : 0.25);
      person.pose(up ? { raise: 1 } : { stop: 1 });
      person.update(dt);
    });
    this.pieces.forEach((p, i) => {
      const t = this.clock + p.phase;
      // Thrown up at first, then falling without end.
      const y = (((p.at.y - this.clock * p.fall) % CLOUD[1]) + CLOUD[1]) % CLOUD[1];
      this.place.set(p.at.x + Math.sin(t * 1.3) * 0.35, y + 0.2, p.at.z + Math.cos(t * 1.1) * 0.35);
      this.turn.setFromAxisAngle(p.axis, t * p.spin);
      this.confetti.setMatrixAt(i, this.matrix.compose(this.place, this.turn, this.unit));
    });
    this.confetti.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.confetti.geometry.dispose();
    this.confetti.dispose();
  }
}

function cup(): Mesh {
  const outline = [[0, 0], [0.07, 0], [0.07, 0.02], [0.02, 0.05], [0.018, 0.12], [0.05, 0.16], [0.085, 0.24], [0.095, 0.33], [0.085, 0.33], [0.07, 0.24], [0, 0.17]];
  const mesh = new Mesh(new LatheGeometry(outline.map(([x = 0, y = 0]) => new Vector2(x, y)), 24), new MeshStandardNodeMaterial({ color: '#e8b53a', metalness: 0.9, roughness: 0.25, side: DoubleSide }));
  mesh.castShadow = true;
  return mesh;
}
