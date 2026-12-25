import { Quaternion, Vector3 } from 'three';

type Vec = Readonly<{ x: number; y: number; z: number }>;
type Quat = Readonly<{ x: number; y: number; z: number; w: number }>;

/** Keeps the last two physics poses and interpolates between them for rendering. */
export class PoseBuffer {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  private readonly p0 = new Vector3();
  private readonly p1 = new Vector3();
  private readonly q0 = new Quaternion();
  private readonly q1 = new Quaternion();

  /** The newest pose, without interpolation. */
  readonly latest = { position: this.p1, rotation: this.q1 } as const;

  push(position: Vec, rotation: Quat): void {
    this.p0.copy(this.p1);
    this.q0.copy(this.q1);
    this.p1.copy(position);
    this.q1.set(rotation.x, rotation.y, rotation.z, rotation.w);
  }

  /** Jumps to a pose, for spawning and recovery. */
  reset(position: Vec, rotation: Quat): void {
    this.push(position, rotation);
    this.push(position, rotation);
  }

  sample(alpha: number): void {
    this.position.lerpVectors(this.p0, this.p1, alpha);
    this.rotation.slerpQuaternions(this.q0, this.q1, alpha);
  }
}
