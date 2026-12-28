/** Below this many frames a second the picture is lightened. */
const SLOW = 48;
/** Seconds over which the speed is judged. */
const SPAN = 1.5;
/** Slow stretches in a row before anything changes. */
const PATIENCE = 2;
/** A frame longer than this is a hitch, such as loading or a hidden tab, and says nothing about the computer. */
const HITCH = 0.25;

/** Watches how fast frames arrive, and asks for a lighter picture when the computer cannot keep up. */
export class Pace {
  /** Share of the chosen sharpness, and of the distances at which things are drawn. */
  static readonly STEPS = [
    { pixels: 1, range: 1 },
    { pixels: 0.85, range: 0.8 },
    { pixels: 0.72, range: 0.62 },
    { pixels: 0.6, range: 0.48 },
  ] as const;
  level = 0;
  private frames = 0;
  private time = 0;
  private slow = 0;

  get step(): (typeof Pace.STEPS)[number] {
    return Pace.STEPS[this.level] ?? Pace.STEPS[0];
  }

  reset(): void {
    this.level = this.frames = this.time = this.slow = 0;
  }

  /** Call for each frame of a run. Returns whether the level changed. */
  frame(seconds: number): boolean {
    if (seconds > HITCH) return false;
    this.frames++;
    this.time += seconds;
    if (this.time < SPAN) return false;
    this.slow = this.frames / this.time < SLOW ? this.slow + 1 : 0;
    this.frames = this.time = 0;
    if (this.slow < PATIENCE || this.level >= Pace.STEPS.length - 1) return false;
    this.slow = 0;
    this.level++;
    return true;
  }
}
