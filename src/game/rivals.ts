import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { Object3D } from 'three/webgpu';
import { RIVAL_GROUP } from '../world/colliders';
import { RAPIER } from '../world/physicsWorld';
import type { Pose, Stage } from '../world/stage';
import { PoseBuffer } from './poseBuffer';

/** Something that goes wrong for a driver. */
export interface Mishap {
  readonly kind: 'wide' | 'puncture' | 'retired';
  /** How far along the stage, from 0 to 1. */
  readonly at: number;
  /** Seconds that it costs. */
  readonly lost: number;
}

export interface Trouble {
  readonly name: string;
  readonly kind: Mishap['kind'];
}

export interface RivalPlan {
  readonly name: string;
  /** Seconds for the whole stage when nothing goes wrong. */
  readonly time: number;
  readonly mishap?: Mishap | null;
  /** Seconds that this car starts before the player. Negative when it starts after. */
  readonly head: number;
  /** Set when the car has a lane to itself: metres left of the middle of the road. */
  readonly lane?: number;
  /** Place on the starting grid, from 0. */
  readonly grid?: number;
  /** Does not slow down to let the player through. */
  readonly firm?: boolean;
}

/** Where the player is: metres along the road, metres left of its middle, and m/s. */
export interface PlayerPlace {
  readonly index: number;
  readonly across: number;
  readonly speed: number;
}

export interface Pass {
  readonly name: string;
  /** True when the rival is now in front. */
  readonly ahead: boolean;
}

/** The player's place on the grid of a championship: behind four rivals. */
export const GRID_PLAYER = 4;
/** Metres between the rows of a starting grid, and from the middle of the road to its cars. */
export const ROW = 7;
const ASIDE = 1.45;

/** Place on the starting grid: two cars in each row, behind the line. */
export function gridPose(stage: Stage, place: number): Pose {
  const { x, z, heading } = stage.poseAt(stage.start - Math.floor(place / 2) * ROW);
  const across = place % 2 === 0 ? ASIDE : -ASIDE;
  return { x: x + Math.cos(heading) * across, z: z - Math.sin(heading) * across, heading };
}

const UP = new Vector3(0, 1, 0);
const SIDEWAYS = new Vector3(1, 0, 0);
/** Height of the car's origin above the ground. */
const STANDS = 0.46;
/** Metres from the middle of the car to its side, with a little air. */
const ROOM = 1.1;
/** Metres between the middles of two cars side by side. */
const ABREAST = 2.25;
/** Most a driver can change the car's speed, in m/s². This is also how hard it resists being pushed. */
const GRIP = 11;
const GRAVITY = 9.81;
/** m/s² in the first metres from a standstill, and how many metres that lasts. */
const LAUNCH = 6.5;
const LAUNCH_ROAD = 90;

const clamp = (v: number, least: number, most: number): number => Math.min(most, Math.max(least, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** One rival car. It follows the road by itself, but can be pushed. */
class RivalCar {
  readonly pose = new PoseBuffer();
  readonly body: RAPIER_NS.RigidBody;
  index: number;
  /** Metres left of the middle of the road. */
  across: number;
  speed = 0;
  /** Set once it has been passed or has passed. */
  inFront = false;
  /** Highest speed that keeps it clear of the car ahead on a grid, and whether another is beside it. */
  limit = Infinity;
  flanked = false;
  /** The mishap planned for this car has begun. */
  inTrouble = false;
  /** Seconds that the mishap has still to cost. */
  private owed: number;
  /** Seconds from the player's start to the finish line, once reached. */
  private arrived: number | null = null;
  /** Side of the road where it ends up: 1 is left. */
  private ditch = 1;
  private line: number;
  /** Metres that a car in its own lane should have driven by now. */
  private due = 0;
  private pitch = 0;
  private fall = 0;
  /** Side chosen to go around the player: 1 is left. 0 when there is nobody near. */
  private side = 0;
  /** Where it stood before the go signal. */
  private readonly from: number;
  private readonly turn = new Quaternion();
  private readonly tilt = new Quaternion();

  constructor(
    readonly plan: RivalPlan,
    readonly view: Object3D,
    private readonly stage: Stage,
    world: RAPIER_NS.World,
    /** Seconds that a good driver needs to reach each metre. */
    private readonly times: readonly number[],
    private readonly place: number,
    /** Seconds between the first step and the player's start. */
    private readonly lead: number,
  ) {
    this.owed = plan.mishap?.lost ?? 0;
    this.from = this.index = this.startIndex();
    this.line = this.across = plan.lane ?? (plan.grid !== undefined ? (plan.grid % 2 === 0 ? ASIDE : -ASIDE) : plan.head > 0 ? 0 : 1.6);
    const { x, z, heading } = stage.poseAt(this.index);
    const at = { x: x + Math.cos(heading) * this.across, z: z - Math.sin(heading) * this.across };
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, stage.heightAt(at.x, at.z) + STANDS, at.z)
        .setRotation(this.turn.setFromAxisAngle(UP, heading))
        .setGravityScale(0)
        .enabledRotations(false, true, false)
        .setCanSleep(false),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.55, 2.02).setTranslation(0, 0.18, 0).setMass(1250).setFriction(0.2).setCollisionGroups(RIVAL_GROUP), this.body);
    this.speed = plan.head > 0 ? this.pace(this.index) : 0;
    this.body.setLinvel({ x: Math.sin(heading) * this.speed, y: 0, z: Math.cos(heading) * this.speed }, true);
    this.pose.reset(this.body.translation(), this.body.rotation());
  }

  get position(): Readonly<{ x: number; y: number; z: number }> {
    return this.body.translation();
  }

  /** Out of the race, at the roadside. */
  get stopped(): boolean {
    return this.inTrouble && this.plan.mishap?.kind === 'retired' && this.speed < 0.5;
  }

  /** When it crossed the line, or when it should if nothing else happens. */
  arrival(clock: number): number {
    const { times, plan, stage } = this;
    const total = times.at(-1) ?? 1;
    const done = times[clamp(Math.floor(this.index - stage.start), 0, times.length - 1)] ?? 0;
    return this.arrived ?? clock + ((total - done) * plan.time) / total;
  }

  step(dt: number, clock: number, player: PlayerPlace): void {
    const { stage, body } = this;
    if (this.arrived === null && this.index >= stage.finish) this.arrived = clock;
    const { route } = stage;
    const at = Math.max(0, this.index);
    const heading = route.headingAt(at);
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const p = body.translation();
    const [dx, dz] = [p.x - route.x(at), p.z - route.z(at)];
    this.across = dx * cos - dz * sin;
    const v = body.linvel();
    this.speed = v.x * sin + v.z * cos;
    this.index += (this.speed + clamp(dx * sin + dz * cos, -2, 2) * 2) * dt;

    const { speed, line } = this.decide(clock, player);
    if (this.inTrouble && this.owed > 0) this.owed -= dt * clamp(1 - this.speed / Math.max(this.pace(this.index), 5), 0, 1);
    this.line += clamp(line - this.line, -3.2 * dt, 3.2 * dt) * clamp(this.speed / 6, 0, 1);
    const drift = clamp((this.line - this.across) * 2.5, -4, 4);
    const wanted = { x: sin * speed + cos * drift, z: cos * speed - sin * drift };
    const [ax, az] = [wanted.x - v.x, wanted.z - v.z];
    const push = Math.min(1, (GRIP * dt) / Math.max(Math.hypot(ax, az), 1e-6));
    body.setLinvel({ x: v.x + ax * push, y: 0, z: v.z + az * push }, true);

    // The nose points a little into the bend, as in a slide.
    const slide = clamp(route.curvature(at) * this.speed * 0.3, -0.28, 0.28) + clamp(drift / Math.max(this.speed, 5), -0.2, 0.2);
    const { y, w } = body.rotation();
    const off = wrap(heading + slide - 2 * Math.atan2(y, w));
    const spin = body.angvel().y;
    body.setAngvel({ x: 0, y: spin + clamp(off * 6 - spin, -12 * dt, 12 * dt), z: 0 }, true);

    this.fall -= GRAVITY * dt;
    const ground = stage.heightAt(p.x, p.z) + STANDS;
    const next = p.y + this.fall * dt;
    if (next <= ground) {
      // Leaving a crest, the car keeps the speed at which it was climbing.
      this.fall = clamp((ground - p.y) / dt, -6, 4);
      const slope = Math.atan2(stage.heightAt(p.x + sin * 1.3, p.z + cos * 1.3) - stage.heightAt(p.x - sin * 1.3, p.z - cos * 1.3), 2.6);
      this.pitch += (slope - this.pitch) * Math.min(1, dt * 14);
    }
    body.setTranslation({ x: p.x, y: Math.max(next, ground), z: p.z }, true);
  }

  settle(): void {
    this.turn.copy(this.body.rotation() as Quaternion).multiply(this.tilt.setFromAxisAngle(SIDEWAYS, -this.pitch));
    this.pose.push(this.body.translation(), this.turn);
  }

  /** Moves the car further on, out of the way of a player put back on the road. */
  moveTo(index: number): void {
    this.index = index;
    this.line = this.across = 0;
    const { x, z, heading } = this.stage.poseAt(index);
    this.body.setTranslation({ x, y: this.stage.heightAt(x, z) + STANDS, z }, true);
    this.body.setRotation(this.turn.setFromAxisAngle(UP, heading), true);
    this.pose.reset(this.body.translation(), this.body.rotation());
  }

  private startIndex(): number {
    const { plan, stage, times } = this;
    if (plan.lane !== undefined) return stage.start;
    if (plan.grid !== undefined) return stage.start - Math.floor(plan.grid / 2) * ROW;
    if (plan.head <= 0) return stage.start - 13;
    const scale = plan.time / (times.at(-1) ?? 1);
    const metres = times.findIndex((t) => t * scale >= plan.head - this.lead);
    return stage.start + Math.max(20, metres);
  }

  /** Speed that gives this driver's time for the stage. */
  private pace(index: number): number {
    const { times, plan, stage } = this;
    const i = clamp(Math.floor(index - stage.start), 0, times.length - 3);
    const seconds = (times[i + 2] ?? 0) - (times[i] ?? 0);
    return ((2 / Math.max(seconds, 1e-3)) * (times.at(-1) ?? 1)) / plan.time;
  }

  /** Speed that the engine and the road allow just after the go signal. 0 once the launch is over. */
  private launch(index: number): number {
    const gone = Math.max(0, index - this.from);
    if (this.plan.head > 0 || gone > LAUNCH_ROAD) return 0;
    return Math.min(Math.sqrt(2 * LAUNCH * (gone + 0.6)), this.pace(index + 30));
  }

  /** Seconds that the car is ahead of its own time, as after a quick start. */
  private early(clock: number, index: number): number {
    const { times, plan, stage } = this;
    const done = times[clamp(Math.floor(index - stage.start), 0, times.length - 1)] ?? 0;
    return (done * plan.time) / (times.at(-1) ?? 1) - (clock + plan.head);
  }

  private decide(clock: number, player: PlayerPlace): { speed: number; line: number } {
    const { stage, index } = this;
    const { route } = stage;
    if (clock < -this.plan.head) return { speed: 0, line: this.line };
    if (this.plan.lane !== undefined) return this.inLane(clock, this.plan.lane, player);
    const free = Math.max(0.3, route.half(Math.max(0, index + 8)) - ROOM);
    // What the launch gains is given back little by little, so nobody sees it.
    const ease = 1 - 0.05 * clamp(this.early(clock, index), 0, 1);
    let speed = Math.max(this.pace(index) * ease, 5, this.launch(index));
    // Cuts towards the inside of the bend ahead.
    let line = clamp(route.curvature(Math.max(0, index + 14)) * 40, -0.75, 0.75) * free;

    const mishap = this.troubleAt(index);
    if (mishap) {
      const edge = this.ditch * (free + 1.7);
      if (mishap.kind === 'retired') {
        // Rolls onto the verge, then stands there for good.
        const out = Math.abs(this.across - edge) < 0.5;
        return { speed: this.stopped || out ? 0 : Math.min(speed, 6), line: edge };
      }
      if (this.owed > 0) {
        if (mishap.kind === 'wide') return { speed: 3.5, line: edge };
        speed *= 0.62;
      }
    }

    // Past the finish it parks on one side.
    const stop = stage.finish + 48 + this.place * 11;
    speed = Math.min(speed, Math.sqrt(Math.max(0, stop - index) * 8));
    if (index > stage.finish) line = free;

    const gap = index - player.index;
    const chased = gap > -4.5 && gap < 26 && player.speed > this.speed - 3;
    const chasing = gap <= 0 && gap > -24 && player.speed < speed;
    if (chased || chasing) {
      if (this.side === 0) this.side = player.across > (chased ? this.across : 0) ? -1 : 1;
      line = this.side * free;
      const beside = Math.abs(this.across - player.across) > ABREAST - 0.25;
      if (chased && gap > 3 && !this.plan.firm) speed *= gap < 16 ? 0.68 : 0.85;
      // Stays back until there is room to go past.
      else if (chasing && !beside) speed = Math.min(speed, Math.max(player.speed + (-gap - 8) * 0.8, gap > -6 ? 0 : 1.5));
      // Room can always be made by going onto the verge.
      if (Math.abs(line - player.across) < ABREAST) line = player.across + this.side * ABREAST;
    } else this.side = 0;

    // Leaves the grid straight ahead, and does not cut across a car beside it.
    if (this.plan.grid !== undefined && (this.flanked || index < stage.start + 60)) line = clamp(this.across < 0 ? -ASIDE : ASIDE, -free, free);
    speed = Math.min(speed, this.limit);

    const accident = stage.roadside.accidentNear(index + 14, 36);
    if (accident !== undefined) {
      const wreck = this.wreckAt(accident);
      if (Math.abs(line - wreck) < 3) line = wreck > 0 ? Math.min(-free, wreck - 3) : Math.max(free, wreck + 3);
      if (Math.abs(this.across - wreck) < 2.6 && accident > index) speed = Math.min(speed, 9);
    }
    return { speed, line };
  }

  /** Drives to its own time in its own lane, and around a player who is in the way. */
  private inLane(clock: number, lane: number, player: PlayerPlace): { speed: number; line: number } {
    const { stage, times, plan, index } = this;
    const { route } = stage;
    const scale = plan.time / (times.at(-1) ?? 1);
    while (this.due < times.length - 1 && (times[this.due] ?? 0) * scale < clock) this.due++;
    const gap = index - player.index;
    // Tries harder when the player is ahead, and less when they are far behind.
    const push = Math.abs(gap) < 150 ? clamp(-gap * 0.35, -14, 14) : 0;
    const behind = stage.start + this.due + push - index;
    const speed = index < stage.finish ? Math.max(this.pace(index), 1) + clamp(behind, -4, 4) : Math.sqrt(Math.max(0, stage.finish + 40 - index) * 8);
    const half = route.half(Math.max(0, index + 6));
    const free = Math.max(0.3, half - ROOM);
    const line = clamp((lane * half) / stage.spec.halfWidth + clamp(route.curvature(Math.max(0, index + 12)) * 30, -0.8, 0.8), -free, free);
    const top = Math.max(Math.min(speed, this.pace(index) + 4), index < stage.finish ? this.launch(index) : 0);
    if (gap < -20 || gap > 5 || Math.abs(line - player.across) >= ABREAST) return { speed: top, line };
    // Goes past on the side with more room, and stays behind until it is clear.
    const side = player.across > 0 ? -1 : 1;
    const beside = Math.abs(this.across - player.across) > ABREAST - 0.25;
    return { speed: beside || gap > -4.5 ? top : Math.min(top, Math.max(0, player.speed + (-gap - 7) * 0.9)), line: clamp(player.across + side * ABREAST, -free, free) };
  }

  /** The mishap, once the car has reached its place. */
  private troubleAt(index: number): Mishap | null {
    const { plan: { mishap }, stage } = this;
    if (!mishap) return null;
    const at = stage.start + mishap.at * (stage.finish - stage.start);
    if (!this.inTrouble && index >= at) {
      this.inTrouble = true;
      // The car runs out of road on the outside of the bend.
      this.ditch = stage.route.curvature(Math.max(0, index)) > 0 ? -1 : 1;
    }
    return this.inTrouble ? mishap : null;
  }

  /** Metres left of the road's middle where the crashed car stands. */
  private wreckAt(accident: number): number {
    if (this.known?.accident === accident) return this.known.across;
    const { roadside, route } = this.stage;
    const wreck = roadside.between(accident - 1, accident + 2).cars.find((c) => c.wreck);
    const h = route.headingAt(accident);
    const across = wreck ? (wreck.x - route.x(accident)) * Math.cos(h) - (wreck.z - route.z(accident)) * Math.sin(h) : 9;
    this.known = { accident, across };
    return across;
  }
  private known: { readonly accident: number; readonly across: number } | null = null;
}

/** The other cars of a championship stage. */
export class Rivals {
  readonly cars: readonly RivalCar[];
  /** Seconds since the player's start. */
  private clock: number;
  private readonly warned = new Set<string>();
  private readonly news: Pass[] = [];
  private readonly bad: Trouble[] = [];

  constructor(
    private readonly stage: Stage,
    private readonly world: RAPIER_NS.World,
    private readonly scene: { add(o: Object3D): void; remove(o: Object3D): void },
    plans: readonly RivalPlan[],
    times: readonly number[],
    viewOf: (place: number) => Object3D,
    /** Seconds of driving before the player starts, so the car ahead is seen leaving. */
    lead = 0,
  ) {
    this.clock = -lead;
    this.cars = plans.map((plan, i) => new RivalCar(plan, viewOf(i), stage, world, times, i, lead));
    for (const car of this.cars) {
      car.inFront = car.plan.head > 0 || car.plan.grid !== undefined;
      scene.add(car.view);
    }
  }

  /** Call before each physics step of a run. */
  step(dt: number, player: PlayerPlace): void {
    this.clock += dt;
    this.keepApart();
    for (const car of this.cars) {
      const fine = !car.inTrouble;
      car.step(dt, this.clock, player);
      if (fine && car.inTrouble && car.plan.mishap) this.bad.push({ name: car.plan.name, kind: car.plan.mishap.kind });
      const gap = car.index - player.index;
      // A few metres of margin, so two cars side by side do not swap places over and over.
      if (Math.abs(gap) < 40 && (car.inFront ? gap < -3 : gap > 3)) {
        car.inFront = !car.inFront;
        this.news.push({ name: car.plan.name, ahead: car.inFront });
      }
    }
  }

  /** Cars that left a grid together do not run into each other. */
  private keepApart(): void {
    for (const car of this.cars) {
      car.limit = Infinity;
      car.flanked = false;
      if (car.plan.grid === undefined) continue;
      // At a crashed car both columns squeeze through on one side, in single file.
      const file = this.stage.roadside.accidentNear(car.index + 25, 45) !== undefined;
      for (const other of this.cars) {
        if (other === car || other.inTrouble) continue;
        const gap = other.index - car.index;
        if (Math.abs(gap) < 9) car.flanked = true;
        if (gap > 0 && gap < 25 && (file || Math.abs(other.across - car.across) < 2.5)) car.limit = Math.min(car.limit, Math.max(0, other.speed + (gap - 7) * 1.4));
      }
    }
  }

  /** Call after each physics step. */
  settle(): void {
    for (const car of this.cars) car.settle();
  }

  update(alpha: number): void {
    for (const car of this.cars) {
      car.pose.sample(alpha);
      car.view.position.copy(car.pose.position);
      car.view.quaternion.copy(car.pose.rotation);
    }
  }

  /** The first car's time for the stage, counted from the player's start. */
  get arrival(): number | null {
    return this.cars[0]?.arrival(this.clock) ?? null;
  }

  /** Who passed whom since the last call. */
  passes(): Pass[] {
    return this.news.splice(0);
  }

  /** Who has run into trouble since the last call. */
  troubles(): Trouble[] {
    return this.bad.splice(0);
  }

  /** Name of a slower car that the player is about to catch. Each car is announced once. */
  catching(index: number, speed: number): string | null {
    const car = this.cars.find((c) => c.plan.lane === undefined && c.index - index > 8 && c.index - index < 65 && speed > c.speed + 1 && !this.warned.has(c.plan.name));
    if (!car) return null;
    this.warned.add(car.plan.name);
    return car.plan.name;
  }

  /** The nearest car within `reach` metres. */
  nearest(index: number, reach: number): { readonly name: string; readonly gap: number } | null {
    let best: { name: string; gap: number } | null = null;
    for (const car of this.cars) {
      const gap = car.index - index;
      if (Math.abs(gap) < Math.min(reach, Math.abs(best?.gap ?? Infinity))) best = { name: car.plan.name, gap };
    }
    return best;
  }

  /** Clears the road where the player is about to be put back. */
  makeRoom(index: number): void {
    for (const car of this.cars) if (car.plan.lane === undefined && !car.stopped && Math.abs(car.index - index) < 12) car.moveTo(index + 18);
  }

  dispose(): void {
    for (const car of this.cars) {
      this.scene.remove(car.view);
      this.world.removeRigidBody(car.body);
    }
  }
}
