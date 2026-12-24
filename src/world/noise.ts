function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth value noise in -1..1. With `period` set, it tiles every `period` units. */
export function valueNoise(x: number, y: number, period = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const wrap = (n: number): number => (period > 0 ? ((n % period) + period) % period : n);
  const a = hash(wrap(xi), wrap(yi));
  const b = hash(wrap(xi + 1), wrap(yi));
  const c = hash(wrap(xi), wrap(yi + 1));
  const d = hash(wrap(xi + 1), wrap(yi + 1));
  return 2 * (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) - 1;
}

/** Fractal noise, roughly in -1..1. */
export function fbm(x: number, y: number, octaves: number, period = 0): number {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * valueNoise(x * frequency, y * frequency, period * frequency);
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum;
}

/** Small seeded generator, for reproducible placement. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
