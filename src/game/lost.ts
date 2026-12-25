import type { PaceNote } from '../world/route';

/** A piece of the stage, with the time lost in it. Positions are route points, one metre apart. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
  /** Seconds lost to the ghost; negative when gained. */
  readonly change: number;
  /** Tightest bend on the way. */
  readonly note: PaceNote | null;
}

const STEP = 10;
/** Metres. Short stages have fewer stretches, long ones have longer ones. */
const SHORTEST = 200;
const MOST = 12;

/** Remembers how far behind the ghost the player was along the road. */
export class GapTrace {
  private readonly points: { readonly index: number; readonly gap: number }[] = [];

  constructor(private readonly start: number) {}

  add(index: number, gap: number | null): void {
    if (gap === null || index < (this.points.at(-1)?.index ?? this.start) + STEP) return;
    this.points.push({ index, gap });
  }

  stretches(finish: number, notes: readonly PaceNote[]): Stretch[] {
    if (this.points.length < 2) return [];
    const count = Math.max(1, Math.min(MOST, Math.floor((finish - this.start) / SHORTEST)));
    const edge = (i: number): number => Math.round(this.start + ((finish - this.start) * i) / count);
    return Array.from({ length: count }, (_, i) => {
      const [from, to] = [edge(i), edge(i + 1)];
      const bends = notes.filter((n) => n.index >= from && n.index < to && (n.kind === 'left' || n.kind === 'right' || n.kind === 'hairpin'));
      const tight = (n: PaceNote): number => (n.kind === 'hairpin' ? 0 : n.grade);
      const note = bends.reduce<PaceNote | null>((a, b) => (a && tight(a) <= tight(b) ? a : b), null);
      return { from, to, change: this.gapAt(to) - this.gapAt(from), note };
    });
  }

  private gapAt(index: number): number {
    let before = { index: this.start, gap: 0 };
    for (const p of this.points) {
      if (p.index >= index) return before.gap + ((p.gap - before.gap) * (index - before.index)) / Math.max(1, p.index - before.index);
      before = p;
    }
    return before.gap;
  }
}
