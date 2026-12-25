import type { SurfaceId } from '../physics/surfaces';
import { Resonator, Smooth, soft } from './dsp';

export interface GroundInput {
  /** m/s. */
  readonly speed: number;
  /** 0 rolls, 1 slides fully. */
  readonly slide: number;
  readonly surface: SurfaceId;
  readonly rain: number;
  /** m/s. */
  readonly wind: number;
  readonly inside: boolean;
  /** 0 in the air, 1 with the wheels on the ground. */
  readonly contact: number;
  /** 0 to 1. Metal on the road, after losing a wheel. */
  readonly scrape: number;
  /** 0 to 1. Punctured tyre slapping round. */
  readonly flat: number;
  readonly level: number;
}

interface Texture {
  /** Stones, crystals, or drops hit per metre of road, their pitch range, and how long they ring. */
  readonly grains: number;
  readonly low: number;
  readonly high: number;
  readonly ring: number;
  readonly grain: number;
  /** Steady noise under the grains: its pitch, and level when rolling and sliding. */
  readonly tone: number;
  readonly roll: number;
  readonly slide: number;
  /** Deep drumming of an uneven road through the suspension. */
  readonly rumble: number;
  /** Stones thrown against the floor of the car, per metre. */
  readonly stones: number;
}

const TEXTURES: Readonly<Record<SurfaceId, Texture>> = {
  asphalt: { grains: 0, low: 900, high: 1800, ring: 0.001, grain: 0, tone: 620, roll: 0.16, slide: 0.22, rumble: 0.1, stones: 0 },
  gravel: { grains: 24, low: 500, high: 2400, ring: 0.0004, grain: 0.95, tone: 300, roll: 0.12, slide: 0.42, rumble: 0.62, stones: 0.42 },
  mud: { grains: 7, low: 160, high: 420, ring: 0.002, grain: 0.3, tone: 240, roll: 0.2, slide: 0.4, rumble: 0.45, stones: 0.05 },
  snow: { grains: 18, low: 350, high: 1100, ring: 0.0006, grain: 0.24, tone: 280, roll: 0.16, slide: 0.3, rumble: 0.45, stones: 0 },
  grass: { grains: 9, low: 700, high: 2000, ring: 0.0005, grain: 0.14, tone: 300, roll: 0.16, slide: 0.32, rumble: 0.5, stones: 0.06 },
  sand: { grains: 14, low: 800, high: 2200, ring: 0.0004, grain: 0.1, tone: 320, roll: 0.2, slide: 0.4, rumble: 0.5, stones: 0.04 },
  water: { grains: 20, low: 500, high: 2600, ring: 0.004, grain: 0.26, tone: 1500, roll: 0.5, slide: 0.5, rumble: 0.2, stones: 0 },
};

const VOICES = 12;
const WHEEL_ROUND = 2.01;

/** Tyres, thrown stones, wind, and rain. Rough ground is built from many tiny impacts. */
export class GroundSynth {
  private input: GroundInput = { speed: 0, slide: 0, surface: 'asphalt', rain: 0, wind: 0, inside: false, contact: 1, scrape: 0, flat: 0, level: 0 };
  private readonly grains: readonly Resonator[];
  private readonly stones: readonly Resonator[];
  private readonly drops: readonly Resonator[];
  private readonly metal: readonly Resonator[];
  private readonly squeal: readonly Resonator[];
  private voice = 0;
  private readonly speed: Smooth;
  private readonly slide: Smooth;
  private readonly level: Smooth;
  private readonly contact: Smooth;
  private readonly body: Smooth;
  private readonly bodyEdge: Smooth;
  private readonly air: Smooth;
  private readonly airEdge: Smooth;
  private readonly gust: Smooth;
  private readonly drum: Smooth;
  private readonly drumEdge: Smooth;
  private readonly clumps: Smooth;
  private readonly wobble: Smooth;
  private readonly rainTone: Smooth;
  private squealPhase = 0;
  private round = 0;
  private surface: SurfaceId | null = null;

  constructor(private readonly rate: number, private readonly random: () => number = Math.random) {
    const pool = (n: number): Resonator[] => Array.from({ length: n }, () => new Resonator(rate).tune(1000, 0.001));
    this.grains = pool(VOICES);
    this.stones = pool(4);
    this.drops = pool(VOICES);
    this.metal = [310, 742, 1287, 2210, 3480].map((hz) => new Resonator(rate).tune(hz, 0.012));
    this.squeal = [860, 1240, 1730].map((hz) => new Resonator(rate).tune(hz, 0.004));
    this.speed = new Smooth(rate, 6);
    this.slide = new Smooth(rate, 9);
    this.level = new Smooth(rate, 9);
    this.contact = new Smooth(rate, 18);
    this.body = new Smooth(rate, 600);
    this.bodyEdge = new Smooth(rate, 90);
    this.air = new Smooth(rate, 400);
    this.airEdge = new Smooth(rate, 70);
    this.gust = new Smooth(rate, 0.45);
    this.drum = new Smooth(rate, 130);
    this.drumEdge = new Smooth(rate, 38);
    this.clumps = new Smooth(rate, 28);
    this.wobble = new Smooth(rate, 11);
    this.rainTone = new Smooth(rate, 2400);
  }

  set(input: GroundInput): void {
    this.input = input;
    if (input.surface !== this.surface) {
      this.surface = input.surface;
      this.body.tune(TEXTURES[input.surface].tone);
    }
    this.air.tune(230 + 22 * Math.abs(input.speed) + 20 * input.wind);
  }

  render(out: Float32Array): void {
    const { rate, random, input } = this;
    const dt = 1 / rate;
    const t = TEXTURES[input.surface];
    const inside = input.inside ? 1 : 0;
    for (let i = 0; i < out.length; i++) {
      const speed = this.speed.step(Math.abs(input.speed));
      const slide = this.slide.step(input.slide);
      const level = this.level.step(input.level);
      const pace = Math.min(speed / 32, 1.3);
      const noise = random() * 2 - 1;
      const slow = this.wobble.step(random() * 2 - 1) * 26;

      // --- Ground under the tyres ---
      const smoothed = this.body.step(noise);
      const rub = smoothed - this.bodyEdge.step(smoothed);
      const slipping = slide * Math.min(1, speed / 6);
      // Stones lie in patches, so the road comes in uneven bursts. A steady flow would sound like a stream.
      const clump = Math.min(3, Math.abs(this.clumps.step(random() * 2 - 1)) * 38);
      const patch = t.grains > 0 ? clump : 1;
      const deep = this.drum.step(noise);
      let ground = rub * (t.roll * pace * 1.6 + t.slide * slipping) * (0.55 + 0.45 * patch) * 1.5;
      ground += (deep - this.drumEdge.step(deep)) * t.rumble * pace * (0.5 + 0.6 * patch) * 6;
      const rush = Math.min(speed * t.grains * (1 + 0.8 * slipping), 900) * patch;
      if (random() < rush * dt) {
        const g = this.grains[(this.voice = (this.voice + 1) % VOICES)];
        g?.tune(t.low * (t.high / t.low) ** random(), t.ring * (0.6 + 0.8 * random()));
        // The ring is added below with the other voices.
        g?.step(t.grain * random() ** 3 * (0.45 + 0.75 * pace));
      }
      for (const g of this.grains) ground += g.step(0);
      if (random() < Math.min(speed, 40) * t.stones * (1 + 2 * slipping) * dt) {
        const s = this.stones[(this.voice = (this.voice + 1) % 4)];
        s?.tune(380 + 1500 * random(), 0.006 + 0.012 * random());
        s?.step((0.05 + 0.3 * random() ** 3) * (0.6 + 0.6 * inside));
      }
      for (const s of this.stones) ground += s.step(0);

      // Rubber grips and lets go hundreds of times a second.
      if (input.surface === 'asphalt' && slipping > 0.05) {
        this.squealPhase = (this.squealPhase + (640 + 7 * speed + 60 * slow) * dt) % 1;
        const stick = (this.squealPhase * 2 - 1) * 0.5 + noise * 0.25;
        for (const s of this.squeal) ground += s.step(stick) * 0.02 * slipping * (1 + 0.5 * slow);
      }

      // --- Broken wheels ---
      if (input.scrape > 0) {
        const grind = noise * (0.4 + Math.abs(slow)) * Math.min(1, speed / 9) * input.scrape;
        for (const m of this.metal) ground += m.step(grind) * 0.014;
      }
      this.round += (speed / WHEEL_ROUND) * dt;
      if (this.round >= 1) this.round -= 1;
      if (input.flat > 0) ground += rub * 8 * input.flat * Math.exp(-this.round * 16) * Math.min(1, speed / 5);

      // --- Weather ---
      const breeze = 1 + this.gust.step(random() * 2 - 1) * 90;
      const airy = this.air.step(noise);
      const air = (airy - this.airEdge.step(airy)) * (0.75 * pace * pace + input.wind * 0.045 * Math.max(0.2, breeze)) * (1 - 0.45 * inside);
      let rain = 0;
      if (input.rain > 0) {
        // Outside it hisses on the ground. Inside it drums on the roof.
        rain = (noise - this.rainTone.step(noise)) * input.rain * (inside ? 0.012 : 0.05);
        if (random() < input.rain * (inside ? 420 : 260) * dt) {
          const d = this.drops[(this.voice = (this.voice + 1) % VOICES)];
          d?.tune(inside ? 330 + 900 * random() : 2200 + 4200 * random(), inside ? 0.005 : 0.0012);
          d?.step((0.02 + 0.1 * random() ** 3) * (inside ? 1.3 : 0.8));
        }
        for (const d of this.drops) rain += d.step(0);
      }
      out[i] = soft((ground * this.contact.step(input.contact) * (1 - 0.35 * inside) + air + rain) * 1.1) * level;
    }
  }
}
