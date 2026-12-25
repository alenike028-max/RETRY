import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { Object3D } from 'three/webgpu';
import { RIVAL_GROUP } from '../world/colliders';
import { RAPIER } from '../world/physicsWorld';
import type { Pose, Stage } from '../world/stage';
import { PoseBuffer } from './poseBuffer';
import type { Pass, PlayerPlace, Trouble } from './rivals';

type Vec = Readonly<{ x: number; y: number; z: number }>;
type Quat = Readonly<{ x: number; y: number; z: number; w: number }>;

/** Where a player's car is. This is all that players send each other during a race. */
export interface RemotePose {
  /** Seconds since the go signal. */
  readonly clock: number;
  readonly index: number;
  readonly position: Vec;
  readonly rotation: Quat;
  readonly velocity: Vec;
  /** Turning speed, in rad/s. */
  readonly spin: number;
}

const NUMBERS = 13;

export const packPose = ({ clock, index, position: p, rotation: q, velocity: v, spin }: RemotePose): ArrayBuffer =>
  new Float32Array([clock, index, p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, spin]).buffer;

/** Null when the message makes no sense: it comes from another computer. */
export function unpackPose(data: unknown): RemotePose | null {
  if (!(data instanceof ArrayBuffer) || data.byteLength !== NUMBERS * 4) return null;
  const n = new Float32Array(data);
  if (!n.every((v) => Number.isFinite(v) && Math.abs(v) < 1e6)) return null;
  const [clock = 0, index = 0, x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 1, vx = 0, vy = 0, vz = 0, spin = 0] = n;
  return { clock, index, position: { x, y, z }, rotation: { x: qx, y: qy, z: qz, w: qw }, velocity: { x: vx, y: vy, z: vz }, spin };
}

const ROW = 7;
const ASIDE = 1.45;

/** Place on the starting grid: two cars in each row, behind the line. */
export function gridPose(stage: Stage, place: number): Pose {
  const { x, z, heading } = stage.poseAt(stage.start - Math.floor(place / 2) * ROW);
  const across = place % 2 === 0 ? ASIDE : -ASIDE;
  return { x: x + Math.cos(heading) * across, z: z - Math.sin(heading) * across, heading };
}

/** Another player in the race. */
export interface Runner {
  readonly id: string;
  readonly name: string;
  /** Place on the grid, from 0. */
  readonly place: number;
}

const STANDS = 0.46;
/** Longest gap between messages that is filled by guessing, in seconds. */
const GUESS = 0.4;
/** Seconds without messages after which a car is taken off the road. */
const LOST = 5;
/** Metres of error that are undone at once. */
const JUMP = 7;
/** Most a car is pulled towards its real place, in m/s². Low enough that it can be pushed. */
const PULL = 30;
/** Metres between two cars at which they can touch again after one of them was moved. */
const APART = 5.5;

class RemoteCar {
  readonly pose = new PoseBuffer();
  readonly plan: { readonly name: string };
  readonly body: RAPIER_NS.RigidBody;
  index: number;
  speed = 0;
  inFront: boolean;
  private latest: RemotePose | null = null;
  private heard = 0;
  /** True while it passes through the player's car. */
  private loose = false;
  private readonly collider: RAPIER_NS.Collider;
  private readonly goal = new Vector3();
  private readonly want = new Vector3();
  private readonly at = new Quaternion();
  private readonly turn = new Quaternion();

  constructor(readonly runner: Runner, readonly view: Object3D, stage: Stage, world: RAPIER_NS.World, private readonly solid: boolean) {
    this.plan = { name: runner.name };
    this.index = stage.start - Math.floor(runner.place / 2) * ROW;
    this.inFront = false;
    const { x, z, heading } = solid ? gridPose(stage, runner.place) : stage.startPose();
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, stage.heightAt(x, z) + STANDS, z).setRotation(this.turn.setFromAxisAngle(new Vector3(0, 1, 0), heading)).setGravityScale(0).setCanSleep(false),
    );
    this.collider = world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.55, 2.02).setTranslation(0, 0.18, 0).setMass(1250).setFriction(0.2).setCollisionGroups(solid ? RIVAL_GROUP : 0), this.body);
    this.pose.reset(this.body.translation(), this.body.rotation());
  }

  get position(): Vec {
    return this.body.translation();
  }

  get stopped(): boolean {
    return false;
  }

  hear(pose: RemotePose, clock: number): void {
    // Messages can overtake each other on the way.
    if (this.latest && pose.clock < this.latest.clock) return;
    this.latest = pose;
    this.heard = clock;
    this.index = pose.index;
  }

  step(dt: number, clock: number, player: Vec | null): void {
    const { latest, body } = this;
    this.view.visible = !latest || clock - this.heard < LOST;
    if (this.loose || !this.view.visible) this.settleContact(player);
    if (!latest) return;
    const age = Math.min(Math.max(clock - latest.clock, 0), GUESS);
    const p = body.translation();
    this.goal.copy(latest.position).addScaledVector(this.want.copy(latest.velocity), age);
    this.at.copy(latest.rotation as Quaternion).premultiply(this.turn.setFromAxisAngle(this.want.set(0, 1, 0), latest.spin * age)).normalize();
    const v = body.linvel();
    this.speed = Math.hypot(v.x, v.z);
    this.goal.sub(p);
    if (this.goal.length() > JUMP) {
      this.goal.add(p);
      body.setTranslation(this.goal, true);
      body.setRotation(this.at, true);
      body.setLinvel(latest.velocity, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.pose.reset(this.goal, this.at);
      this.separate();
      return;
    }
    const moving = age < GUESS ? 1 : 0;
    this.want.copy(latest.velocity).multiplyScalar(moving).addScaledVector(this.goal, 6).sub(v);
    this.want.clampLength(0, PULL * dt).add(v);
    body.setLinvel(this.want, true);
    // The shortest turn from the present rotation to the right one.
    this.turn.copy(body.rotation() as Quaternion).invert().premultiply(this.at);
    if (this.turn.w < 0) this.turn.set(-this.turn.x, -this.turn.y, -this.turn.z, -this.turn.w);
    body.setAngvel({ x: this.turn.x * 24, y: this.turn.y * 24, z: this.turn.z * 24 }, true);
  }

  /** Lets the player's car through until the two are apart. */
  separate(): void {
    if (!this.solid) return;
    this.loose = true;
    this.collider.setCollisionGroups(0);
  }

  private settleContact(player: Vec | null): void {
    if (!this.view.visible) return this.separate();
    const p = this.body.translation();
    if (!this.solid || (player && Math.hypot(player.x - p.x, player.y - p.y, player.z - p.z) < APART)) return;
    this.loose = false;
    this.collider.setCollisionGroups(RIVAL_GROUP);
  }

  settle(): void {
    this.pose.push(this.body.translation(), this.body.rotation());
  }
}

/** The cars of the other players in a live race. Each computer decides where its own car is. */
export class Remotes {
  readonly cars: readonly RemoteCar[];
  private readonly news: Pass[] = [];
  readonly arrival = null;

  constructor(
    stage: Stage,
    private readonly world: RAPIER_NS.World,
    private readonly scene: { add(o: Object3D): void; remove(o: Object3D): void },
    others: readonly Runner[],
    viewOf: (place: number) => Object3D,
    /** Whether the cars can touch. */
    solid: boolean,
    /** Seconds since the go signal. */
    private readonly clock: () => number,
    private readonly player: () => Vec | null = () => null,
  ) {
    this.cars = others.map((runner, i) => new RemoteCar(runner, viewOf(i), stage, world, solid));
    for (const { view } of this.cars) scene.add(view);
  }

  receive(id: string, data: unknown): void {
    const pose = unpackPose(data);
    if (pose) this.cars.find((c) => c.runner.id === id)?.hear(pose, this.clock());
  }

  step(dt: number, { index }: PlayerPlace): void {
    const [clock, player] = [this.clock(), this.player()];
    for (const car of this.cars) {
      car.step(dt, clock, player);
      const gap = car.index - index;
      if (clock > 3 && Math.abs(gap) < 60 && (car.inFront ? gap < -3 : gap > 3)) {
        car.inFront = !car.inFront;
        this.news.push({ name: car.plan.name, ahead: car.inFront });
      } else if (clock <= 3) car.inFront = gap > 0;
    }
  }

  settle(): void {
    for (const car of this.cars) car.settle();
  }

  update(alpha: number): void {
    for (const { pose, view } of this.cars) {
      pose.sample(alpha);
      view.position.copy(pose.position);
      view.quaternion.copy(pose.rotation);
    }
  }

  passes(): Pass[] {
    return this.news.splice(0);
  }

  troubles(): Trouble[] {
    return [];
  }

  catching(): null {
    return null;
  }

  nearest(index: number, reach: number): { readonly name: string; readonly gap: number } | null {
    let best: { name: string; gap: number } | null = null;
    for (const car of this.cars) {
      const gap = car.index - index;
      if (car.view.visible && Math.abs(gap) < Math.min(reach, Math.abs(best?.gap ?? Infinity))) best = { name: car.plan.name, gap };
    }
    return best;
  }

  /** Place in the race of a car at this metre. */
  placeOf(index: number): number {
    return 1 + this.cars.filter((c) => c.index > index).length;
  }

  makeRoom(): void {
    for (const car of this.cars) car.separate();
  }

  dispose(): void {
    for (const car of this.cars) {
      this.scene.remove(car.view);
      this.world.removeRigidBody(car.body);
    }
  }
}
