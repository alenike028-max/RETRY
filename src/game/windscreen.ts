/** Strokes per second. */
const PACE = 1.9;
/** Mud that one stroke leaves behind. */
const LEFT = 0.4;

const towards = (value: number, goal: number, step: number): number => (value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step));

/** What lies on the car's glass, 0..1 each, and the wipers that clear it. */
export class Windscreen {
  water = 0;
  /** Snow that has settled where no blade reaches. */
  snow = 0;
  mud = 0;
  /** Mud in the reach of the blades, before the present stroke. */
  mudSwept = 0;
  /** Position in the wiper cycle: 0..1 up, 1..2 down. */
  phase = 0;
  /** Seconds since the blades were parked. 0 while they move. */
  idle = 0;
  /** What the blades find on their first way up: the last value of `idle`. */
  before = 0;

  splash(mud: number): void {
    this.mud = Math.min(1, this.mud + mud);
    this.mudSwept = Math.min(1, this.mudSwept + mud);
  }

  /** Returns true when a blade turns at the end of a stroke. */
  update(dt: number, { rain, snow, wipers }: { rain: number; snow: number; wipers: boolean }): boolean {
    this.water = towards(this.water, rain, dt * (rain > this.water ? 0.6 : 0.12));
    this.snow = towards(this.snow, snow * 0.95, dt * (snow > 0 ? snow / 28 : 0.06 + rain * 0.2));
    const washed = Math.exp(-dt * (0.006 + rain * 0.07));
    this.mud *= washed;
    this.mudSwept *= washed;
    if (!wipers && this.phase === 0) {
      this.idle += dt;
      this.before = this.idle;
      return false;
    }
    this.idle = 0;
    const stroke = Math.floor(this.phase);
    this.phase += dt * PACE;
    if (Math.floor(this.phase) === stroke) return false;
    this.mudSwept *= LEFT;
    this.before = 0;
    if (this.phase >= 2) this.phase = wipers ? this.phase - 2 : 0;
    return true;
  }
}

export { LEFT as MUD_LEFT, PACE as WIPER_PACE };
