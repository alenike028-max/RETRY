import type { Vector3 } from 'three';

const MIN_STEP = 0.22;

/** Ring buffer of quads left behind by one tyre. Each quad has four vertices. */
export class SkidTrail {
  readonly positions: Float32Array;
  readonly strengths: Float32Array;
  segments = 0;
  private next = 0;
  private active = false;
  private last = { x: 0, y: 0, z: 0, strength: 0 };
  private readonly edge = new Float32Array(6);

  constructor(
    readonly capacity: number,
    private readonly width: number,
  ) {
    this.positions = new Float32Array(capacity * 12);
    this.strengths = new Float32Array(capacity * 4);
  }

  /** Adds a contact point. `side` is the unit vector across the tyre. Returns true if a quad was written. */
  mark(point: Vector3, side: Vector3, strength: number): boolean {
    const { last } = this;
    if (this.active && Math.hypot(point.x - last.x, point.y - last.y, point.z - last.z) < MIN_STEP) return false;
    const half = this.width / 2;
    const edge = [
      point.x + side.x * half,
      point.y + side.y * half,
      point.z + side.z * half,
      point.x - side.x * half,
      point.y - side.y * half,
      point.z - side.z * half,
    ];
    const joined = this.active;
    if (joined) {
      this.positions.set(this.edge, this.next * 12);
      this.positions.set(edge, this.next * 12 + 6);
      this.strengths.set([last.strength, last.strength, strength, strength], this.next * 4);
      this.next = (this.next + 1) % this.capacity;
      this.segments = Math.min(this.segments + 1, this.capacity);
    }
    this.edge.set(edge);
    this.last = { x: point.x, y: point.y, z: point.z, strength };
    this.active = true;
    return joined;
  }

  /** Ends the current strip. */
  lift(): void {
    this.active = false;
  }
}
