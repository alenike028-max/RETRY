/** Frames in a row that may fail before the game counts as stopped. */
const LIMIT = 30;

/** Runs frames, and reports when none of them works any more. */
export class Watchdog {
  private failed = 0;

  constructor(private readonly report: (cause: unknown) => void) {}

  run(frame: () => void): void {
    try {
      frame();
      this.failed = 0;
    } catch (cause) {
      this.failed++;
      if (this.failed === 1) console.error(cause);
      if (this.failed === LIMIT) this.report(cause);
    }
  }
}
