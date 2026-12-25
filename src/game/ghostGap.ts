import { GHOST_RATE } from './ghost';

const SIZE = 7;

/** How far ahead of a ghost the player is, in seconds, at any point of the road. */
export class GhostGap {
  /** Furthest road index reached at each frame of the ghost. */
  private readonly reached: number[] = [];

  constructor(frames: readonly number[], locate: (x: number, z: number) => { readonly index: number; readonly distance: number }, start: number) {
    let index = start;
    for (let f = 0; f + SIZE <= frames.length; f += SIZE) {
      const near = locate(frames[f] ?? 0, frames[f + 2] ?? 0);
      // Ignore the other leg of a hairpin when the ghost cut across.
      if (near.distance < 30 && near.index > index && near.index - index < 120) ({ index } = near);
      this.reached.push(index);
    }
  }

  /** Negative when the player is ahead. Null where the ghost never went. */
  at(index: number, time: number): number | null {
    const { reached } = this;
    let lo = 0;
    let hi = reached.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((reached[mid] ?? 0) < index) lo = mid + 1;
      else hi = mid;
    }
    const after = reached[lo];
    if (after === undefined) return null;
    const before = reached[lo - 1] ?? after;
    const part = after > before ? (index - before) / (after - before) : 1;
    return time - Math.max(0, lo - 1 + part) / GHOST_RATE;
  }
}
