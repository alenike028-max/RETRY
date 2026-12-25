import type { Quaternion, Vector3 } from 'three';

/** Poses kept for each second of race time. */
export const GHOST_RATE = 7.5;
/** Numbers in one pose: position, then rotation. */
const SIZE = 7;
/** Longest run worth keeping, in seconds. */
const LONGEST = 900;
/** Metres between two poses that only a repositioned car can cover. */
const JUMP = 60 / GHOST_RATE;

type Vec = Readonly<{ x: number; y: number; z: number }>;
type Quat = Readonly<{ x: number; y: number; z: number; w: number }>;

/** Writes down where the car is, at even steps of race time. A time penalty leaves it standing. */
export class GhostRecorder {
  readonly frames: number[] = [];
  private last: readonly number[] | null = null;

  add(time: number, p: Vec, q: Quat): void {
    const due = Math.floor(Math.min(time, LONGEST) * GHOST_RATE + 1e-6);
    if (this.frames.length / SIZE > due) return;
    const now = [p.x, p.y, p.z, q.x, q.y, q.z, q.w];
    while (this.frames.length / SIZE < due) this.frames.push(...(this.last ?? now));
    this.frames.push(...now);
    this.last = now;
  }
}

/** Plays back a recorded run. */
export class GhostTrack {
  /** Seconds. */
  readonly length: number;

  constructor(private readonly frames: readonly number[]) {
    this.length = (frames.length / SIZE - 1) / GHOST_RATE;
  }

  /** Writes the pose at a race time. Returns false when there is nothing to show. */
  sample(time: number, position: Vector3, rotation: Quaternion): boolean {
    if (time < 0 || time > this.length) return false;
    const at = time * GHOST_RATE;
    const i = Math.min(Math.floor(at), this.frames.length / SIZE - 2);
    let t = at - i;
    const step = Math.hypot(...[0, 1, 2].map((k) => this.value(i + 1, k) - this.value(i, k)));
    if (step > JUMP) t = Math.round(t);
    const smooth = step <= JUMP && this.near(i - 1, i) && this.near(i + 1, i + 2);
    const axis = (k: number): number => {
      const [a, b] = [this.value(i, k), this.value(i + 1, k)];
      if (!smooth) return a + (b - a) * t;
      // Catmull-Rom, so the ghost follows the bend between two poses.
      const [before, after] = [this.value(i - 1, k), this.value(i + 2, k)];
      return a + 0.5 * t * (b - before + t * (2 * before - 5 * a + 4 * b - after + t * (3 * (a - b) + after - before)));
    };
    position.set(axis(0), axis(1), axis(2));
    // The same rotation has two signs: take the nearer one.
    let dot = 0;
    for (let k = 3; k < SIZE; k++) dot += this.value(i, k) * this.value(i + 1, k);
    const turn = (k: number): number => this.value(i, k) * (1 - t) + this.value(i + 1, k) * t * (dot < 0 ? -1 : 1);
    rotation.set(turn(3), turn(4), turn(5), turn(6)).normalize();
    return true;
  }

  private value(frame: number, k: number): number {
    const last = this.frames.length / SIZE - 1;
    return this.frames[Math.min(Math.max(frame, 0), last) * SIZE + k] ?? 0;
  }

  private near(a: number, b: number): boolean {
    return Math.hypot(...[0, 1, 2].map((k) => this.value(b, k) - this.value(a, k))) <= JUMP;
  }
}

/** Position in centimetres as 24-bit and rotation as 16-bit whole numbers. */
const BYTES = 3 * 3 + 4 * 2;
const HALF = 1 << 23;

export function encodeGhost(frames: readonly number[]): string {
  const count = Math.floor(frames.length / SIZE);
  const bytes = new Uint8Array(count * BYTES);
  const view = new DataView(bytes.buffer);
  for (let f = 0, o = 0; f < count; f++) {
    for (let k = 0; k < SIZE; k++) {
      const v = frames[f * SIZE + k] ?? 0;
      if (k < 3) {
        const n = Math.min(HALF * 2 - 1, Math.max(0, Math.round(v * 100) + HALF));
        view.setUint8(o, n >> 16);
        view.setUint16(o + 1, n & 0xffff);
        o += 3;
      } else {
        view.setInt16(o, Math.round(v * 32767));
        o += 2;
      }
    }
  }
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

/** The poses, or null when the text is not a ghost. */
export function decodeGhost(text: string): number[] | null {
  let raw: string;
  try {
    raw = atob(text);
  } catch {
    return null;
  }
  if (raw.length < BYTES * 2 || raw.length % BYTES !== 0) return null;
  const view = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
  const frames: number[] = [];
  for (let o = 0; o < raw.length; ) {
    for (let k = 0; k < SIZE; k++) {
      if (k < 3) {
        frames.push(((view.getUint8(o) << 16) + view.getUint16(o + 1) - HALF) / 100);
        o += 3;
      } else {
        frames.push(view.getInt16(o) / 32767);
        o += 2;
      }
    }
  }
  return frames;
}
