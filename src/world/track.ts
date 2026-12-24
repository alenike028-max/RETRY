import { CatmullRomCurve3, Vector3 } from 'three';
import type { Ground } from '../physics/vehicle';
import type { SurfaceId } from '../physics/surfaces';
import { fbm } from './noise';

/** Closed test circuit: one sector for each driving surface. */
export const SECTORS: readonly SurfaceId[] = ['asphalt', 'gravel', 'mud', 'snow'];
export const ROAD_HALF_WIDTH = 4.2;
/** The playable area spans -WORLD_HALF..WORLD_HALF on both axes. */
export const WORLD_HALF = 340;

const SHOULDER = 24;
const CELL = 8;
const CELLS = Math.ceil((WORLD_HALF * 2) / CELL);

const CONTROL_POINTS: readonly (readonly [number, number, number])[] = [
  [-200, 8, -210],
  [-90, 8, -235],
  [40, 9, -225],
  [150, 11, -205],
  [225, 14, -140],
  [215, 18, -60],
  [130, 21, -45],
  [105, 23, 15],
  [175, 26, 65],
  [235, 28, 130],
  [195, 27, 215],
  [95, 24, 225],
  [45, 21, 160],
  [-30, 19, 135],
  [-85, 18, 195],
  [-175, 16, 220],
  [-240, 14, 150],
  [-205, 12, 70],
  [-125, 11, 30],
  [-130, 10, -45],
  [-225, 9, -85],
  [-250, 8, -155],
];

const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface RoadPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unit tangent on the ground plane. */
  readonly tx: number;
  readonly tz: number;
}

export interface RoadQuery {
  /** Distance from the centre line, in metres. */
  distance: number;
  /** Road height at the closest point. */
  height: number;
  /** Fractional sample index along the circuit. */
  index: number;
}

export class TestTrack implements Ground {
  readonly points: RoadPoint[] = [];
  readonly length: number;
  private readonly nearest = new Int32Array(CELLS * CELLS);
  private readonly query: RoadQuery = { distance: 0, height: 0, index: 0 };

  constructor() {
    const curve = new CatmullRomCurve3(
      CONTROL_POINTS.map(([x, y, z]) => new Vector3(x, y, z)),
      true,
      'centripetal',
    );
    curve.arcLengthDivisions = 2000;
    this.length = curve.getLength();
    const count = Math.round(this.length);
    for (let i = 0; i < count; i++) {
      const p = curve.getPointAt(i / count);
      const t = curve.getTangentAt(i / count);
      const flat = Math.hypot(t.x, t.z);
      this.points.push({ x: p.x, y: p.y, z: p.z, tx: t.x / flat, tz: t.z / flat });
    }
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        this.nearest[j * CELLS + i] = this.bruteForce((i + 0.5) * CELL - WORLD_HALF, (j + 0.5) * CELL - WORLD_HALF);
      }
    }
  }

  point(index: number): RoadPoint {
    const n = this.points.length;
    const p = this.points[((Math.floor(index) % n) + n) % n];
    if (!p) throw new Error('Track has no points');
    return p;
  }

  /** Closest road position. The returned object is reused between calls. */
  road(x: number, z: number): RoadQuery {
    const ci = Math.min(CELLS - 1, Math.max(0, Math.floor((x + WORLD_HALF) / CELL)));
    const cj = Math.min(CELLS - 1, Math.max(0, Math.floor((z + WORLD_HALF) / CELL)));
    const seed = this.nearest[cj * CELLS + ci] ?? 0;
    let best = seed;
    let bestD = Infinity;
    for (let k = seed - 18; k <= seed + 18; k++) {
      const p = this.point(k);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    const p = this.point(best);
    const along = Math.min(1, Math.max(-1, (x - p.x) * p.tx + (z - p.z) * p.tz));
    const next = this.point(best + (along < 0 ? -1 : 1));
    const n = this.points.length;
    this.query.distance = Math.hypot(x - p.x - along * p.tx, z - p.z - along * p.tz);
    this.query.height = p.y + (next.y - p.y) * Math.abs(along);
    this.query.index = (((best + along) % n) + n) % n;
    return this.query;
  }

  heightAt(x: number, z: number): number {
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const hills = 12 + 16 * fbm(x * 0.008, z * 0.008, 4) + 1.2 * fbm(x * 0.06, z * 0.06, 2);
    const mountains = smoothstep(270, 900, Math.hypot(x, z)) * (150 + 190 * fbm(x * 0.0035 + 7, z * 0.0035, 5));
    const wild = hills + mountains;
    if (edge > WORLD_HALF) return wild;
    const { distance, height } = this.road(x, z);
    return height + (wild - height) * smoothstep(ROAD_HALF_WIDTH + 1.5, ROAD_HALF_WIDTH + SHOULDER, distance);
  }

  sectorAt(index: number): SurfaceId {
    const sector = Math.floor((index / this.points.length) * SECTORS.length);
    return SECTORS[Math.min(sector, SECTORS.length - 1)] ?? 'asphalt';
  }

  surfaceAt(x: number, z: number): SurfaceId {
    if (Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF) return 'grass';
    const { distance, index } = this.road(x, z);
    return distance <= ROAD_HALF_WIDTH ? this.sectorAt(index) : 'grass';
  }

  /** Spawn pose a few metres into a sector. */
  spawn(sector: number): { x: number; z: number; heading: number } {
    const p = this.point((sector / SECTORS.length) * this.points.length + 12);
    return { x: p.x, z: p.z, heading: Math.atan2(p.tx, p.tz) };
  }

  /** Pose on the road closest to a position, for recovering the car. */
  recover(x: number, z: number): { x: number; z: number; heading: number } {
    const p = this.point(this.road(x, z).index);
    return { x: p.x, z: p.z, heading: Math.atan2(p.tx, p.tz) };
  }

  private bruteForce(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    this.points.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }
}
