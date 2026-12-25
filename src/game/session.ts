import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { Group } from 'three/webgpu';
import { EngineHeat } from '../physics/heat';
import { Damage, type DamageEvent, type DamageState, type Impact, ImpactTracker, type PartId } from '../physics/damage';
import { CAR } from '../physics/config';
import type { SurfaceId } from '../physics/surfaces';
import { type DriveInput, Vehicle } from '../physics/vehicle';
import type { CarModel, LoosePiece } from '../render/carModel';
import type { CameraTarget } from '../render/cameraRig';
import type { RivalCarView } from '../render/rivalCar';
import type { SceneRenderer } from '../render/sceneRenderer';
import { addSectionColliders, addTileColliders } from '../world/colliders';
import { createWorld, PHYSICS_DT, RAPIER } from '../world/physicsWorld';
import type { PaceNote } from '../world/route';
import type { Pose, Stage } from '../world/stage';
import { type Chunk, Streamer } from '../world/streamer';
import { type Weather, WeatherBlend, type WeatherId } from '../world/weather';
import { type CarSetup, tuneFor } from './cars';
import type { Change } from './forecast';
import { type Compound, compoundGrip } from './tyres';
import { Countdown, COUNTDOWN } from './countdown';
import { Course, type CourseEvent } from './course';
import { Debris } from './debris';
import { GhostRecorder, GhostTrack } from './ghost';
import { timesAlong } from './pace';
import { PaceCaller } from './paceCaller';
import { PoseBuffer } from './poseBuffer';
import type { RunPlan } from './event';
import { gridPose, type RivalPlan, Rivals } from './rivals';
import { Remotes, type Runner } from './remotes';
import { StyleJudge } from './style';
import { Tape } from './tape';
import { type Herd, Wildlife } from './wildlife';

export interface SessionEvents {
  crash(strength: number): void;
  damage(events: readonly DamageEvent[]): void;
}

export interface SessionOptions {
  /** What was already broken at the start. */
  readonly damage?: DamageState | undefined;
  /** Shows this run again instead of simulating a new one. */
  readonly replay?: Tape | undefined;
  readonly change?: Change | null;
  readonly compound?: Compound;
  readonly start?: RunPlan['start'];
  /** Multiplier for all damage. */
  readonly fragility?: number;
  readonly rivals?: { readonly plans: readonly RivalPlan[]; readonly views: readonly RivalCarView[] } | undefined;
  /** Other players. `clock` gives the seconds since the go signal. */
  readonly online?: { readonly solid: boolean; readonly place: number; readonly others: readonly Runner[]; readonly views: readonly RivalCarView[]; readonly clock: () => number } | undefined;
}

const HOLD: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 1 };
const OPEN_WEATHERS: readonly WeatherId[] = ['sun', 'sunset', 'rain', 'snow', 'fog', 'wind', 'night'];

/** One run: a car on a stage in some weather, from the start line to the end. */
export class Session {
  readonly vehicle: Vehicle;
  readonly damage: Damage;
  readonly heat = new EngineHeat();
  readonly countdown: Countdown;
  readonly pose = new PoseBuffer();
  readonly velocity = new Vector3();
  readonly target: CameraTarget;
  readonly pace: PaceCaller;
  readonly course: Course;
  weather: WeatherBlend;
  /** Position along the route, in metres. */
  index: number;
  time = 0;
  penalty = 0;
  private readonly world: RAPIER_NS.World = createWorld();
  private readonly colliders = new Map<string, RAPIER_NS.Collider[]>();
  private readonly streamer: Streamer;
  private readonly tracker = new ImpactTracker();
  private readonly debris: Debris;
  private readonly wildlife: Wildlife;
  private readonly away = new Vector3();
  private nextWeather = 45 + Math.random() * 40;
  /** Where the car waits for the start. */
  private readonly line: Pose;
  private gust = 0;
  private strainIn = 0;
  /** What this run looked like, for the replay and the ghost. */
  readonly tape = new Tape();
  readonly ghost = new GhostRecorder();
  readonly style = new StyleJudge();
  /** m/s. */
  topSpeed = 0;
  /** Seconds spent driving, without penalties. */
  driven = 0;
  private readonly replay: Tape | undefined;
  /** Still to come. */
  private change: Change | null;
  private readonly compound: Compound;
  /** The other cars of a championship. In a replay they follow the tape instead. */
  readonly rivals: Rivals | Remotes | null = null;
  readonly rivalViews: readonly RivalCarView[];
  private readonly taped: { readonly view: RivalCarView; readonly track: GhostTrack }[] = [];

  constructor(
    readonly stage: Stage,
    readonly car: CarModel,
    setup: CarSetup,
    weather: WeatherId,
    private readonly view: SceneRenderer,
    private readonly events: SessionEvents,
    herd: Herd,
    { damage, replay, rivals, online, start, fragility = 1, change = null, compound = 'mixed' }: SessionOptions = {},
  ) {
    this.replay = replay;
    this.rivalViews = rivals?.views ?? online?.views ?? [];
    this.change = change;
    this.compound = compound;
    this.weather = new WeatherBlend(weather);
    this.damage = new Damage(fragility, damage);
    this.pace = new PaceCaller(stage.route.notes);
    this.index = stage.start;
    this.course = new Course(stage);
    view.clearMarks();
    view.setStage(stage);
    this.streamer = new Streamer(stage, {
      add: (chunk) => this.addChunk(chunk),
      remove: (chunk) => this.removeChunk(chunk),
    });
    this.streamer.loadAround(this.index, 420);
    this.vehicle = new Vehicle(RAPIER, this.world, stage, tuneFor(car.spec, setup));
    this.debris = new Debris(this.world, view);
    this.wildlife = new Wildlife(stage, this.world, view, herd);
    this.target = { position: this.pose.position, rotation: this.pose.rotation, velocity: this.velocity };
    view.setCar(car);
    view.applyWeather(this.weather.now, stage.snowy ? 1 : 0, true);
    this.applyConditions(this.weather.now);
    this.countdown = new Countdown(start?.hold);
    this.line = online?.solid ? gridPose(stage, online.place) : start?.place != null ? gridPose(stage, start.place) : stage.startPose();
    this.place(this.line);
    // Let the suspension settle before anyone looks.
    for (let i = 0; i < 240; i++) this.simulate(PHYSICS_DT, HOLD, false);
    if (damage) this.showOldDamage();
    if (replay) {
      replay.others.forEach((recorder, i) => {
        const model = this.rivalViews[i];
        if (!model) return;
        view.add(model);
        this.taped.push({ view: model, track: new GhostTrack(recorder.frames) });
      });
    } else if (online) this.rivals = new Remotes(stage, this.world, view, online.others, (i) => online.views[i] ?? new Group(), online.solid, online.clock, () => this.vehicle.body.translation());
    else if (rivals) this.rivals = new Rivals(stage, this.world, view, rivals.plans, timesAlong(stage.spec, weather, change), (i) => rivals.views[i] ?? new Group(), COUNTDOWN + (start?.hold ?? 0));
  }

  get distance(): number {
    return Math.max(0, this.index - this.stage.start);
  }

  dispose(): void {
    this.streamer.dispose();
    this.debris.dispose();
    this.wildlife.dispose();
    this.rivals?.dispose();
    for (const { view } of this.taped) this.view.remove(view);
    for (const view of this.rivalViews) view.dispose();
    this.car.dispose();
    this.world.free();
  }

  place({ x, z, heading }: Pose): void {
    this.vehicle.place(x, z, heading);
    const { body } = this.vehicle;
    this.pose.reset(body.translation(), body.rotation());
    this.pose.sample(1);
    this.velocity.set(0, 0, 0);
    this.tracker.reset();
    this.view.teleported();
  }

  /** One fixed physics step. */
  step(input: DriveInput, live: boolean, starting = false): void {
    if (live || starting) this.stepRivals();
    if (live) {
      this.time += PHYSICS_DT;
      this.driven += PHYSICS_DT;
      this.wildlife.step(PHYSICS_DT, this.index);
    }
    this.simulate(PHYSICS_DT, input, live);
    if (live && this.damage.radiator > 0) this.warmUp(input.throttle);
    if (live) this.judgeStyle();
    if (!live || this.stage.spec.endless) return;
    const { body } = this.vehicle;
    this.tape.record(this.driven, this.time, this.vehicle, input);
    this.ghost.add(this.time, body.translation(), body.rotation());
    this.rivals?.cars.forEach((car, i) => this.tape.recordOther(i, this.driven, car.pose.latest.position, car.pose.latest.rotation));
  }

  private stepRivals(): void {
    if (!this.rivals) return;
    const { route } = this.stage;
    const { x, z } = this.vehicle.body.translation();
    const heading = route.headingAt(this.index);
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const [dx, dz] = [x - route.x(this.index), z - route.z(this.index)];
    const v = this.vehicle.body.linvel();
    // `index` can be a frame old: add what was driven since.
    this.rivals.step(PHYSICS_DT, { index: this.index + dx * sin + dz * cos, across: dx * cos - dz * sin, speed: v.x * sin + v.z * cos });
  }

  /** One physics step of a replay. Returns the pedals and steering of that moment, or null at the end. */
  stepReplay(): DriveInput | null {
    const { replay, vehicle, world } = this;
    if (!replay || this.driven >= replay.length) return null;
    const before = this.driven;
    this.driven += PHYSICS_DT;
    const f = replay.at(this.driven);
    this.time = f.raceTime;
    const { body, wheels } = vehicle;
    const jumped = f.position.distanceTo(this.pose.position) > 8;
    body.setTranslation(f.position, true);
    body.setRotation(f.rotation, true);
    body.setLinvel(f.velocity, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    vehicle.speed = f.speed;
    vehicle.drivetrain.gear = f.gear;
    vehicle.drivetrain.rpm = f.rpm;
    wheels.forEach((wheel, i) => {
      const seen = f.wheels[i];
      const place = CAR.wheels[i];
      if (!seen || !place) return;
      Object.assign(wheel, seen);
      wheel.contact.set(place.x, CAR.suspension.mountY - seen.length - CAR.wheelRadius, place.z).applyQuaternion(f.rotation).add(f.position);
    });
    this.wildlife.step(PHYSICS_DT, this.index);
    world.step();
    if (jumped) {
      this.pose.reset(f.position, f.rotation);
      this.view.teleported();
    } else this.pose.push(f.position, f.rotation);
    for (const impact of replay.hits(before, this.driven)) this.strike(impact);
    this.view.recordMarks(vehicle, this.target);
    return f.drive;
  }

  /** Per-frame work that does not need the physics rate. */
  update(dt: number, alpha: number, live: boolean): void {
    this.pose.sample(alpha);
    this.velocity.copy(this.vehicle.body.linvel());
    this.debris.update();
    this.wildlife.update(live ? dt : 0);
    this.rivals?.update(alpha);
    for (const { view, track } of this.taped) view.visible = track.sample(this.driven + (alpha - 1) * PHYSICS_DT, view.position, view.quaternion);
    for (const view of this.rivalViews) {
      view.animate(dt);
      view.fade(view.position.distanceTo(this.pose.position));
    }
    this.moveAlong();
    this.streamer.update(this.index, 3);
    if (!live) return;
    if (this.stage.spec.endless) this.drawWeather(dt);
    else if (this.change && this.distance >= this.change.at * this.stage.spec.length) {
      this.weather.go(this.change.to, 14);
      this.change = null;
    }
    if (this.weather.moving) this.changeWeather(dt);
    this.gust += dt;
    const { wind } = this.weather.now;
    const blow = wind * (0.75 + 0.45 * Math.sin(this.gust * 0.7) * Math.sin(this.gust * 0.31 + 1));
    this.vehicle.wind.set(wind > 5 ? blow : 0, 0, 0);
    this.strainIn -= dt;
    if (this.strainIn <= 0) {
      this.strainIn = 0.25;
      this.react(this.damage.strain(0.25, Math.abs(this.vehicle.speed)));
    }
  }

  notesNow(talk: number): PaceNote[] {
    return this.pace.update(this.index, this.vehicle.speed, talk);
  }

  /** Seconds of silence before the next pace note. */
  get quiet(): number {
    return this.pace.quietFor(this.index, this.vehicle.speed);
  }

  /** What the car did on the course since the last call. */
  followCourse(): CourseEvent[] {
    const { x, z } = this.vehicle.body.translation();
    return this.course.update(x, z);
  }

  /** Before the go signal: true when the car has left its place, where it is then put back. */
  falseStart(): boolean {
    const { x, z } = this.vehicle.body.translation();
    if (Math.hypot(x - this.line.x, z - this.line.z) < 0.6) return false;
    this.place(this.line);
    return true;
  }

  /** Puts the car back on the road, keeping its damage. */
  recover(at = this.index): void {
    this.style.spoil();
    const pose = this.stage.recoverPose(at);
    this.place(pose);
    this.index = this.stage.progressAt(pose.x, pose.z);
    this.rivals?.makeRoom(this.index);
    this.course.reset(this.index);
  }

  get lost(): boolean {
    const { x, y, z } = this.vehicle.body.translation();
    return this.stage.road(x, z).distance > 44 || y < this.stage.terrainAt(x, z) - 6;
  }

  private simulate(dt: number, input: DriveInput, live: boolean): void {
    const { vehicle, world } = this;
    vehicle.step(dt, input);
    const before = vehicle.body.linvel();
    world.step();
    this.rivals?.settle();
    const { push, point } = vehicle.measureCollision(world, before, dt);
    const impact = live ? this.tracker.add(push, point, dt) : null;
    if (impact) {
      this.tape.hit(this.driven, impact);
      this.strike(impact);
    }
    const { body } = vehicle;
    this.pose.push(body.translation(), body.rotation());
    this.view.recordMarks(vehicle, this.target);
  }

  /** With a leaking radiator the engine loses power, and in the end its life. */
  private warmUp(throttle: number): void {
    const { damage, heat, vehicle } = this;
    const worn = heat.step(PHYSICS_DT, { throttle, speed: vehicle.speed, radiator: damage.radiator });
    vehicle.health = damage.power * heat.power;
    if (worn > 0) this.react(damage.overheat(worn));
  }

  private judgeStyle(): void {
    const { vehicle, stage } = this;
    const { x, y, z, w } = vehicle.body.rotation();
    const v = vehicle.body.linvel();
    const sideways = v.x * (1 - 2 * (y * y + z * z)) + v.y * 2 * (x * y + z * w) + v.z * 2 * (x * z - y * w);
    this.topSpeed = Math.max(this.topSpeed, vehicle.speed);
    const airborne = vehicle.wheels.every((wheel) => !wheel.grounded);
    // `index` is at most a frame old, which is close enough to tell road from field.
    const at = vehicle.body.translation();
    const onRoad = Math.hypot(at.x - stage.route.x(this.index), at.z - stage.route.z(this.index)) < stage.route.half(this.index) + 1.5;
    this.style.step(PHYSICS_DT, { forward: vehicle.speed, sideways, airborne, onRoad });
  }

  private strike(impact: Impact): void {
    const strength = Math.hypot(impact.dv.x, impact.dv.y * 0.35, impact.dv.z);
    if (strength > 1.2) {
      this.events.crash(strength);
      this.style.spoil();
    }
    const events = this.damage.apply(impact);
    this.car.dent(new Vector3().copy(impact.point), new Vector3().copy(impact.dv));
    this.react(events);
  }

  /** Bends and removes what earlier stages broke, without a sound. */
  private showOldDamage(): void {
    this.car.wear(this.damage);
    this.react([]);
  }

  private react(events: readonly DamageEvent[]): void {
    this.damage.wheels.forEach((w, i) => {
      const wheel = this.vehicle.wheels[i];
      if (!wheel) return;
      wheel.toe = w.toe;
      wheel.bent = w.attached ? w.level : 0;
      wheel.flat = w.flat;
      if (wheel.attached && !w.attached) {
        wheel.attached = false;
        this.throwPiece(this.car.releaseWheel(i));
      }
    });
    this.vehicle.health = this.damage.power * this.heat.power;
    for (const event of events) {
      if (event.endsWith(':off')) this.throwPiece(this.car.release(event.slice(0, -4) as PartId));
      if (event === 'glass') this.car.crackGlass();
    }
    if (events.length > 0) this.events.damage(events);
  }

  private throwPiece(piece: LoosePiece | null): void {
    if (!piece) return;
    this.away.copy(piece.object.position).sub(this.pose.position).setY(0).normalize().multiplyScalar(2.2);
    this.debris.drop(piece, this.vehicle.body.linvel(), this.away);
  }

  private moveAlong(): void {
    const { x, z } = this.vehicle.body.translation();
    const near = this.stage.road(x, z);
    // Ignore the other leg of a hairpin when the car cuts across.
    if (near.distance < 30 && (this.replay || Math.abs(near.index - this.index) < 120)) this.index = near.index;
  }

  /** The open world drifts from one weather to the next. */
  private drawWeather(dt: number): void {
    this.nextWeather -= dt;
    if (this.nextWeather <= 0 && !this.weather.moving) {
      const options = OPEN_WEATHERS.filter((w) => w !== this.weather.id);
      this.weather.go(options[Math.floor(Math.random() * options.length)] ?? 'sun', 14);
      this.nextWeather = 60 + Math.random() * 60;
    }
  }

  private changeWeather(dt: number): void {
    this.weather.update(dt);
    const { now } = this.weather;
    const { frozen } = this.stage.spec;
    this.stage.snowy = frozen === true || now.snow > 0.6;
    this.view.applyWeather(now, frozen ? 1 : now.snow, !this.weather.moving);
    this.applyConditions(now);
  }

  private applyConditions(w: Weather): void {
    for (const [surface, grip] of Object.entries(w.grip)) this.vehicle.conditions[surface as SurfaceId] = grip * compoundGrip(this.compound, surface as SurfaceId, w.wet);
  }

  private addChunk(chunk: Chunk): void {
    this.view.landscape.add(chunk);
    const list = chunk.type === 'tile' ? addTileColliders(this.world, chunk.data) : addSectionColliders(this.world, chunk.data);
    if (list.length > 0) this.colliders.set(chunk.key, list);
  }

  private removeChunk(chunk: Chunk): void {
    this.view.landscape.remove(chunk);
    for (const c of this.colliders.get(chunk.key) ?? []) this.world.removeCollider(c, false);
    this.colliders.delete(chunk.key);
  }
}
