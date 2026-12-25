import { describe, expect, it } from 'vitest';
import { type EngineInput, EngineSynth } from '../src/audio/engineSynth';
import { type GroundInput, GroundSynth } from '../src/audio/groundSynth';
import { Smooth } from '../src/audio/dsp';
import { ContactFilter, crashSound, landingSound, splashSound } from '../src/audio/impacts';

const RATE = 48000;

/** Repeatable noise, so results do not depend on luck. */
function seeded(): () => number {
  let s = 12345;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const rms = (a: Float32Array): number => Math.sqrt(a.reduce((t, v) => t + v * v, 0) / a.length);
const peak = (a: Float32Array): number => a.reduce((t, v) => Math.max(t, Math.abs(v)), 0);

/** Strength of one frequency, from a windowed Fourier sum. */
function tone(a: Float32Array, hz: number): number {
  let re = 0;
  let im = 0;
  a.forEach((v, i) => {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / a.length);
    re += v * w * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += v * w * Math.sin((2 * Math.PI * hz * i) / RATE);
  });
  return Math.hypot(re, im) / a.length;
}

const CRUISE: EngineInput = { rpm: 5000, throttle: 1, speed: 25, shifting: false, misfire: 0, level: 1 };

function engine(input: Partial<EngineInput>, seconds = 0.5, synth = new EngineSynth(RATE, seeded())): { exhaust: Float32Array; bay: Float32Array } {
  synth.set({ ...CRUISE, ...input });
  // Let the smoothing settle first.
  synth.render(new Float32Array(RATE / 2), new Float32Array(RATE / 2));
  const exhaust = new Float32Array(RATE * seconds);
  const bay = new Float32Array(RATE * seconds);
  synth.render(exhaust, bay);
  return { exhaust, bay };
}

function ground(input: Partial<GroundInput>): Float32Array {
  const synth = new GroundSynth(RATE, seeded());
  synth.set({ speed: 0, slide: 0, surface: 'gravel', rain: 0, wind: 0, inside: false, contact: 1, scrape: 0, flat: 0, level: 1, ...input });
  synth.render(new Float32Array(RATE / 2));
  const out = new Float32Array(RATE / 2);
  synth.render(out);
  return out;
}

describe('engine sound', () => {
  it('has its pitch at two explosions per turn of the crankshaft', () => {
    for (const rpm of [3000, 6000]) {
      const { exhaust } = engine({ rpm });
      const firing = rpm / 30;
      expect(tone(exhaust, firing)).toBeGreaterThan(4 * tone(exhaust, firing * 1.37));
    }
  });

  it('is uneven, like real cylinders, so it does not sound like an organ', () => {
    const { exhaust } = engine({ rpm: 6000 });
    // Half the firing frequency only exists when the cylinders differ.
    expect(tone(exhaust, 100)).toBeGreaterThan(0.01 * tone(exhaust, 200));
  });

  it('is louder on the throttle and silent when switched off', () => {
    expect(rms(engine({ throttle: 1 }).exhaust)).toBeGreaterThan(1.6 * rms(engine({ throttle: 0, rpm: 2500 }).exhaust));
    const off = engine({ level: 0 });
    expect(peak(off.exhaust) + peak(off.bay)).toBeLessThan(0.002);
  });

  it('bangs when the driver lifts at high revs', () => {
    const synth = new EngineSynth(RATE, seeded());
    engine({ rpm: 6500, throttle: 1 }, 1.5, synth);
    const { exhaust } = engine({ rpm: 6000, throttle: 0 }, 1, synth);
    expect(peak(exhaust) / rms(exhaust)).toBeGreaterThan(4.5);
  });

  it('lets the turbo breathe out after lifting', () => {
    const lifted = new EngineSynth(RATE, seeded());
    engine({ throttle: 1 }, 1.5, lifted);
    lifted.set({ ...CRUISE, throttle: 0 });
    const after = new Float32Array(RATE / 4);
    lifted.render(new Float32Array(RATE / 4), after);
    expect(rms(after)).toBeGreaterThan(1.5 * rms(engine({ throttle: 0 }).bay));
  });

  it('never clips or breaks', () => {
    for (const rpm of [0, 900, 7600, 9000]) {
      for (const throttle of [0, 1]) {
        const { exhaust, bay } = engine({ rpm, throttle, misfire: 0.6 });
        expect(peak(exhaust)).toBeLessThanOrEqual(1);
        expect(peak(bay)).toBeLessThanOrEqual(1);
        expect([...exhaust, ...bay].every(Number.isFinite)).toBe(true);
      }
    }
  });
});

describe('road sound', () => {
  it('is silent at a standstill in calm weather', () => {
    expect(peak(ground({}))).toBeLessThan(0.002);
  });

  it('grows with speed on every surface', () => {
    for (const surface of ['asphalt', 'gravel', 'mud', 'snow', 'grass', 'sand', 'water'] as const) {
      expect(rms(ground({ surface, speed: 30 }))).toBeGreaterThan(1.5 * rms(ground({ surface, speed: 6 })));
      expect(peak(ground({ surface, speed: 45, slide: 1 }))).toBeLessThanOrEqual(1);
    }
  });

  it('rumbles on loose ground instead of hissing like running water', () => {
    for (const surface of ['gravel', 'mud', 'snow', 'grass', 'sand'] as const) {
      for (const speed of [10, 28]) {
        const all = ground({ surface, speed });
        const filter = new Smooth(RATE, 350);
        const low = all.map((v) => filter.step(v));
        const high = all.map((v, i) => v - (low[i] ?? 0));
        expect(rms(low), `${surface} ${speed}`).toBeGreaterThan(rms(high));
      }
    }
  });

  it('crackles on gravel and hums on asphalt', () => {
    // Stones are heard above the deep drumming of the road.
    const crest = (a: Float32Array): number => {
      const filter = new Smooth(RATE, 900);
      const high = a.map((v) => v - filter.step(v));
      return peak(high) / rms(high);
    };
    expect(crest(ground({ surface: 'gravel', speed: 20 }))).toBeGreaterThan(1.3 * crest(ground({ surface: 'asphalt', speed: 20 })));
  });

  it('squeals only when sliding on asphalt', () => {
    const squeal = (input: Partial<GroundInput>): number => rms(ground({ speed: 20, ...input }));
    expect(squeal({ surface: 'asphalt', slide: 1 })).toBeGreaterThan(2 * squeal({ surface: 'asphalt' }));
  });

  it('leaves only the wind while the car flies', () => {
    expect(rms(ground({ speed: 25, contact: 0 }))).toBeLessThan(0.5 * rms(ground({ speed: 25 })));
  });

  it('plays rain, wind, and a bare hub scraping the road', () => {
    for (const input of [{ rain: 1 }, { rain: 1, inside: true }, { wind: 12 }, { speed: 10, surface: 'asphalt', scrape: 1 }] as const) {
      expect(rms(ground(input))).toBeGreaterThan(0.004);
    }
  });
});

describe('impacts', () => {
  it('are louder and longer in harder crashes', () => {
    const energy = (a: Float32Array): number => a.reduce((t, v) => t + v * v, 0);
    expect(energy(crashSound(RATE, 1, seeded()))).toBeGreaterThan(3 * energy(crashSound(RATE, 0.15, seeded())));
  });

  it('crunch in a crash instead of ringing like a bell', () => {
    const random = seeded();
    for (const force of [0.12, 0.35, 0.65, 1]) {
      const after = crashSound(RATE, force, random).subarray(RATE * 0.06, RATE * 0.26);
      const tones = Array.from({ length: 140 }, (_, i) => tone(after, 200 * 15 ** (i / 139))).sort((a, b) => a - b);
      expect((tones[139] ?? 0) / (tones[70] ?? 1), `force ${force}`).toBeLessThan(7);
    }
  });

  it('start at once, end in silence, and never clip', () => {
    for (const sound of [crashSound(RATE, 1, seeded()), crashSound(RATE, 0.2, seeded()), splashSound(RATE, seeded()), landingSound(RATE, seeded())]) {
      expect(peak(sound)).toBeLessThanOrEqual(1);
      expect(peak(sound)).toBeGreaterThan(0.1);
      expect(peak(sound.subarray(0, RATE / 20))).toBeGreaterThan(0.05);
      expect(peak(sound.subarray(-200))).toBeLessThan(0.01);
    }
  });
});

describe('contact with an obstacle', () => {
  it('is one blow, then rubbing, while the car leans on it', () => {
    const contact = new ContactFilter();
    const blows = [contact.hit(22, 0)];
    for (let t = 0.14; t < 4; t += 0.14) blows.push(contact.hit(1.4, t));
    expect(blows.filter(Boolean)).toHaveLength(1);
    expect(contact.rubbing(4)).toBeGreaterThan(0.2);
    expect(contact.rubbing(5)).toBe(0);
  });

  it('is heard again when it is a new crash', () => {
    const contact = new ContactFilter();
    expect(contact.hit(4, 0)).toBe(true);
    expect(contact.hit(9, 0.3)).toBe(true);
    expect(contact.hit(4, 6)).toBe(true);
  });
});
