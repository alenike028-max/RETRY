import { BufferAttribute, BufferGeometry, type DataTexture, Group, Mesh } from 'three/webgpu';
import { type RoadPoint, SECTORS, type TestTrack, WORLD_HALF } from '../world/track';
import { createGroundMaterial } from './groundMaterial';

const NEAR_CELL = 2.5;
const FAR_CELL = 20;
const FAR_HALF = 1800;
/** Terrain is sunk under the road ribbon, which carries the exact driving height. */
const SUNK_WITHIN = 7;
const SINK = 0.35;
const RIBBON = [-12, -9.5, -7.5, -5.7, -4.2, -2.1, 0, 2.1, 4.2, 5.7, 7.5, 9.5, 12] as const;
const OFF_ROAD = 99;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 0..1 snow lying beside the snow sector. */
function snowCover(track: TestTrack, x: number, z: number): number {
  if (Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF) return 0;
  const { index, distance } = track.road(x, z);
  const sector = (index / track.points.length) * SECTORS.length;
  return smooth(2.9, 3.05, sector) * (1 - smooth(3.92, 4, sector)) * (1 - smooth(25, 85, distance));
}

class GeometryWriter {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly road: number[] = [];
  private readonly splat: number[] = [];
  private readonly cover: number[] = [];
  private readonly index: number[] = [];

  get count(): number {
    return this.cover.length;
  }

  vertex(p: readonly number[], n: readonly number[], road: readonly number[], splat: readonly number[], cover: number): void {
    this.position.push(...p);
    this.normal.push(...n);
    this.road.push(...road);
    this.splat.push(...splat);
    this.cover.push(cover);
  }

  /** Two triangles for corners given as (0,0), (1,0), (0,1), (1,1), facing up. */
  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, c, b, b, c, d);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const add = (name: string, data: number[], size: number): void => {
      g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    };
    add('position', this.position, 3);
    add('normal', this.normal, 3);
    add('road', this.road, 2);
    add('splat', this.splat, 4);
    add('cover', this.cover, 1);
    g.setIndex(new BufferAttribute(new Uint32Array(this.index), 1));
    g.computeBoundingSphere();
    return g;
  }
}

export function terrain(track: TestTrack, half: number, cell: number, hole: number): BufferGeometry {
  const w = new GeometryWriter();
  const n = Math.round((half * 2) / cell);
  const row = n + 1;
  // One extra ring of samples gives matching normals at the border.
  const stride = n + 3;
  const heights = new Float32Array(stride * stride);
  for (let j = 0; j < stride; j++) {
    for (let i = 0; i < stride; i++) {
      heights[j * stride + i] = track.heightAt((i - 1) * cell - half, (j - 1) * cell - half);
    }
  }
  const h = (i: number, j: number): number => heights[(j + 1) * stride + i + 1] ?? 0;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = i * cell - half;
      const z = j * cell - half;
      const nx = h(i - 1, j) - h(i + 1, j);
      const nz = h(i, j - 1) - h(i, j + 1);
      const l = Math.hypot(nx, 2 * cell, nz);
      const border = hole === 0 && (i === 0 || j === 0 || i === n || j === n);
      const sunk = hole === 0 && !border && track.road(x, z).distance < SUNK_WITHIN;
      w.vertex([x, h(i, j) - (sunk ? SINK : 0), z], [nx / l, (2 * cell) / l, nz / l], [OFF_ROAD, 0], [0, 0, 0, 0], snowCover(track, x, z));
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * cell - half;
      const cz = (j + 0.5) * cell - half;
      if (Math.max(Math.abs(cx), Math.abs(cz)) < hole) continue;
      const a = j * row + i;
      w.quad(a, a + 1, a + row, a + row + 1);
    }
  }
  return w.build();
}

/** Vertical curtain that hides cracks between the fine and coarse terrain. */
function skirt(track: TestTrack): BufferGeometry {
  const w = new GeometryWriter();
  const n = Math.round((WORLD_HALF * 2) / NEAR_CELL);
  for (const [ox, oz, dx, dz] of [
    [-1, -1, 1, 0],
    [1, -1, 0, 1],
    [1, 1, -1, 0],
    [-1, 1, 0, -1],
  ] as const) {
    const start = w.count;
    for (let i = 0; i <= n; i++) {
      const x = ox * WORLD_HALF + dx * i * NEAR_CELL;
      const z = oz * WORLD_HALF + dz * i * NEAR_CELL;
      const y = track.heightAt(x, z);
      for (const drop of [0, 8]) w.vertex([x, y - drop, z], [0, 1, 0], [OFF_ROAD, 0], [0, 0, 0, 0], 0);
    }
    for (let i = 0; i < n; i++) {
      const a = start + i * 2;
      w.quad(a, a + 1, a + 2, a + 3);
      w.quad(a, a + 2, a + 1, a + 3);
    }
  }
  return w.build();
}

export function ribbon(track: TestTrack): BufferGeometry {
  const w = new GeometryWriter();
  const count = track.points.length;
  const last = RIBBON.length - 1;
  for (let i = 0; i <= count; i++) {
    const p: RoadPoint = track.point(i);
    const splat = SECTORS.map((s) => (track.sectorAt(i % count) === s ? 1 : 0));
    RIBBON.forEach((offset, k) => {
      // The vector (tz, -tx) points left of travel, matching the vehicle's +X.
      const x = p.x + p.tz * offset;
      const z = p.z - p.tx * offset;
      const e = 0.5;
      const nx = track.heightAt(x - e, z) - track.heightAt(x + e, z);
      const nz = track.heightAt(x, z - e) - track.heightAt(x, z + e);
      const l = Math.hypot(nx, 2 * e, nz);
      const buried = k === 0 || k === last ? 0.5 : 0;
      w.vertex([x, track.heightAt(x, z) - buried, z], [nx / l, (2 * e) / l, nz / l], [offset, i], splat, snowCover(track, x, z));
    });
  }
  const row = RIBBON.length;
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < last; k++) {
      const a = i * row + k;
      w.quad(a, a + 1, a + row, a + row + 1);
    }
  }
  return w.build();
}

export function createGround(track: TestTrack, noise: DataTexture): Group {
  const material = createGroundMaterial(noise);
  const group = new Group();
  for (const geometry of [
    terrain(track, WORLD_HALF, NEAR_CELL, 0),
    terrain(track, FAR_HALF, FAR_CELL, WORLD_HALF),
    skirt(track),
    ribbon(track),
  ]) {
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
