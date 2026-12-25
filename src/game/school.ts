import type { PaceNote } from '../world/route';
import type { DrivingMode } from '../physics/assists';
import type { StageSpec } from '../world/stages';

export type LessonId = 'handbrake' | 'drift' | 'notes' | 'braking' | 'jumps' | 'snow' | 'exam';

export interface Task {
  /**
   * Reach a speed, turn on the handbrake, slide for points, drive bends as the notes say,
   * stop from speed within a distance, land jumps cleanly, or cover a distance in time.
   */
  readonly goal: 'speed' | 'spin' | 'drift' | 'bends' | 'stop' | 'jump' | 'course';
  /** km/h, degrees, points, metres to stop in, tenths of a second in the air, or metres to cover. Unused for bends. */
  readonly amount: number;
  readonly times: number;
  /** A mistake starts the count again. */
  readonly inARow?: boolean;
  /** km/h to brake from. */
  readonly from?: number;
  /** Seconds allowed. */
  readonly within?: number;
}

export interface Lesson {
  readonly id: LessonId;
  readonly spec: StageSpec;
  readonly tasks: readonly Task[];
  /** Earned the first time. */
  readonly credits: number;
  /** Open only after all the others. */
  readonly last?: boolean;
  /** Set when the lesson only makes sense in one driving mode. */
  readonly mode?: DrivingMode;
}

const ROAD: StageSpec = {
  id: 'scuola', name: 'Scuola di rally', location: 'Appennino, Italia', length: 5000, seed: 5, biome: 'forest',
  surfaces: [[0, 'gravel']], features: [], twist: 0.4, hills: 0.3, halfWidth: 4.4, weather: 'sun', calm: true,
};

export const LESSONS: readonly Lesson[] = [
  {
    id: 'handbrake', credits: 300, spec: { ...ROAD, halfWidth: 6.5, twist: 0.1, hills: 0.15 },
    tasks: [{ goal: 'speed', amount: 50, times: 1 }, { goal: 'spin', amount: 90, times: 1 }, { goal: 'spin', amount: 150, times: 2 }],
  },
  {
    // Arcade keeps the car from sliding.
    id: 'drift', credits: 400, mode: 'simcade', spec: { ...ROAD, seed: 8, halfWidth: 5.6, twist: 0.45 },
    tasks: [{ goal: 'drift', amount: 30, times: 3 }, { goal: 'drift', amount: 100, times: 1 }],
  },
  {
    id: 'notes', credits: 500, spec: { ...ROAD, seed: 13, twist: 0.6 },
    tasks: [{ goal: 'bends', amount: 0, times: 3 }, { goal: 'bends', amount: 0, times: 6, inARow: true }],
  },
  {
    id: 'braking', credits: 400, spec: { ...ROAD, seed: 21, halfWidth: 5, twist: 0.1, hills: 0.1 },
    tasks: [{ goal: 'stop', from: 70, amount: 45, times: 1 }, { goal: 'stop', from: 80, amount: 48, times: 2 }],
  },
  {
    id: 'jumps', credits: 500, spec: { ...ROAD, seed: 34, halfWidth: 5, twist: 0.15, hills: 0.3, features: Array.from({ length: 12 }, () => 'jump' as const) },
    tasks: [{ goal: 'jump', amount: 3, times: 1 }, { goal: 'jump', amount: 4, times: 3 }],
  },
  {
    id: 'snow', credits: 600, spec: { ...ROAD, seed: 55, biome: 'nordic', surfaces: [[0, 'snow']], weather: 'snow', frozen: true, twist: 0.45 },
    tasks: [{ goal: 'stop', from: 50, amount: 45, times: 1 }, { goal: 'bends', amount: 0, times: 5, inARow: true }],
  },
  {
    id: 'exam', credits: 1500, last: true,
    spec: { ...ROAD, seed: 77, length: 3000, surfaces: [[0, 'gravel'], [0.5, 'asphalt']], features: ['crest', 'jump', 'narrow'], twist: 0.5, hills: 0.6 },
    tasks: [{ goal: 'course', amount: 2500, within: 165, times: 1 }],
  },
];

/** Bends are taken slower on snow than the usual speeds. */
const ON_SNOW = 0.75;

/** What the school keeps of the usual damage. */
export const SCHOOL_DAMAGE = 0.15;
/** A good speed on gravel for each grade, in km/h. A hairpin comes first. */
export const BEND_SPEED = [30, 40, 50, 60, 75, 90, 115] as const;
/** Fraction of that speed below which a bend was not really driven. */
const CRAWL = 0.5;

export interface LessonMoment {
  /** m/s, in any direction. */
  readonly speed: number;
  /** Radians. */
  readonly heading: number;
  readonly handbrake: boolean;
  readonly onRoad: boolean;
  /** All wheels off the ground. */
  readonly airborne: boolean;
  readonly index: number;
  /** Drifts that ended well so far, and the points of the last one. */
  readonly drifts: number;
  readonly lastDrift: number;
}

/** One more done, a whole task done, the lesson passed, a bend driven off the road or into something, or too slowly,
 * a stop that took too long, or time that ran out. */
export type LessonNews = 'good' | 'task' | 'finished' | 'wide' | 'slow' | 'long' | 'late';
export const BAD_NEWS: ReadonlySet<LessonNews> = new Set(['wide', 'slow', 'long', 'late']);

export interface LessonView {
  readonly id: LessonId;
  readonly goal: Task;
  /** Task under way, from 0. */
  readonly task: number;
  readonly tasks: number;
  readonly done: number;
  /** Suggested speed for the next bend in km/h, or null. */
  readonly advice: number | null;
  /** Seconds left, or null when there is no limit. */
  readonly left: number | null;
}

const isBend = (n: PaceNote): boolean => n.kind === 'left' || n.kind === 'right' || n.kind === 'hairpin';
const adviceFor = (n: PaceNote, frozen = false): number => Math.round(((BEND_SPEED[n.kind === 'hairpin' ? 0 : n.grade] ?? 60) * (frozen ? ON_SNOW : 1)) / 5) * 5;

/** Watches the driving and checks it against the tasks of a lesson. */
export class Trainer {
  private task = 0;
  private done = 0;
  private readonly fresh: LessonNews[] = [];
  private readonly bends: readonly PaceNote[];
  // Turn under way, in radians. Null between turns.
  private turned: number | null = null;
  private steady = 0;
  private counted = false;
  private heading: number | null = null;
  private drifts = 0;
  private bend = 0;
  private clean = true;
  private top = 0;
  /** Where the car last ran at the speed to brake from. Null when it has not yet. */
  private braked: number | null = null;
  private flight = 0;
  /** Seconds in the air of a jump that has landed, until it is clear that it went well. */
  private landed: { readonly air: number; since: number } | null = null;
  private clock = 0;
  private begun: number | null = null;

  constructor(readonly lesson: Lesson, notes: readonly PaceNote[]) {
    this.bends = notes.filter(isBend);
  }

  get finished(): boolean {
    return this.task >= this.lesson.tasks.length;
  }

  get view(): LessonView {
    const { tasks, id } = this.lesson;
    const task = Math.min(this.task, tasks.length - 1);
    const goal = tasks[task] as Task;
    const next = this.bends[this.bend];
    return { id, goal, task, tasks: tasks.length, done: this.finished ? goal.times : this.done, advice: goal.goal === 'bends' && next ? adviceFor(next, this.lesson.spec.frozen) : null, left: goal.within ? Math.max(0, goal.within - this.clock) : null };
  }

  /** What happened since the last call. */
  news(): LessonNews[] {
    return this.fresh.splice(0);
  }

  crashed(): void {
    this.clean = false;
  }

  /** Call after the car was put back on the road. */
  moved(index: number): void {
    this.clean = false;
    this.turned = this.heading = null;
    this.braked = this.landed = null;
    if (index < (this.bends[this.bend - 1]?.index ?? 0)) this.bend = Math.max(0, this.bends.findIndex((b) => b.index > index));
  }

  step(dt: number, now: LessonMoment): void {
    const goal = this.lesson.tasks[this.task];
    if (!goal) return;
    const turn = this.follow(dt, now);
    const slid = now.drifts > this.drifts;
    this.drifts = now.drifts;
    const bend = this.watchBend(now);
    const air = this.watchJump(dt, now);
    switch (goal.goal) {
      case 'speed':
        if (now.speed * 3.6 >= goal.amount) this.score(goal);
        break;
      case 'spin':
        if (this.counted || (turn * 180) / Math.PI < goal.amount) break;
        this.counted = true;
        this.score(goal);
        break;
      case 'drift':
        if (slid && now.lastDrift >= goal.amount) this.score(goal);
        break;
      case 'bends':
        if (bend === 'good') this.score(goal);
        else if (bend) {
          this.fresh.push(bend);
          if (goal.inARow) this.done = 0;
        }
        break;
      case 'stop':
        this.watchStop(goal, now);
        break;
      case 'jump':
        if (air >= goal.amount / 10) this.score(goal);
        break;
      case 'course':
        this.begun ??= now.index;
        this.clock += dt;
        if (now.index - this.begun >= goal.amount) this.score(goal);
        else if (goal.within && this.clock > goal.within) {
          this.fresh.push('late');
          this.clock = 0;
          this.begun = null;
        }
    }
  }

  private score(goal: Task): void {
    this.done++;
    if (this.done < goal.times) {
      this.fresh.push('good');
      return;
    }
    this.task++;
    this.done = 0;
    this.fresh.push(this.finished ? 'finished' : 'task');
  }

  /** Radians turned since the handbrake was pulled, in one direction, until the car is steady again. */
  private follow(dt: number, { heading, handbrake, speed }: LessonMoment): number {
    const change = this.heading === null ? 0 : Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    this.heading = heading;
    if (this.turned === null) {
      if (!handbrake || speed < 6) return 0;
      this.turned = 0;
      this.steady = 0;
      this.counted = false;
    }
    this.turned += change;
    this.steady = !handbrake && Math.abs(change) < 0.35 * dt ? this.steady + dt : 0;
    const { turned } = this;
    if (this.steady > 0.4 || (speed < 0.7 && !handbrake)) this.turned = null;
    return Math.abs(turned);
  }

  /** Measures the way from the last moment at speed to the standstill. */
  private watchStop(goal: Task, { speed, index, onRoad }: LessonMoment): void {
    if (speed * 3.6 >= (goal.from ?? 0)) this.braked = index;
    if (this.braked === null || speed > 0.6) return;
    if (onRoad && Math.abs(index - this.braked) <= goal.amount) this.score(goal);
    else this.fresh.push(onRoad ? 'long' : 'wide');
    this.braked = null;
  }

  /** Seconds in the air of a jump that ended well, once the car has driven on. */
  private watchJump(dt: number, { airborne, onRoad }: LessonMoment): number {
    if (airborne) {
      if (this.flight === 0 && !this.landed) this.clean = true;
      this.flight += dt;
      return 0;
    }
    if (this.flight > 0.25) this.landed = { air: this.flight + (this.landed?.air ?? 0), since: 0 };
    this.flight = 0;
    if (!this.landed) return 0;
    this.landed.since += dt;
    if (!onRoad || !this.clean) this.landed = null;
    else if (this.landed.since > 0.8) {
      const { air } = this.landed;
      this.landed = null;
      return air;
    }
    return 0;
  }

  private watchBend({ index, onRoad, speed }: LessonMoment): 'good' | 'wide' | 'slow' | null {
    const bend = this.bends[this.bend];
    if (!bend || index < bend.index - 8) {
      this.clean = true;
      this.top = 0;
      return null;
    }
    this.top = Math.max(this.top, speed * 3.6);
    if (!onRoad) this.clean = false;
    if (index < bend.index + bend.length) return null;
    this.bend++;
    const result = !this.clean ? 'wide' : this.top < adviceFor(bend, this.lesson.spec.frozen) * CRAWL ? 'slow' : 'good';
    this.clean = true;
    this.top = 0;
    return result;
  }
}
