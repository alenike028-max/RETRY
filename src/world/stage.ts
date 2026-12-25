import type { SurfaceId } from '../physics/surfaces';
import type { Ground } from '../physics/vehicle';
import { fbm } from './noise';
import { type Feature, landAt, type River, riverCentre, LANE, Route, START_INDEX, TUNNEL } from './route';
import { Roadside } from './roadside';
import type { StageSpec } from './stages';

/** Flat strip beside the road before the land starts to change. */
const VERGE = 1.3;
const SHOULDER = 22;
const REACH = 32;
/** Width of the level ground of a service park, on each side of the road. */
const PARK = 21;
/** The same in a village, under its houses. */
const YARDS = 11;
/** The same in an arena, under its stands. */
const STANDS = 14;
/** Metres between checkpoints. */
const CHECKPOINT_EVERY = 800;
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
  readonly roadside: Roadside;
  /** Snow lies on everything. */
  snowy: boolean;
  private readonly checkpoints: number[] = [];
  private villages: Feature[] = [];
  private tunnels: Feature[] = [];

  constructor(
    readonly spec: StageSpec,
    /** Fresh snow has fallen. */
    fresh: boolean,
    /** Seed for what changes between runs of the same stage. */
    readonly luck = 1,
  ) {
    this.snowy = fresh || spec.frozen === true;
    this.route = new Route(spec);
    if (spec.endless) this.route.extend(2200);
    this.survey();
    this.finish = spec.endless ? Infinity : START_INDEX + spec.length;
    this.roadside = new Roadside(this, luck);
    this.roadside.plan();
  }

  /** Grows an endless stage. */
  extend(wanted: number): void {
    this.route.extend(wanted);
    this.survey();
    this.roadside.plan();
  }

  private survey(): void {
    const { features } = this.route;
    this.villages = features.filter((f) => f.kind === 'village');
    this.tunnels = features.filter((f) => f.kind === 'tunnel');
  }

  /** Route point of the n-th checkpoint, or Infinity after the last one. */
  checkpoint(n: number): number {
    const { spec, checkpoints } = this;
    const sections = Math.max(2, Math.round(spec.length / CHECKPOINT_EVERY));
    if (!spec.endless && n >= sections - 1) return Infinity;
    const every = spec.endless ? CHECKPOINT_EVERY : spec.length / sections;
    while (checkpoints.length <= n) checkpoints.push(this.clearSpot(Math.round(START_INDEX + (checkpoints.length + 1) * every)));
    return checkpoints[n] ?? Infinity;
  }

  /** How many checkpoints there are. */
  get gates(): number {
    if (this.spec.endless) return Infinity;
    let n = 0;
    while (this.checkpoint(n) < Infinity) n++;
    return n;
  }

  /** Extra level ground beside the road, in metres. Not zero around a service park. */
  flatAt(index: number): number {
    const start = 1 - smooth(START_INDEX + 45, START_INDEX + 75, index);
    const finish = this.finish < Infinity ? smooth(this.finish - 40, this.finish - 10, index) : 0;
    return Math.max(PARK * Math.max(start, finish), YARDS * this.villageAt(index), this.spec.arena ? STANDS : 0);
  }

  /** 0 outside, 1 among the houses. */
  private villageAt(index: number): number {
    for (const f of this.villages) if (index > f.from - 14 && index < f.to + 14) return Math.min(smooth(f.from - 14, f.from, index), 1 - smooth(f.to, f.to + 14, index));
    return 0;
  }

  /** 0 in the open, 1 well inside a tunnel. */
  tunnelAt(index: number): number {
    const f = this.tunnelNear(index, 0);
    return f ? Math.min(1, (index - f.from) / 14, (f.to - index) / 14) : 0;
  }

  /** The tunnel at a route point, or within `reach` metres of it. */
  tunnelNear(index: number, reach: number): Feature | undefined {
    return this.tunnels.find((f) => index >= f.from - reach && index <= f.to + reach);
  }

  /** Whole hill over a tunnel, before it falls away to the sides and the ends. */
  hillAt(index: number, gap: number): number {
    const f = this.tunnelNear(index, 0);
    if (!f) return 0;
    const slope = 3 + Math.max(0, gap - 4.5) * 1.5;
    return Math.min(smooth(0, slope, index - f.from), smooth(0, slope, f.to - index)) * (1 - smooth(10, 25, gap));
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

  /** What a camera has to stay above. Inside a tunnel this is the road, not the hill. */
  floorAt(x: number, z: number): number {
    const near = this.route.nearest(x, z, 16);
    if (near.distance < Infinity && near.distance < this.route.half(near.index) + 9 && this.tunnelNear(near.index, 4)) return near.height;
    return this.heightAt(x, z);
  }

  /** Land height, ignoring bridges. */
  terrainAt(x: number, z: number): number {
    const { route } = this;
    const near = route.nearest(x, z, REACH + this.parkReach(z), true);
    const d = near.distance - route.half(near.index) - this.flatAt(near.index);
    if (d <= VERGE) return near.height;
    // `near` is reused by the calls below.
    const { height, index } = near;
    const hill = this.hillAt(index, d) * smooth(2.4, 4.2, d);
    const wild = this.wildAt(x, z);
    if (d >= SHOULDER && hill === 0) return wild;
    const shoulder = d >= SHOULDER ? wild : height + (this.roadsAround(x, z) - height) * smooth(VERGE, VERGE + 5, d);
    const land = shoulder + (wild - shoulder) * smooth(VERGE, SHOULDER, d);
    return land + Math.max(0, height + TUNNEL.hill - land) * hill;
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
    return this.inLane(START_INDEX);
  }

  /** The player's place on the road: the middle, or the right lane of an arena. */
  private inLane(index: number): Pose {
    const { x, z, heading } = this.poseAt(index);
    const across = this.spec.arena ? (-LANE * this.route.half(index)) / this.spec.halfWidth : 0;
    return { x: x + Math.cos(heading) * across, z: z - Math.sin(heading) * across, heading };
  }

  poseAt(index: number): Pose {
    const { route } = this;
    return { x: route.x(index), z: route.z(index), heading: route.headingAt(index) };
  }

  /** Where to put the car back. Avoids leaving it in the water. */
  recoverPose(index: number): Pose {
    const wet = this.route.features.find((f) => f.river && index > f.from - 4 && index < f.to + 4);
    const dry = wet ? wet.from - 12 : index;
    const accident = this.roadside.accidentNear(dry, 22);
    return this.inLane(Math.max(START_INDEX, accident === undefined ? dry : accident - 24));
  }

  /** Straightest point near `wanted`, away from bridges, water, and jumps. */
  private clearSpot(wanted: number): number {
    const { route } = this;
    if (this.spec.endless) {
      route.extend(wanted + 200);
      this.survey();
    }
    let best = wanted;
    let least = Infinity;
    for (let k = 0; k <= 130; k += 5) {
      for (const i of [wanted + k, wanted - k]) {
        if (route.features.some((f) => i > f.from - 35 && i < f.to + 35)) continue;
        let bend = k * 1e-5;
        for (let s = -20; s <= 15; s += 5) bend += Math.abs(route.curvature(i + s));
        if (bend < least) [best, least] = [i, bend];
      }
    }
    return best;
  }

  /** How much further to look for the road, near a service park. */
  private parkReach(z: number): number {
    const { route } = this;
    for (const f of this.villages) if (z > route.z(f.from) - REACH - 40 && z < route.z(f.to) + REACH + 40) return PARK;
    if (this.spec.arena) return PARK;
    const nearStart = z < route.z(START_INDEX + 75) + REACH + PARK;
    return nearStart || (this.finish < Infinity && z > route.z(this.finish - 40) - REACH - PARK) ? PARK : 0;
  }

  private onDeck(index: number, distance: number): boolean {
    return this.route.deck(index) && distance < this.route.half(index) + 0.8;
  }

  private wildAt(x: number, z: number): number {
    const { hills, biome, arena } = this.spec;
    const away = Math.abs(x - this.laneAt(z));
    const relief = arena ? 0.22 : biome === 'desert' ? 0.45 : biome === 'alpine' ? 1.5 : 1;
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
