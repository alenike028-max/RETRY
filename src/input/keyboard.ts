import type { DrivingMode } from '../physics/assists';
import type { DriveInput } from '../physics/vehicle';
import { type Bindings, type Control, CONTROLS, DEFAULT_BINDINGS } from './bindings';

/** Steering travel per second while a key is held, at standstill. */
const STEER_RATE: Readonly<Record<DrivingMode, number>> = { arcade: 5.6, simcade: 5 };
const CENTRE_RATE = 8;
/** How far the first part of the travel is softened, so taps make small corrections: slow and at full softness. */
const CURVE: Readonly<Record<DrivingMode, readonly [slow: number, fast: number]>> = { arcade: [0.4, 1.2], simcade: [0, 0.9] };
/** The steering starts to soften at the first speed and is softest from the second, in m/s. */
const SOFT_FROM = 14;
const SOFT_FULL = 40;
const PEDAL_PRESS = 6;
const PEDAL_RELEASE = 10;

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** Turns on/off keys into progressive steering and pedals. */
export class KeyboardDriver {
  readonly drive: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  bindings: Bindings = DEFAULT_BINDINGS;
  private readonly down = new Set<string>();
  private travel = 0;

  /** Returns false when the key is not a driving control. */
  setKey(code: string, pressed: boolean): boolean {
    if (!CONTROLS.some((c) => this.bindings[c].includes(code))) return false;
    if (pressed) this.down.add(code);
    else this.down.delete(code);
    return true;
  }

  releaseAll(): void {
    this.down.clear();
  }

  update(dt: number, mode: DrivingMode, speed: number): void {
    const target = this.held('right') - this.held('left');
    const soft = Math.min(1, Math.max(0, (Math.abs(speed) - SOFT_FROM) / (SOFT_FULL - SOFT_FROM)));
    // Slower hands at speed, but never so slow that the wheel feels heavy.
    const rate = STEER_RATE[mode] / (1 + Math.abs(speed) / 60) / (1 + 0.3 * soft);
    // Letting go at speed eases the wheel straight; the opposite key always answers at once, to catch a slide.
    const back = target === 0 ? CENTRE_RATE / (1 + 1.8 * soft) : CENTRE_RATE;
    const centring = target === 0 || target * this.travel < 0;
    this.travel = approach(this.travel, target, (centring ? back : rate) * dt);
    const [slow, fast] = CURVE[mode];
    this.drive.steer = this.travel * Math.abs(this.travel) ** (slow + (fast - slow) * soft);
    this.drive.throttle = this.pedal(this.drive.throttle, 'throttle', dt);
    this.drive.brake = this.pedal(this.drive.brake, 'brake', dt);
    this.drive.handbrake = this.held('handbrake');
  }

  private pedal(value: number, control: Control, dt: number): number {
    const target = this.held(control);
    return approach(value, target, (target > value ? PEDAL_PRESS : PEDAL_RELEASE) * dt);
  }

  private held(control: Control): number {
    return this.bindings[control].some((code) => this.down.has(code)) ? 1 : 0;
  }
}
