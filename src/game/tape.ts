import { Quaternion, Vector3 } from 'three';
import type { Impact } from '../physics/damage';
import type { SurfaceId } from '../physics/surfaces';
import type { DriveInput, Vehicle } from '../physics/vehicle';
import { GhostRecorder } from './ghost';

/** Frames kept for each second of driving. */
export const TAPE_RATE = 20;
/** Half an hour. Longer runs keep their beginning. */
const MOST = TAPE_RATE * 1800;
const WHEEL_FROM = 13;
const PER_WHEEL = 6;
const SIZE = WHEEL_FROM + 4 * PER_WHEEL;
const GROUND: readonly SurfaceId[] = ['asphalt', 'gravel', 'mud', 'snow', 'grass', 'sand', 'water'];
/** Metres between two frames that only a repositioned car can cover. */
const JUMP = 5;

export interface TapeFrame {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly velocity: Vector3;
  readonly drive: { steer: number; throttle: number; brake: number; handbrake: number };
  readonly wheels: { length: number; spin: number; angle: number; steer: number; slip: number; surface: SurfaceId; grounded: boolean }[];
  gear: number;
  rpm: number;
  speed: number;
  raceTime: number;
}

/** Everything needed to show a run again. */
export class Tape {
  /** Where the other cars were, by time spent driving. */
  readonly others: GhostRecorder[] = [];
  private readonly data: number[] = [];
  private readonly crashes: { readonly at: number; readonly impact: Impact }[] = [];
  /** Reused by `at`: read it before the next call. */
  private readonly frame: TapeFrame = {
    position: new Vector3(), rotation: new Quaternion(), velocity: new Vector3(),
    drive: { steer: 0, throttle: 0, brake: 0, handbrake: 0 },
    wheels: [0, 1, 2, 3].map(() => ({ length: 0, spin: 0, angle: 0, steer: 0, slip: 0, surface: 'gravel' as SurfaceId, grounded: false })),
    gear: 1, rpm: 0, speed: 0, raceTime: 0,
  };

  /** Seconds of driving on the tape. */
  get length(): number {
    return Math.max(0, this.count - 1) / TAPE_RATE;
  }

  private get count(): number {
    return this.data.length / SIZE;
  }

  /** Call for every physics step. `time` is time spent driving, `raceTime` includes penalties. */
  record(time: number, raceTime: number, car: Vehicle, drive: DriveInput): void {
    if (this.count >= MOST || time * TAPE_RATE < this.count - 1e-6) return;
    const p = car.body.translation();
    const q = car.body.rotation();
    this.data.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, drive.steer, drive.throttle, drive.brake, car.drivetrain.gear, car.drivetrain.rpm, raceTime);
    for (const w of car.wheels) this.data.push(w.length, w.spin, w.angle, w.steer, w.slip, GROUND.indexOf(w.surface) + (w.grounded ? 10 : 0));
  }

  /** Call after each physics step with every other car, always in the same order. */
  recordOther(car: number, time: number, position: Readonly<Vector3>, rotation: Readonly<Quaternion>): void {
    (this.others[car] ??= new GhostRecorder()).add(time, position, rotation);
  }

  hit(time: number, impact: Impact): void {
    this.crashes.push({ at: time, impact });
  }

  /** Crashes after `from`, up to and including `to`. */
  hits(from: number, to: number): Impact[] {
    return this.crashes.filter((c) => c.at > from && c.at <= to).map((c) => c.impact);
  }

  at(time: number): TapeFrame {
    const { frame } = this;
    const last = Math.max(0, this.count - 1);
    const place = Math.min(Math.max(time * TAPE_RATE, 0), last);
    const a = Math.min(Math.floor(place), Math.max(0, last - 1));
    const b = Math.min(a + 1, last);
    const v = (f: number, k: number): number => this.data[f * SIZE + k] ?? 0;
    const moved = Math.hypot(v(b, 0) - v(a, 0), v(b, 1) - v(a, 1), v(b, 2) - v(a, 2));
    const cut = moved > JUMP;
    const t = cut ? Math.round(place - a) : place - a;
    const nearest = t < 0.5 ? a : b;
    const mix = (k: number): number => v(a, k) + (v(b, k) - v(a, k)) * t;
    frame.position.set(mix(0), mix(1), mix(2));
    const sign = v(a, 3) * v(b, 3) + v(a, 4) * v(b, 4) + v(a, 5) * v(b, 5) + v(a, 6) * v(b, 6) < 0 ? -1 : 1;
    const turn = (k: number): number => v(a, k) * (1 - t) + v(b, k) * t * sign;
    frame.rotation.set(turn(3), turn(4), turn(5), turn(6)).normalize();
    if (cut) frame.velocity.set(0, 0, 0);
    else frame.velocity.set(v(b, 0) - v(a, 0), v(b, 1) - v(a, 1), v(b, 2) - v(a, 2)).multiplyScalar(TAPE_RATE);
    const { x, y, z, w } = frame.rotation;
    frame.speed = frame.velocity.x * 2 * (x * z + w * y) + frame.velocity.y * 2 * (y * z - w * x) + frame.velocity.z * (1 - 2 * (x * x + y * y));
    Object.assign(frame.drive, { steer: mix(7), throttle: mix(8), brake: mix(9) });
    frame.gear = v(nearest, 10);
    frame.rpm = mix(11);
    frame.raceTime = mix(12);
    frame.wheels.forEach((wheel, i) => {
      const k = WHEEL_FROM + i * PER_WHEEL;
      wheel.length = mix(k);
      wheel.spin = mix(k + 1);
      wheel.angle = mix(k + 2);
      wheel.steer = mix(k + 3);
      wheel.slip = mix(k + 4);
      const code = v(nearest, k + 5);
      wheel.grounded = code >= 10;
      wheel.surface = GROUND[code % 10] ?? 'gravel';
    });
    return frame;
  }
}
