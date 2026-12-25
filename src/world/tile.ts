import { seededRandom, valueNoise } from './noise';
import type { Barrier, BarrierKind, PaceNote, Route } from './route';
import type { RoadsideItems } from './roadside';
import type { Stage } from './stage';
import type { Biome } from './stages';

export const NEAR_SIZE = 64;
export const FAR_SIZE = 512;
/** Route points covered by one road section. */
export const SECTION = 32;
const NEAR_CELL = 2;
const FAR_CELL = 16;
/** Terrain is sunk under the road mesh, which carries the exact driving height. */
const SINK = 0.4;
const BARRIER_STEP = 2;

export type PlantKind = 'tree_a' | 'tree_b' | 'spruce' | 'bush' | 'rock';

export interface Plant {
  readonly kind: PlantKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
}

export interface Tile {
  readonly key: string;
  readonly type: 'near' | 'far';
  /** World position of the lowest corner. */
  readonly x: number;
  readonly z: number;
  readonly size: number;
  readonly cells: number;
  /** Row-major along X, then Z. */
  readonly heights: Float32Array;
  readonly normals: Float32Array;
  /** Drop applied to vertices hidden under the road mesh. */
  readonly sunk: Float32Array;
  readonly plants: readonly Plant[];
  /** Grass tufts as x, y, z, size. */
  readonly grass: Float32Array;
}

export type SignKind = 'left' | 'right' | 'hairpinLeft' | 'hairpinRight' | 'jump' | 'crest' | 'narrow' | 'animals' | 'ford' | 'bridge' | 'tunnel' | 'village';

export interface Sign {
  readonly kind: SignKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface BarrierSegment {
  readonly kind: BarrierKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  /** 1 left of the road, -1 right of it. */
  readonly side: 1 | -1;
  /** Pieces are longer outside a bend than inside it. */
  readonly length: number;
}

/** Two metres of bridge deck. */
export interface DeckSlab {
  readonly x: number;
  /** Driving height. */
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
}

/** Road surface and roadside objects for a stretch of route. */
export interface Section extends RoadsideItems {
  readonly key: string;
  readonly number: number;
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** Signed distance as a fraction of the half width where 1 is the edge, and metres along. */
  readonly road: Float32Array;
  /** Weights of asphalt, gravel, mud, snow. */
  readonly splat: Float32Array;
  readonly sand: Float32Array;
  readonly index: Uint32Array;
  readonly barriers: readonly BarrierSegment[];
  readonly signs: readonly Sign[];
  readonly decks: readonly DeckSlab[];
}

/** Runs a builder to the end. Builders yield so the game can spread them over frames. */
export function finish<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** Plants tried per square metre near the road, and which ones grow. */
const FLORA: Readonly<Record<Biome, { density: number; grass: number; kinds: readonly (readonly [PlantKind, number])[] }>> = {
  forest: { density: 0.02, grass: 1, kinds: [['tree_a', 0.34], ['tree_b', 0.3], ['spruce', 0.16], ['bush', 0.2]] },
  alpine: { density: 0.015, grass: 0.7, kinds: [['spruce', 0.72], ['bush', 0.12], ['rock', 0.16]] },
  nordic: { density: 0.021, grass: 0.5, kinds: [['spruce', 0.78], ['tree_b', 0.1], ['bush', 0.12]] },
  desert: { density: 0.0022, grass: 0.05, kinds: [['rock', 0.7], ['bush', 0.3]] },
  moor: { density: 0.011, grass: 1, kinds: [['spruce', 0.42], ['tree_a', 0.2], ['bush', 0.28], ['rock', 0.1]] },
};

export function* buildTile(stage: Stage, ix: number, iz: number, type: 'near' | 'far'): Generator<void, Tile> {
  const size = type === 'near' ? NEAR_SIZE : FAR_SIZE;
  const cell = type === 'near' ? NEAR_CELL : FAR_CELL;
  const cells = size / cell;
  const n = cells + 1;
  const [x0, z0] = [ix * size, iz * size];
  // One extra ring of samples gives matching normals at the border.
  const wide = n + 2;
  const raw = new Float32Array(wide * wide);
  for (let j = 0; j < wide; j++) {
    for (let i = 0; i < wide; i++) raw[j * wide + i] = stage.terrainAt(x0 + (i - 1) * cell, z0 + (j - 1) * cell);
    if (j % 4 === 3) yield;
  }
  const heights = new Float32Array(n * n);
  const normals = new Float32Array(n * n * 3);
  const sunk = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const at = (j + 1) * wide + i + 1;
      const k = j * n + i;
      heights[k] = raw[at] ?? 0;
      const nx = (raw[at - 1] ?? 0) - (raw[at + 1] ?? 0);
      const nz = (raw[at - wide] ?? 0) - (raw[at + wide] ?? 0);
      const l = Math.hypot(nx, 2 * cell, nz);
      normals.set([nx / l, (2 * cell) / l, nz / l], k * 3);
      if (type === 'near') {
        const { index, distance } = stage.route.nearest(x0 + i * cell, z0 + j * cell, 16);
        // Bridges have no verge to hide a dip beside them.
        const verge = byBridge(stage.route, index) ? 0.5 : 4.4;
        if (distance < stage.route.half(index) + verge) sunk[k] = SINK;
      }
    }
    if (j % 8 === 7) yield;
  }
  const { plants, grass } = yield* grow(stage, ix, iz, type, size);
  return { key: `${type}:${ix}:${iz}`, type, x: x0, z: z0, size, cells, heights, normals, sunk, plants, grass };
}

function byBridge(route: Route, index: number): boolean {
  return route.deck(index) || route.deck(Math.max(0, index - 3)) || route.deck(Math.min(route.count - 1, index + 3));
}

function* grow(stage: Stage, ix: number, iz: number, type: 'near' | 'far', size: number): Generator<void, { plants: Plant[]; grass: Float32Array }> {
  const { route, spec } = stage;
  const flora = FLORA[spec.biome];
  const random = seededRandom(Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ spec.seed);
  const plants: Plant[] = [];
  const grass: number[] = [];
  const tries = Math.round(size * size * flora.density * (type === 'near' ? 1 : 0.16));
  for (let t = 0; t < tries; t++) {
    if (t % 24 === 23) yield;
    const x = (ix + random()) * size;
    const z = (iz + random()) * size;
    const pick = random();
    const [size1, yaw] = [random(), random() * Math.PI * 2];
    // Woods thin out in patches.
    if (valueNoise(x * 0.018, z * 0.018) < -0.25 + 0.25 * random()) continue;
    let sum = 0;
    const kind = flora.kinds.find(([, share]) => (sum += share) > pick)?.[0] ?? 'bush';
    const near = route.nearest(x, z, 40);
    const gap = near.distance - route.half(near.index);
    if (type === 'far' ? near.distance < Infinity : gap < (kind === 'bush' ? 2.4 : 3.8)) continue;
    if (type === 'near' && near.distance < Infinity && stage.roadside.occupied(near.index, near.across, gap)) continue;
    const river = stage.riverAt(x, z);
    const y = stage.terrainAt(x, z);
    if (river && y < river.level + 0.4) continue;
    const slope = Math.hypot(stage.terrainAt(x + 1.5, z) - y, stage.terrainAt(x, z + 1.5) - y) / 1.5;
    if (slope > (kind === 'rock' ? 1.6 : 0.85)) continue;
    plants.push({ kind, x, y: y - 0.05, z, scale: 0.75 + size1 * 0.6, yaw });
  }
  if (type === 'near' && !stage.snowy && flora.grass > 0) {
    const tufts = Math.round(size * size * 0.42 * flora.grass);
    for (let t = 0; t < tufts; t++) {
      if (t % 100 === 99) yield;
      const x = (ix + random()) * size;
      const z = (iz + random()) * size;
      const s = 0.45 + random() * 0.55;
      const near = route.nearest(x, z, 34);
      const gap = near.distance - route.half(near.index);
      if (gap < 0.9 || near.distance === Infinity) continue;
      // Tents stand on trampled ground.
      if (gap > 6 && gap < 14 && stage.flatAt(near.index) > 0) continue;
      const y = stage.terrainAt(x, z);
      const river = stage.riverAt(x, z);
      if (river && y < river.level + 0.1) continue;
      grass.push(x, y - 0.03, z, s * (gap < 2 ? 0.55 : 1));
    }
  }
  return { plants, grass: new Float32Array(grass) };
}

/** Positions across the road: multiples of the half width plus metres. */
const PROFILE: readonly (readonly [half: number, extra: number])[] = [
  [-1, -8], [-1, -5], [-1, -3], [-1, -1.3], [-1, 0], [-0.5, 0], [0, 0], [0.5, 0], [1, 0], [1, 1.3], [1, 3], [1, 5], [1, 8],
];

export function buildSection(stage: Stage, number: number): Section {
  const { route } = stage;
  const from = number * SECTION;
  const last = Math.min(route.count - 1, from + SECTION);
  const rows = Math.max(0, last - from + 1);
  const cols = PROFILE.length;
  const position = new Float32Array(rows * cols * 3);
  const normal = new Float32Array(rows * cols * 3);
  const road = new Float32Array(rows * cols * 2);
  const splat = new Float32Array(rows * cols * 4);
  const sand = new Float32Array(rows * cols);
  const index: number[] = [];
  // A row on each side of the section gives matching normals at the joins.
  const grid: number[][][] = [];
  for (let r = -1; r <= rows; r++) grid.push(crossSection(stage, from + r));

  for (let r = 0; r < rows; r++) {
    const weights = surfaceWeights(stage, from + r);
    const half = route.half(from + r);
    const dark = stage.tunnelAt(from + r) > 0;
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const p = grid[r + 1]?.[c] ?? [0, 0, 0];
      position.set(p, k * 3);
      const a = grid[r]?.[c] ?? p;
      const b = grid[r + 2]?.[c] ?? p;
      const left = grid[r + 1]?.[Math.min(cols - 1, c + 1)] ?? p;
      const right = grid[r + 1]?.[Math.max(0, c - 1)] ?? p;
      const [ux = 0, uy = 0, uz = 0] = [0, 1, 2].map((m) => (b[m] ?? 0) - (a[m] ?? 0));
      const [vx = 0, vy = 0, vz = 0] = [0, 1, 2].map((m) => (left[m] ?? 0) - (right[m] ?? 0));
      // Forward cross left points up.
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      normal.set([nx / l, ny / l, nz / l], k * 3);
      const [f, e] = PROFILE[c] ?? [0, 0];
      const out = f * half + e;
      // No grass grows in a tunnel.
      road.set([dark ? Math.min(half - 0.05, Math.max(0.05 - half, out)) : out, from + r], k * 2);
      splat.set(weights.slice(0, 4), k * 4);
      sand[k] = weights[4] ?? 0;
      if (r < rows - 1 && c < cols - 1) index.push(k, k + cols, k + 1, k + 1, k + cols, k + cols + 1);
    }
  }
  return {
    key: `road:${number}`,
    number,
    position,
    normal,
    road,
    splat,
    sand,
    index: new Uint32Array(index),
    barriers: route.barriers.flatMap((b) => barrierSegments(stage, b, from, from + SECTION)),
    signs: route.notes.flatMap((note) => signFor(stage, note, from, from + SECTION)),
    decks: deckSlabs(stage, from),
    ...stage.roadside.between(from, from + SECTION),
  };
}

function crossSection(stage: Stage, i: number): number[][] {
  const { route } = stage;
  const h = route.headingAt(i);
  const half = route.half(i);
  const deck = route.deck(i);
  return PROFILE.map(([f, e], c) => {
    const edge = half + 0.6;
    const wanted = f * half + e;
    const offset = deck ? Math.min(edge, Math.max(-edge, wanted)) : wanted;
    const x = route.x(i) + Math.cos(h) * offset;
    const z = route.z(i) - Math.sin(h) * offset;
    if (deck || Math.abs(offset) <= half) return [x, route.y(i), z];
    const buried = c === 0 || c === PROFILE.length - 1 ? 0.6 : 0;
    return [x, stage.terrainAt(x, z) - buried, z];
  });
}

/** Surfaces fade into each other over a few metres. */
function surfaceWeights(stage: Stage, i: number): number[] {
  const order = ['asphalt', 'gravel', 'mud', 'snow', 'sand'] as const;
  const sum = [0, 0, 0, 0, 0];
  for (let k = -5; k <= 5; k++) {
    const at = order.findIndex((s) => s === stage.route.surfaceOf(i + k));
    sum[at] = (sum[at] ?? 0) + 1 / 11;
  }
  return sum;
}

function deckSlabs({ route }: Stage, from: number): DeckSlab[] {
  const out: DeckSlab[] = [];
  for (let i = from; i < Math.min(from + SECTION, route.count); i += 2) {
    if (route.deck(i)) out.push({ x: route.x(i), y: route.y(i), z: route.z(i), yaw: route.headingAt(i), width: route.half(i) * 2 + 1.5 });
  }
  return out;
}

function barrierSegments(stage: Stage, b: Barrier, from: number, to: number): BarrierSegment[] {
  const { route } = stage;
  const out: BarrierSegment[] = [];
  const point = (i: number): readonly [number, number, number] => {
    const h = route.headingAt(i);
    const out = (b.offset + (b.follows ? route.half(i) : 0)) * b.side;
    const x = route.x(i) + Math.cos(h) * out;
    const z = route.z(i) - Math.sin(h) * out;
    return [x, b.kind === 'bridge' ? route.y(i) : stage.terrainAt(x, z), z];
  };
  for (let i = b.from; i < Math.min(b.to, route.count - BARRIER_STEP); i += BARRIER_STEP) {
    if (i < from || i >= to) continue;
    const a = point(i);
    const c = point(i + BARRIER_STEP);
    const run = Math.hypot(c[0] - a[0], c[2] - a[2]);
    out.push({
      kind: b.kind,
      x: (a[0] + c[0]) / 2,
      y: (a[1] + c[1]) / 2,
      z: (a[2] + c[2]) / 2,
      yaw: Math.atan2(c[0] - a[0], c[2] - a[2]),
      pitch: -Math.atan2(c[1] - a[1], run),
      side: b.side,
      length: Math.hypot(run, c[1] - a[1]),
    });
  }
  return out;
}

function signFor(stage: Stage, note: PaceNote, from: number, to: number): Sign[] {
  const { route } = stage;
  const at = note.index - 28;
  if (at < from || at >= to || at < 20) return [];
  let kind: SignKind;
  if (note.kind === 'hairpin') kind = note.grade > 0 ? 'hairpinLeft' : 'hairpinRight';
  else if (note.kind === 'left' || note.kind === 'right') {
    if (note.grade > 3) return [];
    kind = note.kind;
  } else if (note.kind === 'accident') return [];
  else if (note.kind === 'leap') kind = 'jump';
  else if (note.kind === 'torrent') kind = 'ford';
  else kind = note.kind;
  const h = route.headingAt(at);
  // Signs stand on the right, facing oncoming traffic.
  const offset = -(route.half(at) + 2.1);
  const x = route.x(at) + Math.cos(h) * offset;
  const z = route.z(at) - Math.sin(h) * offset;
  return [{ kind, x, y: stage.terrainAt(x, z), z, yaw: h + Math.PI }];
}
