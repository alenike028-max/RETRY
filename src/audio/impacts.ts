import { Resonator, Smooth, soft } from './dsp';

type Random = () => number;

/** Short sounds, computed once and then played back. */
function sound(rate: number, seconds: number, step: (t: number) => number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(rate * seconds));
  const end = 0.04;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    out[i] = soft(step(t)) * Math.min(1, (seconds - t) / end);
  }
  return out;
}

const pick = (random: Random, low: number, high: number): number => low * (high / low) ** random();

/**
 * Car body against something hard: a dull blow, bodywork crumpling in dense uneven cracks,
 * then loose pieces falling, and glass in hard crashes. `force` goes from 0 to 1.
 * Bodywork is heavily damped, so nothing may ring on: that sounds like a bell.
 */
export function crashSound(rate: number, force: number, random: Random = Math.random): Float32Array<ArrayBuffer> {
  const blow = new Smooth(rate, 170 + 130 * force);
  const slap = new Smooth(rate, 1300 + 1500 * force);
  const crumple = new Smooth(rate, 1100 + 1300 * force);
  const crumpleEdge = new Smooth(rate, 190);
  const debris = new Smooth(rate, 2600);
  const debrisEdge = new Smooth(rate, 700);
  const glass = new Smooth(rate, 4200);
  const length = 0.09 + 0.3 * force;
  let phase = 0;
  let crack = 0;
  let fade = 0.004;
  let piece = 0;
  let shard = 0;
  return sound(rate, 0.4 + 1.2 * force, (t) => {
    const noise = random() * 2 - 1;
    // The weight of the car. The pitch drops fast, so it is felt more than heard.
    phase += (34 + 55 * Math.exp(-t * 40)) / rate;
    const thump = Math.sin(2 * Math.PI * phase) * Math.exp(-t * (20 - 8 * force)) * (0.5 + 0.5 * force);
    const body = blow.step(noise) * Math.exp(-t * (24 - 10 * force)) * (2.4 + 2 * force);
    const first = slap.step(noise) * Math.exp(-t * 75) * (0.7 + 0.8 * force);

    // Each fold is a short crack of a different size.
    const going = Math.exp(-t / length);
    if (random() < ((60 + 260 * force) * going) / rate) {
      crack = Math.max(crack, (0.25 + 0.75 * random() ** 2) * Math.sqrt(going));
      fade = 0.002 + 0.012 * random();
    }
    crack *= Math.exp(-1 / (rate * fade));
    const folded = crumple.step(noise * crack);
    const crunch = (folded - crumpleEdge.step(folded)) * (0.9 + 1.7 * force);

    if (force > 0.3 && t > 0.12 && random() < (26 * force * Math.exp(-t * 2.6)) / rate) piece = 0.2 + 0.5 * random();
    piece *= Math.exp(-1 / (rate * 0.005));
    const fallen = debris.step(noise * piece);
    if (force > 0.45 && t > 0.015 && random() < (190 * Math.exp(-t * 7)) / rate) shard = random() ** 2;
    shard *= Math.exp(-1 / (rate * 0.0018));
    const broken = noise * shard;
    return thump + body + first + crunch + (fallen - debrisEdge.step(fallen)) * 0.7 * force + (broken - glass.step(broken)) * 0.4 * force;
  });
}

/** Tells new crashes from a car that keeps leaning on what it hit. Times are in seconds. */
export class ContactFilter {
  private recent = 0;
  private last = -Infinity;

  /** Records a contact. True if it deserves a blow of its own. */
  hit(strength: number, now: number): boolean {
    const masked = this.recent * Math.exp((this.last - now) / 0.8);
    this.recent = Math.max(masked, strength);
    this.last = now;
    return strength > masked * 1.5;
  }

  /** 0 to 1. How much the bodywork is scraping. */
  rubbing(now: number): number {
    return now - this.last < 0.3 ? 0.35 : 0;
  }
}

/** Car into deep water. */
export function splashSound(rate: number, random: Random = Math.random): Float32Array<ArrayBuffer> {
  const wash = new Smooth(rate, 3000);
  const deep = new Smooth(rate, 160);
  const drops = Array.from({ length: 9 }, () => new Resonator(rate));
  let voice = 0;
  return sound(rate, 1.5, (t) => {
    const noise = random() * 2 - 1;
    wash.tune(500 + 3800 * Math.exp(-t * 3.4));
    const body = wash.step(noise);
    let out = (body - deep.step(body)) * 1.3 * Math.min(1, 0.35 + t * 14) * Math.exp(-t * 3.6);
    if (random() < (170 * Math.min(1, t * 5) * Math.exp(-t * 2)) / rate) {
      voice = (voice + 1) % drops.length;
      drops[voice]?.tune(pick(random, 600, 3200), 0.006).step(0.16 * random());
    }
    for (const d of drops) out += d.step(0);
    return out;
  });
}

/** Suspension hitting its stops after a jump. */
export function landingSound(rate: number, random: Random = Math.random): Float32Array<ArrayBuffer> {
  const dull = new Smooth(rate, 260);
  const parts = [128, 233, 417, 690].map((hz) => new Resonator(rate).tune(hz, 0.018));
  let phase = 0;
  return sound(rate, 0.5, (t) => {
    const push = (random() * 2 - 1) * Math.exp(-t * 45);
    phase += (42 + 45 * Math.exp(-t * 35)) / rate;
    let out = Math.sin(2 * Math.PI * phase) * Math.exp(-t * 17) * 0.8 + dull.step(push) * 2;
    for (const p of parts) out += p.step(push) * 0.12;
    return out;
  });
}

/** One stroke of the wiper across the glass. */
export function wiperSound(rate: number, random: Random = Math.random): Float32Array<ArrayBuffer> {
  const low = new Smooth(rate, 900);
  const lower = new Smooth(rate, 240);
  return sound(rate, 0.46, (t) => {
    const swish = low.step(random() * 2 - 1);
    const knock = Math.sin(2 * Math.PI * 95 * t) * Math.exp(-t * 60) * 0.35;
    return (swish - lower.step(swish)) * Math.sin((Math.PI * t) / 0.46) * 0.5 + knock;
  });
}

/** Echo of open country: a few reflections from trees and slopes, then a short wash. */
export function outdoorEcho(rate: number, random: Random = Math.random): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(rate * 0.9));
  const dull = new Smooth(rate, 2600);
  for (let i = 0; i < out.length; i++) out[i] = dull.step(random() * 2 - 1) * Math.exp((-i / rate) * 7.5) * 0.1;
  for (const [at, level] of [[0.031, 0.5], [0.058, -0.36], [0.094, 0.3], [0.151, -0.2], [0.232, 0.13]] as const) {
    const i = Math.round(at * rate);
    out[i] = (out[i] ?? 0) + level;
  }
  return out;
}
