/** Things the co-driver has an opinion on. */
export const REMARKS = [
  'crash', 'wide', 'spin', 'tow', 'wheel', 'puncture', 'engine', 'boiled', 'radiator', 'lights',
  'ahead', 'behind', 'record', 'jump', 'drift', 'finish', 'finishRecord', 'retired',
] as const;
export type Remark = (typeof REMARKS)[number];

/** What matters most is said first. Damage may interrupt the silence between remarks. */
const URGENT: ReadonlySet<Remark> = new Set(['wheel', 'puncture', 'engine', 'boiled', 'radiator', 'lights', 'record']);
const RANK: Partial<Record<Remark, number>> = { wheel: 5, engine: 4, boiled: 4, puncture: 4, record: 3, radiator: 3, lights: 3, tow: 2, spin: 2, crash: 1.5, ahead: 1, behind: 1 };
/** Seconds after which a remark has gone stale, and least time between two. */
const STALE = 4;
const SILENCE = 13;
const SHORT_SILENCE = 2.5;

/** Decides when the co-driver comments, so that pace notes always come first. */
export class Chatter {
  private waiting: { readonly remark: Remark; age: number } | null = null;
  private quiet = Infinity;
  private cheered = false;
  private last = '';

  hear(remark: Remark): void {
    if (remark === 'record' && this.cheered) return;
    if (this.waiting && (RANK[this.waiting.remark] ?? 0) > (RANK[remark] ?? 0)) return;
    this.waiting = { remark, age: 0 };
  }

  /** `free` when nobody is speaking and no note is due soon. Returns the remark to make now. */
  update(dt: number, free: boolean): Remark | null {
    this.quiet += dt;
    const { waiting } = this;
    if (!waiting) return null;
    waiting.age += dt;
    if (waiting.age > STALE) this.waiting = null;
    else if (free && this.quiet > (URGENT.has(waiting.remark) ? SHORT_SILENCE : SILENCE)) {
      this.waiting = null;
      this.quiet = 0;
      if (waiting.remark === 'record') this.cheered = true;
      return waiting.remark;
    }
    return null;
  }

  /** One of the ways to say it, never the one just used. */
  pick(lines: readonly string[]): string {
    const others = lines.filter((l) => l !== this.last);
    this.last = others[Math.floor(Math.random() * others.length)] ?? '';
    return this.last;
  }
}
