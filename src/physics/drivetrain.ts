import { CAR } from './config';

const RAD_TO_RPM = 60 / (2 * Math.PI);

export function engineTorque(rpm: number): number {
  const curve = CAR.engine.torque;
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (!first || !last) return 0;
  if (rpm <= first[0]) return first[1];
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1];
    const b = curve[i];
    if (a && b && rpm <= b[0]) {
      return a[1] + ((b[1] - a[1]) * (rpm - a[0])) / (b[0] - a[0]);
    }
  }
  return last[1];
}

/** Overall ratio for a gear: -1 reverse, 0 neutral, 1..5 forward. Reverse is negative. */
export function gearRatio(gear: number): number {
  if (gear < 0) return -CAR.gearbox.reverse;
  if (gear === 0) return 0;
  return CAR.gearbox.ratios[gear - 1] ?? 0;
}

export const TOP_GEAR = CAR.gearbox.ratios.length;

export class Drivetrain {
  gear = 1;
  rpm: number = CAR.engine.idleRpm;
  private shiftTimer = 0;
  private cooldown = 0;

  /** `gearing` multiplies every ratio: above 1 for quicker starts, below 1 for more speed. */
  constructor(private readonly gearing = 1) {}

  get shifting(): boolean {
    return this.shiftTimer > 0;
  }

  reset(): void {
    this.gear = 1;
    this.rpm = CAR.engine.idleRpm;
    this.shiftTimer = 0;
    this.cooldown = 0;
  }

  shiftTo(gear: number): void {
    const target = Math.max(-1, Math.min(TOP_GEAR, gear));
    if (target === this.gear) return;
    this.gear = target;
    this.shiftTimer = CAR.gearbox.shiftTime;
    this.cooldown = 0.35;
  }

  /** Manual shift. Reverse is refused while moving forward, and over-revving downshifts too. */
  requestShift(direction: 1 | -1, speed: number): boolean {
    const target = this.gear + direction;
    if (target < -1 || target > TOP_GEAR) return false;
    if (target === -1 && speed > 2) return false;
    if (target === 1 && speed < -2) return false;
    if (direction < 0 && target > 0 && this.rpmIn(target, speed) > CAR.engine.maxRpm * 1.04) return false;
    this.shiftTo(target);
    return true;
  }

  /** Picks gears from ground speed, so wheelspin does not cause hunting. */
  autoShift(speed: number, throttle: number): void {
    if (this.gear < 1 || this.shifting || this.cooldown > 0) return;
    const upshiftRpm = 5400 + 1800 * throttle;
    if (this.gear < TOP_GEAR && this.rpmIn(this.gear, speed) > upshiftRpm) {
      this.shiftTo(this.gear + 1);
    } else if (this.gear > 1 && this.rpmIn(this.gear - 1, speed) < 3300 + 1900 * throttle) {
      this.shiftTo(this.gear - 1);
    }
  }

  /** Advances the engine and returns total torque at the wheels. */
  update(dt: number, throttle: number, wheelSpeed: number, clutchOpen: boolean): number {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    const { idleRpm, maxRpm, launchRpm } = CAR.engine;
    const ratio = gearRatio(this.gear) * this.gearing;
    const coupled = Math.abs(wheelSpeed * ratio) * RAD_TO_RPM;
    const open = clutchOpen || ratio === 0 || this.shifting;

    // While the clutch slips the engine holds a throttle-dependent speed.
    const free = open ? idleRpm + (maxRpm - idleRpm) * throttle : idleRpm + (launchRpm - idleRpm) * throttle;
    const target = open ? free : Math.max(coupled, free);
    this.rpm += (Math.min(target, maxRpm) - this.rpm) * Math.min(1, dt * (open ? 9 : 28));
    if (open) return 0;

    if (coupled > maxRpm) return -Math.sign(wheelSpeed) * 60 * Math.abs(ratio);
    let torque = engineTorque(Math.max(coupled, free)) * throttle * CAR.gearbox.efficiency * ratio;
    if (coupled > idleRpm * 1.2) {
      const engineBrake = (1 - throttle) * (12 + coupled * 0.0075);
      torque -= Math.sign(wheelSpeed) * engineBrake * Math.abs(ratio);
    }
    return torque;
  }

  /** Engine inertia felt by each wheel through the current gear. */
  reflectedInertia(clutchOpen: boolean): number {
    if (clutchOpen || this.shifting || this.gear === 0) return 0;
    return (CAR.engine.inertia * (gearRatio(this.gear) * this.gearing) ** 2) / 4;
  }

  private rpmIn(gear: number, speed: number): number {
    return rpmAt(speed, gear) * this.gearing;
  }
}

export function rpmAt(speed: number, gear: number): number {
  return Math.abs((speed / CAR.wheelRadius) * gearRatio(gear)) * RAD_TO_RPM;
}
