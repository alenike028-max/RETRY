import { Matrix4, Quaternion, Vector3 } from 'three';

export type CameraView = 'chase' | 'hood' | 'cockpit' | 'bumper';

export interface CameraTarget {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly velocity: Vector3;
}

const VIEWS: readonly CameraView[] = ['chase', 'hood', 'cockpit', 'bumper'];
const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const HALF_TURN = new Quaternion().setFromAxisAngle(UP, Math.PI);

const CHASE = { distance: 6.3, height: 1.85, lookAhead: 5, lookHeight: 0.75, clearance: 0.7 };
/** Just ahead of the windscreen, in the vehicle frame. */
const HOOD = new Vector3(0, 0.78, 0.5);
/** Drivers look a little down, at the road just ahead. */
const COCKPIT_PITCH = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.13);
const BUMPER = new Vector3(0, 0.05, 2.15);
const SHAKE_LIMIT = 0.16;
/** How far the mouse can turn the view: all around the car from outside, over the shoulder inside. */
const GLANCE = { yaw: 2.4, up: 0.55, down: 0.5, orbitUp: 0.12, orbitDown: 1.1 };
/** Seconds before the view returns to the road. */
const LINGER = 0.5;

/** Computes the camera pose. Independent of the renderer. */
export class CameraRig {
  view: CameraView = 'chase';
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  fov = 55;
  /** Driver's eye in the vehicle frame. Set for each car. */
  readonly eye = new Vector3(0.35, 0.6, -0.2);
  private free = false;
  /** View turned by hand: positive yaw to the left, positive pitch up. */
  private readonly hand = { yaw: 0, pitch: 0, held: false, idle: 0 };
  private readonly turn = new Quaternion();
  private readonly tilt = new Quaternion();
  private shake = 0;
  private time = 0;
  private yaw = 0;
  private height = 0;
  private readonly forward = new Vector3();
  private readonly look = new Vector3();
  private readonly matrix = new Matrix4();

  constructor(private readonly ground: { heightAt(x: number, z: number): number }) {}

  /** True when the picture is what the driver sees, and not a menu or replay shot. */
  get seated(): boolean {
    return this.view === 'cockpit' && !this.free;
  }

  cycle(): void {
    this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length] ?? 'chase';
  }

  /** Places the camera freely, for menus. */
  frame(position: Vector3, at: Vector3, fov: number): void {
    this.free = true;
    this.position.copy(position);
    this.rotation.setFromRotationMatrix(this.matrix.lookAt(position, at, UP));
    this.fov = fov;
  }

  /** Turns the view by hand, in radians: to the right and up. */
  glance(right: number, up: number): void {
    const { hand } = this;
    const [low, high] = this.view === 'chase' ? [-GLANCE.orbitDown, GLANCE.orbitUp] : [-GLANCE.down, GLANCE.up];
    const yaw = hand.yaw - right;
    hand.yaw = this.view === 'chase' ? Math.atan2(Math.sin(yaw), Math.cos(yaw)) : Math.min(GLANCE.yaw, Math.max(-GLANCE.yaw, yaw));
    hand.pitch = Math.min(high, Math.max(low, hand.pitch + up));
    hand.held = true;
    hand.idle = 0;
  }

  /** Lets go: the view soon returns to the road. */
  release(): void {
    this.hand.held = false;
  }

  /** Shakes the view after an impact, given its velocity change in m/s. */
  jolt(strength: number): void {
    this.shake = Math.min(SHAKE_LIMIT, this.shake + strength * 0.014);
  }

  /** Jumps straight to the target, for spawns and view changes. */
  snap(target: CameraTarget): void {
    this.hand.yaw = this.hand.pitch = 0;
    this.yaw = this.wantedYaw(target);
    this.height = target.position.y;
    this.fov = this.wantedFov(target);
    this.pose(target);
  }

  update(dt: number, target: CameraTarget): void {
    const error = this.wantedYaw(target) - this.yaw;
    this.yaw += Math.atan2(Math.sin(error), Math.cos(error)) * (1 - Math.exp(-dt * 5.5));
    // Smoothing height hides suspension chatter without lagging on climbs.
    this.height += (target.position.y - this.height) * (1 - Math.exp(-dt * 14));
    const { hand } = this;
    if (!hand.held && (hand.idle += dt) > LINGER) {
      const left = Math.exp(-dt * 5);
      hand.yaw *= left;
      hand.pitch *= left;
    }
    this.fov += (this.wantedFov(target) - this.fov) * (1 - Math.exp(-dt * 3));
    this.pose(target);
    this.time += dt;
    this.shake *= Math.exp(-dt * 5);
    if (this.shake > 0.001) {
      this.position.x += Math.sin(this.time * 71) * this.shake;
      this.position.y += Math.sin(this.time * 83 + 1) * this.shake;
    }
  }

  /** Between where the car points and where it travels, so slides stay readable. */
  private wantedYaw(target: CameraTarget): number {
    this.forward.set(0, 0, 1).applyQuaternion(target.rotation);
    const { velocity } = target;
    const along = velocity.x * this.forward.x + velocity.z * this.forward.z;
    if (along > 4) {
      const speed = Math.hypot(velocity.x, velocity.z);
      this.forward.x = this.forward.x * 0.55 + (velocity.x / speed) * 0.45;
      this.forward.z = this.forward.z * 0.55 + (velocity.z / speed) * 0.45;
    }
    return Math.atan2(this.forward.x, this.forward.z);
  }

  private wantedFov(target: CameraTarget): number {
    const base = this.view === 'chase' ? 55 : this.view === 'cockpit' ? 66 : 62;
    return base + Math.min(target.velocity.length() / 50, 1) * (this.view === 'cockpit' ? 6 : 14);
  }

  private pose(target: CameraTarget): void {
    this.free = false;
    const { hand } = this;
    if (this.view !== 'chase') {
      const seat = this.view === 'hood' ? HOOD : this.view === 'bumper' ? BUMPER : this.eye;
      this.position.copy(seat).applyQuaternion(target.rotation).add(target.position);
      this.rotation.copy(target.rotation).multiply(HALF_TURN);
      this.rotation.multiply(this.turn.setFromAxisAngle(UP, hand.yaw)).multiply(this.tilt.setFromAxisAngle(SIDE, hand.pitch));
      if (this.view === 'cockpit') this.rotation.multiply(COCKPIT_PITCH);
      return;
    }
    const x = Math.sin(this.yaw + hand.yaw);
    const z = Math.cos(this.yaw + hand.yaw);
    // Turned away from the road, the car itself becomes the subject.
    const ahead = CHASE.lookAhead * Math.max(0, Math.cos(hand.yaw)) * Math.cos(hand.pitch);
    const back = CHASE.distance * Math.cos(hand.pitch);
    this.position.set(
      target.position.x - x * back,
      this.height + CHASE.height - Math.sin(hand.pitch) * CHASE.distance,
      target.position.z - z * back,
    );
    const floor = this.ground.heightAt(this.position.x, this.position.z) + CHASE.clearance;
    this.position.y = Math.max(this.position.y, floor);
    this.look.set(
      target.position.x + x * ahead,
      this.height + CHASE.lookHeight,
      target.position.z + z * ahead,
    );
    this.rotation.setFromRotationMatrix(this.matrix.lookAt(this.position, this.look, UP));
  }
}
