/** Seconds of quiet before the progress is sent, and before another attempt. */
const QUIET = 4;
const AGAIN = 30;

/** Keeps the online copy of the progress up to date without a request for every small change. */
export class Sync {
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Something has changed since the last copy that arrived. */
  private due = false;

  constructor(
    private readonly read: () => string,
    private readonly send: (save: string, leaving?: boolean) => Promise<boolean>,
  ) {}

  touch(): void {
    this.due = true;
    this.wait(QUIET);
  }

  /** Sends what is waiting at once, such as when the page closes or the player signs out. */
  async flush(leaving = false): Promise<void> {
    if (!this.due) return;
    this.cancel();
    this.due = false;
    if (await this.send(this.read(), leaving)) return;
    this.due = true;
    this.wait(AGAIN);
  }

  /** Forgets what is waiting: somebody else is playing now. */
  drop(): void {
    this.cancel();
    this.due = false;
  }

  private wait(seconds: number): void {
    this.cancel();
    this.timer = setTimeout(() => void this.flush(), seconds * 1000);
  }

  private cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
