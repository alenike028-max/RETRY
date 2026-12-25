/** Building blocks for the sound models. They run on the audio thread, so nothing here allocates per sample. */

/** Struck object: rings at one frequency and fades out. */
export class Resonator {
  private a = 0;
  private b = 0;
  private gain = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(private readonly rate: number) {}

  /** `ring` is the time in seconds until the sound has faded to a third. */
  tune(hz: number, ring: number): this {
    const r = Math.exp(-1 / (ring * this.rate));
    const w = (2 * Math.PI * Math.min(hz, this.rate * 0.45)) / this.rate;
    this.a = 2 * r * Math.cos(w);
    this.b = -r * r;
    // Keeps the height of the first swing independent of the pitch.
    this.gain = Math.sin(w);
    return this;
  }

  step(x: number): number {
    const y = this.a * this.y1 + this.b * this.y2 + x * this.gain;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** One-pole low-pass filter. */
export class Smooth {
  value = 0;
  private k = 1;

  constructor(private readonly rate: number, hz: number) {
    this.tune(hz);
  }

  tune(hz: number): this {
    this.k = 1 - Math.exp((-2 * Math.PI * hz) / this.rate);
    return this;
  }

  step(x: number): number {
    return (this.value += (x - this.value) * this.k);
  }
}

/** Pipe with an open end: sound comes back inverted and duller. */
export class Pipe {
  private readonly line: Float32Array;
  private readonly tone: Smooth;
  private at = 0;

  constructor(rate: number, seconds: number, private readonly reflection: number, dullness: number) {
    this.line = new Float32Array(Math.max(1, Math.round(rate * seconds)));
    this.tone = new Smooth(rate, dullness);
  }

  step(x: number): number {
    const y = x - this.reflection * this.tone.step(this.line[this.at] ?? 0);
    this.line[this.at] = y;
    this.at = (this.at + 1) % this.line.length;
    return y;
  }
}

/** Rounds off peaks instead of cutting them. */
export const soft = (x: number): number => Math.tanh(x);
