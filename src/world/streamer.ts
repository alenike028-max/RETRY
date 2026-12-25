import { buildSection, buildTile, FAR_SIZE, NEAR_SIZE, type Section, SECTION, type Tile } from './tile';
import type { Stage } from './stage';

export type Chunk = { readonly type: 'section'; readonly key: string; readonly data: Section } | { readonly type: 'tile'; readonly key: string; readonly data: Tile };

export interface ChunkListener {
  add(chunk: Chunk): void;
  remove(chunk: Chunk): void;
}

/** Metres of road kept loaded behind and ahead of the car. */
const BEHIND = 320;
const AHEAD = 1300;
const FAR_RADIUS = 1150;
/** Fine terrain covers at least this much on each side of the road. */
const NEAR_REACH = 78;
/** An endless route is always generated this far past the car. */
const HORIZON = 3600;

interface Job {
  readonly key: string;
  readonly rank: number;
  readonly make: () => Generator<void, Chunk>;
}

/** Keeps the world around the car loaded, a few milliseconds of work at a time. */
export class Streamer {
  private readonly loaded = new Map<string, Chunk>();
  private queue: Job[] = [];
  private current: { key: string; work: Generator<void, Chunk> } | null = null;
  private plannedAt = -Infinity;
  private wanted = new Set<string>();

  constructor(
    private readonly stage: Stage,
    private readonly listener: ChunkListener,
  ) {}

  /** Builds everything within `ahead` metres right away, before the race starts. */
  loadAround(index: number, ahead: number): void {
    this.plan(index);
    while (this.queue[0] && this.queue[0].rank <= ahead) this.work(Infinity);
  }

  update(index: number, budgetMs: number): void {
    if (Math.abs(index - this.plannedAt) >= SECTION) this.plan(index);
    this.work(budgetMs);
  }

  dispose(): void {
    for (const chunk of this.loaded.values()) this.listener.remove(chunk);
    this.loaded.clear();
    this.queue = [];
    this.current = null;
  }

  private work(budgetMs: number): void {
    const start = performance.now();
    do {
      if (!this.current) {
        const job = this.queue.shift();
        if (!job) return;
        this.current = { key: job.key, work: job.make() };
      }
      const step = this.current.work.next();
      if (step.done) {
        this.current = null;
        if (this.wanted.has(step.value.key)) {
          this.loaded.set(step.value.key, step.value);
          this.listener.add(step.value);
        }
        if (budgetMs === Infinity) return;
      }
    } while (performance.now() - start < budgetMs);
  }

  private plan(index: number): void {
    const { stage } = this;
    const { route } = stage;
    this.plannedAt = index;
    if (stage.spec.endless) stage.extend(index + HORIZON);
    const jobs = new Map<string, Job>();
    const add = (key: string, rank: number, make: Job['make']): void => {
      const old = jobs.get(key);
      if (!old || old.rank > rank) jobs.set(key, { key, rank, make });
    };
    const from = Math.max(0, index - BEHIND);
    const to = Math.min(route.count - 2, index + AHEAD);
    for (let n = Math.floor(from / SECTION); n * SECTION <= to; n++) {
      add(`road:${n}`, Math.max(0, Math.abs(n * SECTION - index) - SECTION), function* () {
        const data = buildSection(stage, n);
        yield;
        return { type: 'section', key: data.key, data };
      });
    }
    const tile = (type: 'near' | 'far', ix: number, iz: number, rank: number): void => {
      add(`${type}:${ix}:${iz}`, rank, function* () {
        const data = yield* buildTile(stage, ix, iz, type);
        return { type: 'tile', key: data.key, data };
      });
    };
    for (let i = from; i <= to; i += 16) {
      const rank = Math.max(0, Math.abs(i - index) - 40);
      const cell = (v: number): number => Math.floor(v / NEAR_SIZE);
      for (let ix = cell(route.x(i) - NEAR_REACH); ix <= cell(route.x(i) + NEAR_REACH); ix++) {
        for (let iz = cell(route.z(i) - NEAR_REACH); iz <= cell(route.z(i) + NEAR_REACH); iz++) tile('near', ix, iz, rank);
      }
    }
    const [x, z] = [route.x(index), route.z(index)];
    const span = Math.ceil(FAR_RADIUS / FAR_SIZE);
    const [cx, cz] = [Math.floor(x / FAR_SIZE), Math.floor(z / FAR_SIZE)];
    for (let ix = cx - span; ix <= cx + span; ix++) {
      for (let iz = cz - span; iz <= cz + span; iz++) {
        const d = Math.hypot((ix + 0.5) * FAR_SIZE - x, (iz + 0.5) * FAR_SIZE - z);
        if (d < FAR_RADIUS + FAR_SIZE / 2) tile('far', ix, iz, d * 0.4);
      }
    }
    this.wanted = new Set(jobs.keys());
    for (const [key, chunk] of this.loaded) {
      if (this.wanted.has(key)) continue;
      this.loaded.delete(key);
      this.listener.remove(chunk);
    }
    this.queue = [...jobs.values()]
      .filter((j) => !this.loaded.has(j.key) && j.key !== this.current?.key)
      .sort((a, b) => a.rank - b.rank);
  }
}
