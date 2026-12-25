import type { PaceNote } from '../world/route';
import type { StageSpec } from '../world/stages';

export type LessonId = 'handbrake' | 'drift' | 'notes';

export interface Task {
  /** Reach a speed, turn on the handbrake, slide for points, or drive bends as the notes say. */
  readonly goal: 'speed' | 'spin' | 'drift' | 'bends';
  /** km/h, degrees, or points. Unused for bends. */
  readonly amount: number;
  readonly times: number;
  /** A mistake starts the count again. */
  readonly inARow?: boolean;
}

export interface Lesson {
  readonly id: LessonId;
  readonly spec: StageSpec;
  readonly tasks: readonly Task[];
  /** Earned the first time. */
  readonly credits: number;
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
    id: 'drift', credits: 400, spec: { ...ROAD, seed: 8, halfWidth: 5.6, twist: 0.45 },
    tasks: [{ goal: 'drift', amount: 30, times: 3 }, { goal: 'drift', amount: 100, times: 1 }],
  },
  {
    id: 'notes', credits: 500, spec: { ...ROAD, seed: 13, twist: 0.6 },
    tasks: [{ goal: 'bends', amount: 0, times: 3 }, { goal: 'bends', amount: 0, times: 6, inARow: true }],
  },
];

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
  readonly index: number;
  /** Drifts that ended well so far, and the points of the last one. */
  readonly drifts: number;
  readonly lastDrift: number;
}

/** One more done, a whole task done, the lesson passed, a bend driven off the road or into something, or too slowly. */
export type LessonNews = 'good' | 'task' | 'finished' | 'wide' | 'slow';

export interface LessonView {
  readonly id: LessonId;
  readonly goal: Task;
  /** Task under way, from 0. */
  readonly task: number;
  readonly tasks: number;
  readonly done: number;
  /** Suggested speed for the next bend in km/h, or null. */
  readonly advice: number | null;
}

const isBend = (n: PaceNote): boolean => n.kind === 'left' || n.kind === 'right' || n.kind === 'hairpin';
const adviceFor = (n: PaceNote): number => BEND_SPEED[n.kind === 'hairpin' ? 0 : n.grade] ?? 60;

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
    return { id, goal, task, tasks: tasks.length, done: this.finished ? goal.times : this.done, advice: goal.goal === 'bends' && next ? adviceFor(next) : null };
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
    if (index < (this.bends[this.bend - 1]?.index ?? 0)) this.bend = Math.max(0, this.bends.findIndex((b) => b.index > index));
  }

  step(dt: number, now: LessonMoment): void {
    const goal = this.lesson.tasks[this.task];
    if (!goal) return;
    const turn = this.follow(dt, now);
    const slid = now.drifts > this.drifts;
    this.drifts = now.drifts;
    const bend = this.watchBend(now);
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
    const result = !this.clean ? 'wide' : this.top < adviceFor(bend) * CRAWL ? 'slow' : 'good';
    this.clean = true;
    this.top = 0;
    return result;
  }
}
