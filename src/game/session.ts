import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { Damage, type DamageEvent, ImpactTracker, type PartId } from '../physics/damage';
import type { SurfaceId } from '../physics/surfaces';
import { type DriveInput, Vehicle } from '../physics/vehicle';
import type { CarModel, LoosePiece } from '../render/carModel';
import type { CameraTarget } from '../render/cameraRig';
import type { SceneRenderer } from '../render/sceneRenderer';
import { addSectionColliders, addTileColliders } from '../world/colliders';
import { createWorld, PHYSICS_DT, RAPIER } from '../world/physicsWorld';
import type { PaceNote } from '../world/route';
import type { Pose, Stage } from '../world/stage';
import { type Chunk, Streamer } from '../world/streamer';
import { type Weather, WeatherBlend, type WeatherId } from '../world/weather';
import { type CarSetup, tuneFor } from './cars';
import { Countdown } from './countdown';
import { Course, type CourseEvent } from './course';
import { Debris } from './debris';
import { PaceCaller } from './paceCaller';
import { PoseBuffer } from './poseBuffer';
import { type Herd, Wildlife } from './wildlife';

export interface SessionEvents {
  crash(strength: number): void;
  damage(events: readonly DamageEvent[]): void;
}

const HOLD: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 1 };
const OPEN_WEATHERS: readonly WeatherId[] = ['sun', 'sunset', 'rain', 'snow', 'fog', 'wind', 'night'];

/** One run: a car on a stage in some weather, from the start line to the end. */
export class Session {
  readonly vehicle: Vehicle;
  readonly damage: Damage;
  readonly countdown = new Countdown();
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
  private gust = 0;
  private strainIn = 0;

  constructor(
    readonly stage: Stage,
    readonly car: CarModel,
    setup: CarSetup,
    weather: WeatherId,
    private readonly view: SceneRenderer,
    private readonly events: SessionEvents,
    herd: Herd,
  ) {
    this.weather = new WeatherBlend(weather);
    this.damage = new Damage();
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
    this.place(stage.startPose());
    // Let the suspension settle before anyone looks.
    for (let i = 0; i < 240; i++) this.simulate(PHYSICS_DT, HOLD, false);
  }

  get distance(): number {
    return Math.max(0, this.index - this.stage.start);
  }

  dispose(): void {
    this.streamer.dispose();
    this.debris.dispose();
    this.wildlife.dispose();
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
  step(input: DriveInput, live: boolean): void {
    if (live) {
      this.time += PHYSICS_DT;
      this.wildlife.step(PHYSICS_DT, this.index);
    }
    this.simulate(PHYSICS_DT, input, live);
  }

  /** Per-frame work that does not need the physics rate. */
  update(dt: number, alpha: number, live: boolean): void {
    this.pose.sample(alpha);
    this.velocity.copy(this.vehicle.body.linvel());
    this.debris.update();
    this.wildlife.update(live ? dt : 0);
    this.moveAlong();
    this.streamer.update(this.index, 3);
    if (!live) return;
    if (this.stage.spec.endless) this.changeWeather(dt);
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

  /** What the car did on the course since the last call. */
  followCourse(): CourseEvent[] {
    const { x, z } = this.vehicle.body.translation();
    return this.course.update(x, z);
  }

  /** Puts the car back on the road, keeping its damage. */
  recover(at = this.index): void {
    const pose = this.stage.recoverPose(at);
    this.place(pose);
    this.index = this.stage.progressAt(pose.x, pose.z);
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
    const { push, point } = vehicle.measureCollision(world, before, dt);
    const impact = live ? this.tracker.add(push, point, dt) : null;
    if (impact) {
      const strength = Math.hypot(impact.dv.x, impact.dv.y * 0.35, impact.dv.z);
      if (strength > 1.2) this.events.crash(strength);
      const events = this.damage.apply(impact);
      this.car.dent(new Vector3().copy(impact.point), new Vector3().copy(impact.dv));
      this.react(events);
    }
    const { body } = vehicle;
    this.pose.push(body.translation(), body.rotation());
    this.view.recordMarks(vehicle, this.target);
  }

  private react(events: readonly DamageEvent[]): void {
    this.damage.wheels.forEach((w, i) => {
      const wheel = this.vehicle.wheels[i];
      if (!wheel) return;
      wheel.toe = w.toe;
      wheel.flat = w.flat;
      if (wheel.attached && !w.attached) {
        wheel.attached = false;
        this.throwPiece(this.car.releaseWheel(i));
      }
    });
    this.vehicle.health = this.damage.power;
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
    if (near.distance < 30 && Math.abs(near.index - this.index) < 120) this.index = near.index;
  }

  /** The open world drifts from one weather to the next. */
  private changeWeather(dt: number): void {
    this.nextWeather -= dt;
    if (this.nextWeather <= 0 && !this.weather.moving) {
      const options = OPEN_WEATHERS.filter((w) => w !== this.weather.id);
      this.weather.go(options[Math.floor(Math.random() * options.length)] ?? 'sun', 14);
      this.nextWeather = 60 + Math.random() * 60;
    }
    if (!this.weather.moving) return;
    this.weather.update(dt);
    const { now } = this.weather;
    this.stage.snowy = now.snow > 0.6;
    this.view.applyWeather(now, now.snow, !this.weather.moving);
    this.applyConditions(now);
  }

  private applyConditions(w: Weather): void {
    for (const [surface, grip] of Object.entries(w.grip)) this.vehicle.conditions[surface as SurfaceId] = grip;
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
