import type { SurfaceId } from '../physics/surfaces';
import type { Ground } from '../physics/vehicle';
import { fbm } from './noise';
import { landAt, type River, riverCentre, Route, START_INDEX } from './route';
import type { StageSpec } from './stages';

/** Flat strip beside the road before the land starts to change. */
const VERGE = 1.3;
const SHOULDER = 22;
const REACH = 32;
/** Rivers fade out of the game this far from the road. */
export const RIVER_HALF_LENGTH = 260;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface Pose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** A route with the land around it. */
export class Stage implements Ground {
  readonly route: Route;
  readonly start = START_INDEX;
  readonly finish: number;

  constructor(
    readonly spec: StageSpec,
    /** Fresh snow lies on everything. */
    public snowy: boolean,
  ) {
    this.route = new Route(spec);
    if (spec.endless) this.route.extend(2200);
    this.finish = spec.endless ? Infinity : START_INDEX + spec.length;
  }

  /**
   * Driving height. Pass `y`, the height of the thing asking, to tell
   * the top of a bridge from the river bed beneath it.
   */
  heightAt(x: number, z: number, y?: number): number {
    const near = this.route.nearest(x, z, 12);
    if (near.distance < Infinity && this.onDeck(near.index, near.distance)) {
      if (y === undefined || y > near.height - 1.5) return near.height;
    }
    return this.terrainAt(x, z);
  }

  /** Land height, ignoring bridges. */
  terrainAt(x: number, z: number): number {
    const { route } = this;
    const near = route.nearest(x, z, REACH, true);
    const d = near.distance - route.half(near.index);
    if (d <= VERGE) return near.height;
    const wild = this.wildAt(x, z);
    if (d >= SHOULDER) return wild;
    const { height } = near;
    const shoulder = height + (this.roadsAround(x, z) - height) * smooth(VERGE, VERGE + 5, d);
    return shoulder + (wild - shoulder) * smooth(VERGE, SHOULDER, d);
  }

  /** Distance to the road centre and position along it. Reused object: read it before the next call. */
  road(x: number, z: number) {
    return this.route.nearest(x, z);
  }

  surfaceAt(x: number, z: number): SurfaceId {
    const near = this.route.nearest(x, z, 12);
    const { index } = near;
    const onRoad = near.distance <= this.route.half(index) + 0.1;
    if (!(onRoad && this.route.deck(index)) && this.waterDepthAt(x, z) > 0.04) return 'water';
    if (this.snowy) return 'snow';
    if (onRoad) return this.route.surfaceOf(index);
    return this.spec.biome === 'desert' ? 'sand' : 'grass';
  }

  waterDepthAt(x: number, z: number): number {
    const river = this.riverAt(x, z);
    return river ? Math.max(0, river.level - this.heightAt(x, z)) : 0;
  }

  /** River whose bed or banks include this position. */
  riverAt(x: number, z: number): River | undefined {
    for (const { river } of this.route.features) {
      if (!river || Math.abs(river.z - z) > 45 || Math.abs(river.x - x) > RIVER_HALF_LENGTH) continue;
      if (Math.abs(z - riverCentre(river, x)) < river.halfWidth + river.bank) return river;
    }
    return undefined;
  }

  progressAt(x: number, z: number): number {
    return this.route.closestIndex(x, z);
  }

  startPose(): Pose {
    return this.poseAt(START_INDEX);
  }

  poseAt(index: number): Pose {
    const { route } = this;
    return { x: route.x(index), z: route.z(index), heading: route.headingAt(index) };
  }

  /** Where to put the car back. Avoids leaving it in the water. */
  recoverPose(index: number): Pose {
    const wet = this.route.features.find((f) => f.river && index > f.from - 4 && index < f.to + 4);
    return this.poseAt(Math.max(START_INDEX, wet ? wet.from - 12 : index));
  }

  private onDeck(index: number, distance: number): boolean {
    return this.route.deck(index) && distance < this.route.half(index) + 0.8;
  }

  private wildAt(x: number, z: number): number {
    const { hills, biome } = this.spec;
    const away = Math.abs(x - this.laneAt(z));
    const relief = biome === 'desert' ? 0.45 : biome === 'alpine' ? 1.5 : 1;
    const rough =
      biome === 'desert'
        ? 3.2 * Math.abs(Math.sin(x * 0.045 + z * 0.018 + 2.5 * fbm(x * 0.01, z * 0.01, 2)))
        : 1.5 * fbm(x * 0.055, z * 0.055, 3);
    const mountains = smooth(50, 480, away) * relief * (70 + 130 * fbm(x * 0.0045 + 7, z * 0.0045, 4));
    let height = landAt(x, z, hills) + rough + mountains;
    const river = this.riverAt(x, z);
    if (river) {
      const off = Math.abs(z - riverCentre(river, x));
      const bed = river.level - 1.4;
      const fade = 1 - smooth(RIVER_HALF_LENGTH - 80, RIVER_HALF_LENGTH, Math.abs(x - river.x));
      height += (bed - height) * (1 - smooth(river.halfWidth, river.halfWidth + river.bank, off)) * fade;
    }
    return height;
  }

  /** Smoothed X of the road at a given Z, for placing the valley and its mountains. */
  private laneAt(z: number): number {
    const { route } = this;
    let sum = 0;
    for (let k = -4; k <= 4; k++) sum += route.x(route.indexAtZ(z + k * 24));
    return sum / 9;
  }

  /** Average height of nearby road, weighted to the closest. Blends the levels of a hairpin. */
  private roadsAround(x: number, z: number): number {
    const { route } = this;
    const to = route.indexAtZ(z + REACH);
    let sum = 0;
    let weights = 0;
    for (let i = route.indexAtZ(z - REACH); i < to; i += 3) {
      if (route.deck(i)) continue;
      const d2 = (route.x(i) - x) ** 2 + (route.z(i) - z) ** 2;
      if (d2 > REACH * REACH) continue;
      const w = (1 - d2 / (REACH * REACH)) ** 2 / (d2 + 1) ** 2;
      sum += w * route.y(i);
      weights += w;
    }
    return weights > 0 ? sum / weights : route.nearest(x, z, REACH, true).height;
  }
}
