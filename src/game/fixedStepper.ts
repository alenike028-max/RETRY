/** Longest stretch of time simulated for one frame, in seconds. */
const MAX_FRAME = 0.1;

/** Runs a fixed-rate simulation from variable-length frames. */
export class FixedStepper {
  private accumulator = 0;

  constructor(private readonly dt: number) {}

  /** Runs due steps and returns how far the next one has progressed, 0..1. */
  advance(frameTime: number, step: () => void): number {
    this.accumulator += Math.min(Math.max(frameTime, 0), MAX_FRAME);
    while (this.accumulator >= this.dt) {
      this.accumulator -= this.dt;
      step();
    }
    return this.accumulator / this.dt;
  }
}
