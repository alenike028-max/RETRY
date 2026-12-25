import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, type Object3D, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three/webgpu';
import type { Route } from '../world/route';
import type { Stage } from '../world/stage';
import { bend } from './arms';

type Spot = readonly [x: number, y: number];

export interface Sketch {
  readonly points: readonly Spot[];
  readonly me: Spot;
}

const STEP = 12;

/** The road from above, fitted to a screen. +Z points right, because stages mostly run that way. */
export function sketch(route: Route, from: number, to: number, index: number, width: number, height: number, margin = 16): Sketch {
  // World +X is to the left when looking along +Z, which is up here.
  const raw = (i: number): Spot => [route.z(i), -route.x(i)];
  const count = Math.max(2, Math.ceil((to - from) / STEP));
  const points = Array.from({ length: count + 1 }, (_, k) => raw(Math.min(to, from + ((to - from) * k) / count)));
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - margin * 2) / Math.max(1, x1 - x0), (height - margin * 2) / Math.max(1, y1 - y0));
  const fit = ([x, y]: Spot): Spot => [width / 2 + (x - (x0 + x1) / 2) * scale, height / 2 + (y - (y0 + y1) / 2) * scale];
  return { points: points.map(fit), me: fit(raw(Math.min(to, Math.max(from, index)))) };
}

const turn = new Quaternion();
const own = new Quaternion();

/** Turns a bone so that what lies along `from` lies along `to`, both in the world. */
function swing(bone: Object3D, from: Vector3, to: Vector3): void {
  turn.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(own).premultiply(turn);
  if (bone.parent) own.premultiply(bone.parent.getWorldQuaternion(turn).invert());
  bone.quaternion.copy(own);
  bone.updateWorldMatrix(false, true);
}

/** Bends an arm so that the wrist gets to `wanted`. `pole` is where the elbow points. All in the world. */
export function reachFor([upper, fore, hand]: readonly [Object3D, Object3D, Object3D], wanted: Vector3, pole: Vector3): void {
  upper.updateWorldMatrix(true, true);
  const place = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3());
  const [shoulder, elbow, wrist] = [place(upper), place(fore), place(hand)];
  const goal = bend(shoulder, wanted, elbow.distanceTo(shoulder), wrist.distanceTo(elbow), pole, new Vector3());
  swing(upper, elbow.sub(shoulder), goal.clone().sub(shoulder));
  const from = place(fore);
  swing(fore, place(hand).sub(from), wanted.clone().sub(from));
}

const [WIDE, TALL] = [0.29, 0.195];
/** How far the endless road is shown behind and ahead of the car, in metres. */
const [PAST, COMING] = [250, 1100];
/** Seconds between two pictures. */
const REFRESH = 0.5;

/** The tablet on the co-driver's knees, with the road on it. */
export class Roadbook {
  readonly root = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private readonly screen: MeshBasicNodeMaterial;
  private stage: Stage | null = null;
  private due = 0;

  constructor() {
    this.canvas.width = 540;
    this.canvas.height = 348;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.screen = new MeshBasicNodeMaterial({ map: this.texture, fog: false });
    this.screen.color.setScalar(1.1);
    const shell = new Mesh(new BoxGeometry(WIDE, TALL, 0.014), new MeshStandardNodeMaterial({ color: '#15181a', roughness: 0.7 }));
    shell.castShadow = true;
    const glass = new Mesh(new PlaneGeometry(WIDE - 0.024, TALL - 0.022), this.screen);
    glass.position.z = 0.0078;
    this.root.add(shell, glass);
  }

  /** Where a wrist goes to hold it by the side, in the world. 1 is the co-driver's left. */
  edge(side: 1 | -1, out: Vector3): Vector3 {
    return this.root.localToWorld(out.set(-side * (WIDE / 2 + 0.055), -0.06, -0.035));
  }

  open(stage: Stage): void {
    this.stage = stage;
    this.due = 0;
  }

  update(dt: number, index: number): void {
    this.due -= dt;
    if (this.due > 0 || !this.stage) return;
    this.due = REFRESH;
    this.draw(this.stage, index);
  }

  private draw({ route, spec, start, finish }: Stage, index: number): void {
    const c = this.canvas.getContext('2d');
    if (!c) return;
    const { width, height } = this.canvas;
    const open = !Number.isFinite(finish);
    const [from, to] = open ? [Math.max(0, index - PAST), Math.min(route.count - 1, index + COMING)] : [start, finish];
    const { points, me } = sketch(route, from, to, index, width, height - 58, 26);
    c.fillStyle = '#10171a';
    c.fillRect(0, 0, width, height);
    c.fillStyle = '#1d272b';
    c.fillRect(0, 0, width, 58);
    c.font = '600 32px Bahnschrift, "Arial Narrow", sans-serif';
    c.textBaseline = 'middle';
    c.fillStyle = '#f0eee8';
    c.textAlign = 'left';
    c.fillText(spec.name, 20, 31, width - 190);
    c.textAlign = 'right';
    c.fillStyle = '#e8a27d';
    c.fillText(`${(Math.max(0, open ? index - start : finish - index) / 1000).toFixed(1)} km`, width - 20, 31);
    c.save();
    c.translate(0, 58);
    c.lineJoin = c.lineCap = 'round';
    for (const [colour, line] of [['#3a484e', 15], ['#e9e6de', 7]] as const) {
      c.strokeStyle = colour;
      c.lineWidth = line;
      c.beginPath();
      points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
    }
    c.fillStyle = '#e0622f';
    c.strokeStyle = '#10171a';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(me[0], me[1], 12, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.restore();
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.screen.dispose();
  }
}
