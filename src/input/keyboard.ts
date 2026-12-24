import type { DrivingMode } from '../physics/assists';
import type { DriveInput } from '../physics/vehicle';

type Control = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake';

const CONTROLS: Readonly<Record<string, Control>> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'throttle',
  ArrowUp: 'throttle',
  KeyS: 'brake',
  ArrowDown: 'brake',
  Space: 'handbrake',
};

/** Steering travel per second while a key is held, at standstill. */
const STEER_RATE: Readonly<Record<DrivingMode, number>> = { arcade: 3, simcade: 3.6 };
const CENTRE_RATE = 5.5;
const PEDAL_PRESS = 6;
const PEDAL_RELEASE = 10;

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** Turns on/off keys into progressive steering and pedals. */
export class KeyboardDriver {
  readonly drive: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  private readonly down = new Set<string>();
  private travel = 0;

  /** Returns false when the key is not a driving control. */
  setKey(code: string, pressed: boolean): boolean {
    if (!(code in CONTROLS)) return false;
    if (pressed) this.down.add(code);
    else this.down.delete(code);
    return true;
  }

  releaseAll(): void {
    this.down.clear();
  }

  update(dt: number, mode: DrivingMode, speed: number): void {
    const target = this.held('right') - this.held('left');
    // Slower hands at speed: at 40 m/s the wheel turns at under half the rate.
    const rate = STEER_RATE[mode] / (1 + Math.abs(speed) / 32);
    const centring = target === 0 || target * this.travel < 0;
    this.travel = approach(this.travel, target, (centring ? CENTRE_RATE : rate) * dt);
    // Arcade softens the first part of the travel, so taps make small corrections.
    const curve = mode === 'arcade' ? Math.abs(this.travel) ** 0.5 : 1;
    this.drive.steer = this.travel * curve;
    this.drive.throttle = this.pedal(this.drive.throttle, 'throttle', dt);
    this.drive.brake = this.pedal(this.drive.brake, 'brake', dt);
    this.drive.handbrake = this.held('handbrake');
  }

  private pedal(value: number, control: Control, dt: number): number {
    const target = this.held(control);
    return approach(value, target, (target > value ? PEDAL_PRESS : PEDAL_RELEASE) * dt);
  }

  private held(control: Control): number {
    for (const code of this.down) if (CONTROLS[code] === control) return 1;
    return 0;
  }
}
