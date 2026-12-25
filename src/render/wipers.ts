import { type Camera, Group, Matrix4, Mesh, type Object3D, Quaternion, Raycaster, Vector2, Vector3 } from 'three/webgpu';

const STEPS = 12;
/** Space between a blade and the glass, in metres. */
const GAP = 0.006;

type Rows = readonly [Vector3, Vector3, Vector3];
export interface GlassView {
  /** Give a point of the glass times its depth: to the left, upwards, and the depth's divisor. */
  readonly rows: Rows;
  /** Give the direction of the look, in the car's frame. */
  readonly ray: Rows;
  readonly eye: Vector3;
  /** Distance of the glass from the eye, square to the glass. */
  readonly ahead: number;
}

/** Blade travel, 0..1, at a point of the wiper cycle: 0..1 up, 1..2 down. */
export const stroke = (phase: number): number => (1 - Math.cos(Math.PI * phase)) / 2;
/** When the blade passes a point on the way up. */
export const strokeTime = (fraction: number): number => Math.acos(1 - 2 * Math.min(1, Math.max(0, fraction))) / Math.PI;

const verticesOf = (object: Object3D): Vector3[] => {
  const out: Vector3[] = [];
  object.updateWorldMatrix(true, true);
  object.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const position = o.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) out.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld));
  });
  return out;
};

const mean = (points: readonly Vector3[]): Vector3 => points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(Math.max(1, points.length));

export interface Blade {
  /** Turns about the foot of the arm. */
  readonly root: Group;
  /** Underside of the blade, from the arm to the tip, as offsets from the pivot. */
  readonly edge: readonly Vector3[];
  readonly poses: readonly Quaternion[];
  /** Nearest and farthest part of the rubber from the pivot, in metres. */
  readonly reach: readonly [number, number];
  /** Resting direction, in radians upwards from the car's right. */
  readonly rest: number;
  /** Radians from rest to the top, where the blade stands upright. */
  readonly travel: number;
  readonly pivot: Vector2;
  tip(): Vector3;
  /** How far up the stroke a point of the glass is, 0..1 between rest and top. */
  fraction(x: number, y: number): number;
}

/**
 * Finds the windscreen of a car model, and moves the wipers over it.
 * The models are in the car's frame: left is +X, up is +Y, forward is +Z.
 */
export class WiperRig {
  readonly blades: readonly Blade[];
  /** Points out of the glass. */
  private readonly normal = new Vector3();
  /** Up along the glass. */
  private readonly up = new Vector3();
  private readonly centre = new Vector3();
  private readonly ray = new Raycaster();

  constructor(private readonly glass: Object3D, wipers: readonly Object3D[]) {
    this.measureGlass();
    this.blades = wipers.map((w) => this.mount(w));
  }

  /** `sweep` is 0 at rest and 1 at the top. */
  pose(sweep: number): void {
    const at = Math.min(1, Math.max(0, sweep)) * STEPS;
    const i = Math.min(STEPS - 1, Math.floor(at));
    for (const { root, poses } of this.blades) {
      const [from, to] = [poses[i], poses[i + 1]];
      if (from && to) root.quaternion.slerpQuaternions(from, to, at - i);
    }
  }

  /** Position in the plane of the glass: to the left, and upwards. */
  onGlass(p: Vector3): Vector2 {
    return new Vector2(p.x, p.clone().sub(this.centre).dot(this.up));
  }

  fromGlass(x: number, y: number): Vector3 {
    return this.centre.clone().setX(0).addScaledVector(this.up, y).add(new Vector3(x, 0, 0));
  }

  /** Smallest and largest distance of the rubber from the glass, where there is glass below it. */
  clearance({ root, edge }: Blade): { least: number; most: number } {
    const gaps = edge.flatMap((e) => {
      const p = e.clone().applyQuaternion(root.quaternion).add(root.position);
      const height = this.heightAt(p);
      return height === null ? [] : [-height];
    });
    return { least: Math.min(...gaps), most: Math.max(...gaps) };
  }

  /**
   * Rows that turn a screen point (x, y, 1), from -1 to 1, into a point of the glass times a divisor.
   * The divisor is positive for what lies ahead.
   */
  screenToGlass(camera: Camera, car: Matrix4): GlassView {
    const toCar = car.clone().invert().multiply(camera.matrixWorld);
    const eye = new Vector3().setFromMatrixPosition(toCar);
    const p = camera.projectionMatrix.elements;
    // Directions in the car's frame for a step in x, a step in y, and the middle of the screen.
    const dirs = [new Vector3(1 / p[0], 0, 0), new Vector3(0, 1 / p[5], 0), new Vector3((p[8] ?? 0) / p[0], (p[9] ?? 0) / p[5], -1)].map((d) =>
      d.applyMatrix4(new Matrix4().extractRotation(toCar)),
    );
    const ahead = this.centre.clone().sub(eye).dot(this.normal);
    const height = eye.clone().sub(this.centre).dot(this.up);
    const row = (f: (d: Vector3) => number): Vector3 => new Vector3(...(dirs.map(f) as [number, number, number]));
    return {
      eye, ahead,
      ray: [row((d) => d.x), row((d) => d.y), row((d) => d.z)],
      rows: [
        row((d) => eye.x * d.dot(this.normal) + d.x * ahead),
        row((d) => height * d.dot(this.normal) + d.dot(this.up) * ahead),
        row((d) => d.dot(this.normal)),
      ],
    };
  }

  /** The average slope of the glass ahead of the cabin that faces up and forward. */
  private measureGlass(): void {
    let area = 0;
    this.glass.updateWorldMatrix(true, true);
    this.glass.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const position = o.geometry.getAttribute('position');
      const { index } = o.geometry;
      const corner = (i: number): Vector3 => new Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
      for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
        const n = b.clone().sub(a).cross(c.clone().sub(a));
        const size = n.length();
        if (size < 1e-9) continue;
        n.divideScalar(n.y < 0 ? -size : size);
        const middle = a.add(b).add(c).divideScalar(3);
        if (n.z < 0.25 || n.y < 0.5 || Math.abs(n.x) > 0.35 || middle.z < 0 || middle.y < 0.35) continue;
        this.normal.addScaledVector(n, size);
        this.centre.addScaledVector(middle, size);
        area += size;
      }
    });
    if (area === 0) throw new Error('The car has no windscreen');
    this.normal.setX(0).normalize();
    this.centre.divideScalar(area).setX(0);
    this.up.set(0, this.normal.z, -this.normal.y);
  }

  /** How far the glass is above a point, or null beside the glass. */
  private heightAt(p: Vector3): number | null {
    this.ray.set(p.clone().addScaledVector(this.normal, 0.3), this.normal.clone().negate());
    this.ray.far = 0.6;
    const hit = this.ray.intersectObject(this.glass, true)[0];
    return hit ? 0.3 - hit.distance : null;
  }

  /** Both arms are fixed at their left end, and rest along the lower edge of the glass. */
  private mount(object: Object3D): Blade {
    const points = verticesOf(object);
    const left = Math.max(...points.map((p) => p.x));
    const foot = points.filter((p) => p.x > left - 0.04);
    const pivot = mean(foot);
    const length = Math.max(...points.map((p) => p.distanceTo(pivot)));
    // The lowest vertex of each stretch, leaving out the arm's joint.
    const edge: Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      const [from, to] = [0.3 + i * 0.0875, 0.3 + (i + 1) * 0.0875].map((f) => f * length) as [number, number];
      const stretch = points.map((p) => p.clone().sub(pivot)).filter((d) => d.length() >= from && d.length() <= to);
      const lowest = stretch.sort((a, b) => a.dot(this.normal) - b.dot(this.normal))[0];
      if (lowest) edge.push(lowest);
    }
    const end = edge[edge.length - 1];
    if (!end) throw new Error('A wiper has no blade');
    const rest = Math.atan2(end.dot(this.up), -end.x);
    const travel = Math.PI / 2 - rest;

    const poses = Array.from({ length: STEPS + 1 }, (_, i) => {
      // From the car's right towards the top is a turn against the normal.
      const turn = new Quaternion().setFromAxisAngle(this.normal, (-travel * i) / STEPS);
      if (i === 0) return turn;
      // The glass is curved, so the arm lifts just enough to lie on it.
      let lift = -Infinity;
      for (const e of edge) {
        const d = e.clone().applyQuaternion(turn);
        const height = this.heightAt(d.clone().add(pivot));
        if (height !== null) lift = Math.max(lift, (height + GAP) / d.length());
      }
      if (!Number.isFinite(lift)) return turn;
      const along = end.clone().applyQuaternion(turn).projectOnPlane(this.normal).normalize();
      return new Quaternion().setFromAxisAngle(along.cross(this.normal), lift).multiply(turn);
    });

    const root = new Group();
    root.name = object.name;
    root.position.copy(pivot);
    object.position.sub(pivot);
    root.add(object);
    const at = this.onGlass(pivot);
    return {
      root, edge, poses, rest, travel, pivot: at,
      reach: [0.24 * length, length],
      tip: () => end.clone().applyQuaternion(root.quaternion).add(root.position),
      fraction: (x, y) => (Math.atan2(y - at.y, at.x - x) - rest) / travel,
    };
  }
}
