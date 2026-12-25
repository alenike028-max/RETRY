import { type Quaternion, Vector3 } from 'three';
import { seededRandom } from '../world/noise';
import type { Stage } from '../world/stage';

export type ShotKind = 'trackside' | 'helicopter' | 'drone' | 'onboard';

export interface Shot {
  readonly kind: ShotKind;
  readonly from: number;
  readonly to: number;
}

export interface CameraPose {
  readonly position: Vector3;
  readonly at: Vector3;
  fov: number;
}

/** Metres of road that one trackside camera covers. */
const SPACING = 90;
/** Trackside most of the time, with something else in between. */
const ORDER: readonly ShotKind[] = ['trackside', 'trackside', 'helicopter', 'trackside', 'drone', 'trackside', 'onboard'];
const DEGREES = 180 / Math.PI;

interface Post {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Chooses cameras for the replay, like a television broadcast. */
export class Director {
  private readonly shots: Shot[] = [];
  private readonly posts = new Map<number, Post>();
  private readonly pose: CameraPose = { position: new Vector3(), at: new Vector3(), fov: 40 };

  constructor(private readonly stage: Stage) {
    const random = seededRandom(stage.spec.seed * 613 + 5);
    const end = Math.min(stage.finish, stage.route.count) + 200;
    for (let from = stage.start - 60, n = 0; from < end; n++) {
      const to = from + 85 + random() * 60;
      this.shots.push({ kind: ORDER[n % ORDER.length] ?? 'trackside', from, to });
      from = to;
    }
  }

  shotAt(index: number): Shot {
    // Only a camera on the car can see into a tunnel.
    const tunnel = this.stage.tunnelNear(index, 1);
    if (tunnel) return { kind: 'onboard', from: tunnel.from, to: tunnel.to };
    const shot = this.shots.find((s) => index < s.to) ?? this.shots.at(-1);
    if (!shot) throw new Error('No shots');
    return shot;
  }

  /** Where a camera of this kind is. The result is reused by the next call. */
  view(kind: Exclude<ShotKind, 'onboard'>, index: number, car: { readonly position: Vector3; readonly rotation: Quaternion }, clock: number): CameraPose {
    const { pose, stage } = this;
    const { position: p, at } = pose;
    at.copy(car.position);
    if (kind === 'trackside') {
      const post = this.post(Math.max(0, Math.floor((index - stage.start) / SPACING)));
      p.set(post.x, post.y, post.z);
      // Zoom in on a distant car, and open up as it passes.
      pose.fov = Math.min(58, Math.max(9, 2 * Math.atan(4.5 / p.distanceTo(at)) * DEGREES));
      return pose;
    }
    const near = stage.poseAt(Math.min(Math.max(0, index), stage.route.count - 1));
    if (kind === 'helicopter') {
      const a = near.heading + 2.5 + Math.sin(clock * 0.13) * 0.7;
      p.set(at.x + Math.sin(a) * 34, at.y + 21, at.z + Math.cos(a) * 34);
      pose.fov = 27;
    } else {
      // Follows the road rather than the car, so slides show from the side.
      const a = near.heading + Math.PI + Math.sin(clock * 0.35) * 0.55;
      p.set(at.x + Math.sin(a) * 9.5, at.y + 3.6 + Math.sin(clock * 0.5) * 0.8, at.z + Math.cos(a) * 9.5);
      pose.fov = 52;
    }
    p.y = Math.max(p.y, stage.heightAt(p.x, p.z) + (kind === 'drone' ? 1.6 : 9));
    return pose;
  }

  /** Beside the road, on the outside of the bend and looking down the longest view. */
  private post(number: number): Post {
    const known = this.posts.get(number);
    if (known) return known;
    const { stage } = this;
    const { route } = stage;
    const random = seededRandom(stage.spec.seed * 97 + number * 389);
    random();
    let middle = Math.min(route.count - 1, stage.start + Math.round((number + 0.5 + (random() - 0.5) * 0.4) * SPACING));
    const tunnel = stage.tunnelNear(middle, 15);
    if (tunnel) middle = middle < (tunnel.from + tunnel.to) / 2 ? tunnel.from - 15 : tunnel.to + 15;
    // Positive curvature bends one way: stand on the other side.
    const bend = route.curvature(middle);
    const side = Math.abs(bend) > 0.004 ? -Math.sign(bend) : random() < 0.5 ? 1 : -1;
    let best: Post | null = null;
    let clearest = -Infinity;
    for (const s of [side, -side]) {
      for (const out of [2.4, 3.6, 5]) {
        const h = route.headingAt(middle);
        const across = (route.half(middle) + out) * s;
        const x = route.x(middle) + Math.cos(h) * across;
        const z = route.z(middle) - Math.sin(h) * across;
        const near = stage.road(x, z);
        const clear = Math.min(near.distance - route.half(near.index), 4) + (s === side ? 1 : 0) - (stage.waterDepthAt(x, z) > 0 ? 3 : 0);
        if (clear <= clearest) continue;
        clearest = clear;
        best = { x, y: Math.max(stage.heightAt(x, z), route.y(middle) - 1) + 1.3 + random() * 1.6, z };
      }
    }
    const post = best ?? { x: route.x(middle), y: route.y(middle) + 6, z: route.z(middle) };
    this.posts.set(number, post);
    return post;
  }
}
