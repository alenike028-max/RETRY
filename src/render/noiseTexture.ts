import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu';
import { fbm, seededRandom } from '../world/noise';

const SIZE = 256;

/** Tiling noise. R: broad patches, G: medium detail, B: fine grain, A: a second broad layer. */
export function createNoiseTexture(): DataTexture {
  const random = seededRandom(77);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const level = (v: number): number => Math.max(0, Math.min(255, 127.5 + 190 * v));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const i = (y * SIZE + x) * 4;
      data[i] = level(fbm(u * 6, v * 6, 4, 6));
      data[i + 1] = level(fbm(u * 28, v * 28, 3, 28));
      data[i + 2] = random() * 255;
      data[i + 3] = level(fbm(u * 5 + 0.5, v * 5 + 0.5, 4, 5));
    }
  }
  return tiling(data, SIZE);
}

const ROAD_SIZE = 1024;

/**
 * Tiling road detail. R: cracks in asphalt, G: pebbles, B: height of the loose surface,
 * A: where cracks and puddles gather.
 */
export function createRoadTexture(): DataTexture {
  const data = new Uint8Array(ROAD_SIZE * ROAD_SIZE * 4);
  const slabs = scatter(9, 5);
  const plates = scatter(34, 6);
  const stones = scatter(58, 7);
  const grit = scatter(131, 8);
  for (let y = 0; y < ROAD_SIZE; y++) {
    for (let x = 0; x < ROAD_SIZE; x++) {
      const u = x / ROAD_SIZE;
      const v = y / ROAD_SIZE;
      const i = (y * ROAD_SIZE + x) * 4;
      const patch = fbm(u * 5 + 0.3, v * 5, 3, 5);
      // Bend the cell borders, so cracks wander instead of forming polygons.
      const wu = u + 0.012 * fbm(u * 22, v * 22, 3, 22);
      const wv = v + 0.012 * fbm(u * 22 + 0.5, v * 22 + 0.5, 3, 22);
      const long = Math.max(0, 1 - border(slabs, wu, wv) / 0.035);
      const fine = patch > 0.12 ? Math.max(0, 1 - border(plates, wu, wv) / 0.09) * Math.min(1, (patch - 0.12) * 8) : 0;
      const pebble = Math.max(stone(stones, u, v), 0.6 * stone(grit, u, v));
      data[i] = 255 * Math.min(1, Math.max(long * (patch > -0.2 ? 1 : 0), fine));
      data[i + 1] = 255 * pebble;
      data[i + 2] = Math.max(0, Math.min(255, 110 * pebble + 100 + 150 * fbm(u * 18, v * 18, 3, 18)));
      data[i + 3] = Math.max(0, Math.min(255, 127.5 + 230 * patch));
    }
  }
  return tiling(data, ROAD_SIZE);
}

interface Cells {
  readonly n: number;
  readonly points: Float32Array;
}

/** One random point in each cell of an n by n grid. */
function scatter(n: number, seed: number): Cells {
  const random = seededRandom(seed);
  return { n, points: Float32Array.from({ length: n * n * 2 }, () => 0.1 + 0.8 * random()) };
}

/** Height of a rounded stone, 0..1. Sizes vary, so the grid underneath does not show. */
function stone({ n, points }: Cells, u: number, v: number): number {
  const [x, y] = [u * n, v * n];
  const [cx, cy] = [Math.floor(x), Math.floor(y)];
  let top = 0;
  for (let j = cy - 1; j <= cy + 1; j++) {
    for (let i = cx - 1; i <= cx + 1; i++) {
      const k = ((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 2;
      const [px, py] = [points[k] ?? 0, points[k + 1] ?? 0];
      const size = (px * 7.31 + py * 3.77) % 1;
      const radius = 0.22 + 0.62 * size * size;
      const d2 = ((i + px - x) ** 2 + (j + py - y) ** 2) / (radius * radius);
      if (d2 < 1) top = Math.max(top, Math.sqrt(1 - d2) * (0.45 + 0.55 * size));
    }
  }
  return top;
}

/** Distances to the two closest points, in cells. */
function closest({ n, points }: Cells, u: number, v: number): [number, number] {
  const [x, y] = [u * n, v * n];
  const [cx, cy] = [Math.floor(x), Math.floor(y)];
  let [a, b] = [9, 9];
  for (let j = cy - 1; j <= cy + 1; j++) {
    for (let i = cx - 1; i <= cx + 1; i++) {
      const k = ((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 2;
      const d = (i + (points[k] ?? 0) - x) ** 2 + (j + (points[k + 1] ?? 0) - y) ** 2;
      if (d < a) [a, b] = [d, a];
      else if (d < b) b = d;
    }
  }
  return [Math.sqrt(a), Math.sqrt(b)];
}

function border(cells: Cells, u: number, v: number): number {
  const [a, b] = closest(cells, u, v);
  return b - a;
}

function tiling(data: Uint8Array<ArrayBuffer>, size: number): DataTexture {
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
