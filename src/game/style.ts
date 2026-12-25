/** The car at one moment. Speeds in m/s, along and across the car. */
export interface StyleMoment {
  readonly forward: number;
  readonly sideways: number;
  readonly airborne: boolean;
  readonly onRoad: boolean;
}

export type Trick = 'drift' | 'jump';

/** Radians between where the car points and where it goes. */
const SLIDE = 0.2;
const SPIN = 1.35;
const SLOWEST = 8;
/** Seconds before a slide or a flight counts, and before a finished slide is paid. */
const LEAST_DRIFT = 0.6;
/** Points for each radian of slide and metre of road. */
const WORTH = 17;
const LEAST_AIR = 0.35;
const SETTLE = 0.35;

/** Gives points for drifts and jumps that end well. */
export class StyleJudge {
  points = 0;
  bestDrift = 0;
  /** Drifts that ended well, and the points of the latest. */
  drifts = 0;
  lastDrift = 0;
  /** Seconds. */
  longestAir = 0;
  /** The trick under way, and what it is worth so far. */
  current: { readonly kind: Trick; readonly points: number } | null = null;
  private slide = 0;
  private worth = 0;
  private straight = 0;
  private air = 0;

  step(dt: number, { forward, sideways, airborne, onRoad }: StyleMoment): void {
    if (airborne) {
      this.air += dt;
      if (this.air > LEAST_AIR && Math.abs(forward) > SLOWEST) this.current = { kind: 'jump', points: this.airWorth() };
      return;
    }
    if (this.air > 0) this.land();
    const speed = Math.hypot(forward, sideways);
    const angle = Math.atan2(Math.abs(sideways), forward);
    if (angle > SPIN && speed > 3) {
      this.dropDrift();
      return;
    }
    if (onRoad && speed > SLOWEST && angle > SLIDE) {
      this.slide += dt;
      this.straight = 0;
      this.worth += angle * speed * dt * WORTH;
      if (this.slide > LEAST_DRIFT) this.current = { kind: 'drift', points: Math.round(this.worth) };
    } else if (this.slide > 0 && (this.straight += dt) > SETTLE) {
      if (this.slide > LEAST_DRIFT) {
        const points = Math.round(this.worth);
        this.points += points;
        this.drifts++;
        this.lastDrift = points;
        this.bestDrift = Math.max(this.bestDrift, points);
      }
      this.dropDrift();
    }
  }

  /** A crash or a tow back to the road: whatever was under way is worth nothing. */
  spoil(): void {
    this.air = 0;
    this.dropDrift();
  }

  private land(): void {
    if (this.current?.kind === 'jump') {
      this.points += this.airWorth();
      this.longestAir = Math.max(this.longestAir, this.air);
      this.current = null;
    }
    this.air = 0;
  }

  private airWorth(): number {
    return Math.round(this.air * 150);
  }

  private dropDrift(): void {
    this.slide = this.worth = this.straight = 0;
    this.current = null;
  }
}

export const styleCredits = (points: number): number => Math.min(500, Math.round(points / 100) * 10);
