import { CAR } from './config';

type Vec = Readonly<{ x: number; y: number; z: number }>;

/** One crash, in the vehicle frame: change of velocity in m/s and where the car was struck. */
export interface Impact {
  readonly dv: Vec;
  readonly point: Vec;
}

export type PartId = 'bumper_front' | 'bumper_rear' | 'hood' | 'door_l' | 'door_r' | 'wing';
export type DamageEvent = 'wheelLost' | 'puncture' | 'glass' | 'lights' | 'radiator' | 'engine' | `${PartId}:${'loose' | 'off'}`;
export type Panel = 'front' | 'rear' | 'left' | 'right';

export interface WheelDamage {
  /** 0 intact, 1 torn off. */
  level: number;
  attached: boolean;
  flat: boolean;
  /** Bent steering or suspension arm, in radians. */
  toe: number;
}

export interface PartDamage {
  /** 0 intact, 1 torn off. */
  level: number;
  /** Loose parts hang from the car until another hit or the wind takes them. */
  state: 'fixed' | 'loose' | 'off';
}

interface PartRule {
  /** Position in the vehicle frame and how far away a hit still matters. */
  readonly x: number;
  readonly z: number;
  readonly reach: number;
  /** Push direction that hurts it: a hit on the nose pushes the car toward -Z. */
  readonly push: readonly [x: number, z: number];
  /** Velocity change that tears it off in one go, in m/s. */
  readonly strength: number;
  /** Seconds a loose part survives at 30 m/s. */
  readonly holds: number;
}

const PARTS: Readonly<Record<PartId, PartRule>> = {
  bumper_front: { x: 0, z: 1.9, reach: 1.5, push: [0, -1], strength: 10, holds: 12 },
  bumper_rear: { x: 0, z: -1.9, reach: 1.5, push: [0, 1], strength: 10, holds: 18 },
  hood: { x: 0, z: 1.5, reach: 1.7, push: [0, -1], strength: 21, holds: 5 },
  door_l: { x: 0.86, z: -0.05, reach: 1.25, push: [-1, 0], strength: 13, holds: 14 },
  door_r: { x: -0.86, z: -0.05, reach: 1.25, push: [1, 0], strength: 13, holds: 14 },
  wing: { x: 0, z: -1.7, reach: 1.7, push: [0, 1], strength: 19, holds: 8 },
};
export const PART_IDS = Object.keys(PARTS) as PartId[];

/** How far from a hub a hit still loads the suspension, in metres. Covers the corners of the bodywork. */
const WHEEL_REACH = 1.15;
/** Collisions weaker than this leave no mark. */
const HARMLESS = 1.6;
/** Damage from which the radiator loses water. */
const LEAK = 0.35;
/** Headlights: distance from the middle, and how far away a hit still reaches one, in metres. */
const LAMP_X = 0.62;
const LAMP_REACH = 1.3;
const QUIET = 0.04;
const LONGEST = 0.14;

/** Adds up the pushes of one crash, which physics spreads over several steps. */
export class ImpactTracker {
  private dv = { x: 0, y: 0, z: 0 };
  private at = { x: 0, y: 0, z: 0 };
  private weight = 0;
  private quiet = 0;
  private lasting = 0;

  /** Feed the collision push of every physics step. Returns the crash once it is over. */
  add(push: Vec, point: Vec, dt: number): Impact | null {
    const size = Math.hypot(push.x, push.y, push.z);
    if (size > 0.03) {
      for (const k of ['x', 'y', 'z'] as const) {
        this.dv[k] += push[k];
        this.at[k] += point[k] * size;
      }
      this.weight += size;
      this.quiet = 0;
    } else {
      this.quiet += dt;
    }
    if (this.weight === 0) return null;
    this.lasting += dt;
    if (this.quiet < QUIET && this.lasting < LONGEST) return null;
    const { at, weight, dv } = this;
    this.reset();
    return { dv, point: { x: at.x / weight, y: at.y / weight, z: at.z / weight } };
  }

  reset(): void {
    this.dv = { x: 0, y: 0, z: 0 };
    this.at = { x: 0, y: 0, z: 0 };
    this.weight = this.quiet = this.lasting = 0;
  }
}

/** Damage in a form that can be stored. */
export interface DamageState {
  readonly engine: number;
  /** Championships saved before these existed do not have them. */
  readonly radiator?: number;
  readonly lamps?: readonly number[];
  readonly panels: Readonly<Record<Panel, number>>;
  readonly wheels: readonly Readonly<WheelDamage>[];
  readonly parts: Readonly<Record<PartId, Readonly<PartDamage>>>;
}

/** What is broken on the car. */
export class Damage {
  readonly panels: Record<Panel, number> = { front: 0, rear: 0, left: 0, right: 0 };
  readonly wheels: WheelDamage[] = CAR.wheels.map(() => ({ level: 0, attached: true, flat: false, toe: 0 }));
  readonly parts = Object.fromEntries(PART_IDS.map((id) => [id, { level: 0, state: 'fixed' }])) as Record<PartId, PartDamage>;
  engine = 0;
  /** 0 sound, 1 empty: the engine overheats. */
  radiator = 0;
  /** Left and right headlight. 1 is broken. */
  readonly lamps = [0, 0];
  private readonly done = new Set<DamageEvent>();

  /** `scale` 0 turns damage off; above 1 makes the car more fragile. */
  constructor(private readonly scale = 1, saved?: DamageState) {
    if (!saved) return;
    this.engine = saved.engine;
    this.radiator = saved.radiator ?? 0;
    saved.lamps?.forEach((level, i) => (this.lamps[i] = level));
    Object.assign(this.panels, saved.panels);
    this.wheels.forEach((wheel, i) => Object.assign(wheel, saved.wheels[i]));
    for (const id of PART_IDS) Object.assign(this.parts[id], saved.parts[id]);
    // These have been announced already.
    for (const [event, reached] of this.limits()) if (reached) this.done.add(event);
  }

  save(): DamageState {
    return {
      engine: this.engine,
      radiator: this.radiator,
      lamps: [...this.lamps],
      panels: { ...this.panels },
      wheels: this.wheels.map((w) => ({ ...w })),
      parts: Object.fromEntries(PART_IDS.map((id) => [id, { ...this.parts[id] }])) as Record<PartId, PartDamage>,
    };
  }

  private limits(): [DamageEvent, boolean][] {
    const { front, left, right } = this.panels;
    return [['radiator', this.radiator > LEAK], ['glass', Math.max(front, left, right) > 0.65], ['engine', this.engine >= 1]];
  }

  get total(): number {
    const { front, rear, left, right } = this.panels;
    return front + rear + left + right + this.engine + this.wheels.reduce((sum, w) => sum + w.level, 0);
  }

  /** The car cannot go on. */
  get retired(): boolean {
    return this.engine >= 1 || this.wheels.filter((w) => !w.attached).length >= 2;
  }

  /** Share of engine power that is left. */
  get power(): number {
    return this.engine >= 1 ? 0 : 1 - 0.45 * this.engine;
  }

  apply({ dv, point }: Impact): DamageEvent[] {
    const events: DamageEvent[] = [];
    // Landings push upward. The underside is protected, so they count for less.
    const force = Math.hypot(dv.x, dv.y * 0.35, dv.z);
    if (force * this.scale < HARMLESS) return events;
    const hurt = (force - HARMLESS) * this.scale;
    const flat = Math.hypot(dv.x, dv.z) || 1;
    const share = (v: number): number => (Math.max(0, v) / flat) * (hurt / 17);
    const { panels } = this;
    panels.front = Math.min(1, panels.front + share(-dv.z));
    panels.rear = Math.min(1, panels.rear + share(dv.z));
    panels.left = Math.min(1, panels.left + share(-dv.x));
    panels.right = Math.min(1, panels.right + share(dv.x));
    if (dv.z < 0) {
      const nose = -dv.z * this.scale;
      this.engine = Math.min(1, this.engine + Math.max(0, nose - 5) / 32);
      this.radiator = Math.min(1, this.radiator + Math.max(0, nose - 3.5) / 9);
      if (point.z > 1) this.hurtLamps(nose, point.x, events);
    }

    CAR.wheels.forEach((config, i) => {
      const wheel = this.wheels[i];
      if (!wheel?.attached) return;
      const near = 1 - Math.hypot(point.x - config.x, point.z - config.z) / WHEEL_REACH;
      if (near <= 0) return;
      wheel.level = Math.min(1, wheel.level + (Math.max(0, hurt - 1.4) * near) / 6);
      if (wheel.level >= 1) {
        wheel.attached = false;
        events.push('wheelLost');
        return;
      }
      if (config.front) wheel.toe = -Math.sign(config.x) * 0.09 * wheel.level;
      if (wheel.level > 0.5 && !wheel.flat) {
        wheel.flat = true;
        events.push('puncture');
      }
    });

    for (const id of PART_IDS) {
      const rule = PARTS[id];
      const near = 1 - (Math.hypot(point.x - rule.x, point.z - rule.z) / rule.reach) ** 2;
      const push = Math.max(0, dv.x * rule.push[0] + dv.z * rule.push[1]) * this.scale - HARMLESS;
      // Roofs and wings are struck from above when the car rolls.
      const roll = id === 'wing' || id === 'hood' ? Math.max(0, -dv.y * this.scale - HARMLESS) : 0;
      if (near > 0 && push > 0) this.hurtPart(id, (push * near) / (rule.strength - HARMLESS), events);
      if (roll > 0) this.hurtPart(id, roll / rule.strength, events);
    }

    this.announce(events);
    return events;
  }

  /** Heat wears the engine out. */
  overheat(wear: number): DamageEvent[] {
    const events: DamageEvent[] = [];
    this.engine = Math.min(1, this.engine + wear);
    this.announce(events);
    return events;
  }

  private announce(events: DamageEvent[]): void {
    for (const [event, reached] of this.limits()) {
      if (!reached || this.done.has(event)) continue;
      this.done.add(event);
      events.push(event);
    }
  }

  private hurtLamps(nose: number, x: number, events: DamageEvent[]): void {
    [LAMP_X, -LAMP_X].forEach((at, i) => {
      const before = this.lamps[i] ?? 0;
      const near = Math.max(0, 1 - Math.abs(x - at) / LAMP_REACH);
      const after = Math.min(1, before + (Math.max(0, nose - 3) * near) / 5);
      this.lamps[i] = after;
      if (after >= 1 && before < 1) events.push('lights');
    });
  }

  /** Wind and vibration finish off loose parts. Call regularly while driving. */
  strain(dt: number, speed: number): DamageEvent[] {
    const events: DamageEvent[] = [];
    for (const id of PART_IDS) {
      const part = this.parts[id];
      if (part.state === 'loose') this.hurtPart(id, (dt * 0.5 * (speed / 30) ** 2) / PARTS[id].holds, events);
    }
    return events;
  }

  private hurtPart(id: PartId, amount: number, events: DamageEvent[]): void {
    const part = this.parts[id];
    if (part.state === 'off') return;
    part.level = Math.min(1, part.level + amount);
    const state = part.level >= 1 ? 'off' : part.level >= 0.5 ? 'loose' : 'fixed';
    if (state === part.state) return;
    part.state = state;
    if (state !== 'fixed') events.push(`${id}:${state}`);
  }
}
