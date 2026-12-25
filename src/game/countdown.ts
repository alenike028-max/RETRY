/** 3, 2, 1, go. Zero is the go signal. */
export type CountdownCall = 3 | 2 | 1 | 0;

const CALLS: readonly (readonly [at: number, call: CountdownCall])[] = [[1.4, 3], [2.5, 2], [3.6, 1], [4.7, 0]];

/** Seconds from the start of the countdown to the go signal. */
export const COUNTDOWN = CALLS.at(-1)?.[0] ?? 0;

export class Countdown {
  private time = 0;
  private next = 0;

  /** `hold` keeps the last light red for so many seconds more. */
  constructor(private readonly hold = 0) {}

  /** True once the car may move. */
  get released(): boolean {
    return this.next >= CALLS.length;
  }

  /** Returns the signal that is due now, or null. */
  update(dt: number): CountdownCall | null {
    this.time += dt;
    const due = CALLS[this.next];
    if (!due || this.time < due[0] + (due[1] === 0 ? this.hold : 0)) return null;
    this.next++;
    return due[1];
  }
}
