export interface HeatMoment {
  readonly throttle: number;
  /** m/s. */
  readonly speed: number;
  /** Damage to the radiator, 0..1. */
  readonly radiator: number;
}

/** Seconds for most of a change in temperature. */
const SLOWNESS = 14;
/** Where power starts to fade, and where the engine starts to suffer. */
const HOT = 0.7;
const RED = 0.95;

/** Temperature of an engine whose radiator may be leaking. */
export class EngineHeat {
  /** 0 is the usual temperature, 1 is boiling. */
  level = 0;
  /** Engine damage done by the heat so far. */
  wear = 0;

  /** Returns the engine damage done in this time. */
  step(dt: number, { throttle, speed, radiator }: HeatMoment): number {
    const air = Math.min(Math.abs(speed) / 40, 1) * 0.25;
    const wanted = Math.max(0, radiator * (0.4 + 0.95 * throttle) - air);
    this.level = Math.min(1, this.level + ((wanted - this.level) * dt) / SLOWNESS);
    const hurt = this.level > RED ? 0.012 * dt : 0;
    this.wear += hurt;
    return hurt;
  }

  /** Share of engine power that is left. */
  get power(): number {
    return 1 - 0.45 * Math.min(1, Math.max(0, (this.level - HOT) / (1 - HOT)));
  }

  /** For the dashboard. */
  get celsius(): number {
    return 90 + this.level * 35;
  }
}
