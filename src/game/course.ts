import type { Stage } from '../world/stage';

export type CourseEvent =
  | { readonly kind: 'split'; readonly number: number }
  | { readonly kind: 'finish' }
  /** A short cut that costs time. */
  | { readonly kind: 'cut' }
  /** The car skipped part of the road: put it back at `index`. */
  | { readonly kind: 'back'; readonly index: number };

/** Metres beyond the road edge that still count as following it. */
const MARGIN = 3.5;
/** Metres of road that can be gained off the road before it costs time, and before it is undone. */
const CUT = 14;
const SKIP = 40;

/** Checks that the car follows the road, and notes when it reaches each checkpoint. */
export class Course {
  /** Number of checkpoints reached. */
  passed = 0;
  finished = false;
  private index: number;
  private x = NaN;
  private z = NaN;
  private left: { readonly index: number; driven: number } | null = null;

  constructor(private readonly stage: Stage) {
    this.index = stage.start;
  }

  /** The checkpoint or finish line to reach next. */
  get next(): number {
    return Math.min(this.stage.checkpoint(this.passed), this.stage.finish);
  }

  /** Call after moving the car, so the move does not count as driving. */
  reset(index: number): void {
    this.index = index;
    this.left = null;
    this.x = this.z = NaN;
  }

  update(x: number, z: number): CourseEvent[] {
    const { stage } = this;
    const step = Number.isNaN(this.x) ? 0 : Math.hypot(x - this.x, z - this.z);
    this.x = x;
    this.z = z;
    if (this.finished) return [];
    const near = stage.road(x, z);
    const { index } = near;
    if (near.distance > stage.route.half(index) + MARGIN) {
      this.left ??= { index: this.index, driven: 0 };
      this.left.driven += step;
      return [];
    }
    if (this.left) {
      const { index: from, driven } = this.left;
      const gained = index - from - driven - step;
      this.left = null;
      if (gained > SKIP || index >= this.next) return [{ kind: 'back', index: Math.min(from, this.next - 20) }];
      this.index = index;
      return gained > CUT ? [{ kind: 'cut' }] : [];
    }
    this.index = index;
    if (index < this.next) return [];
    if (this.next === stage.finish) {
      this.finished = true;
      return [{ kind: 'finish' }];
    }
    return [{ kind: 'split', number: this.passed++ }];
  }
}
