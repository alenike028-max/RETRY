import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { ASSISTS, type Assists, type DrivingMode } from './assists';
import { CAR, GRAVITY, NOMINAL_LOAD, WHEELBASE } from './config';
import { Drivetrain } from './drivetrain';
import { SURFACES, type SurfaceId } from './surfaces';
import { evaluateTire, LOW_SPEED_REFERENCE } from './tire';

export interface Ground {
  /** Ground height, without surface micro-roughness. `y` tells the top of a bridge from below it. */
  heightAt(x: number, z: number, y?: number): number;
  surfaceAt(x: number, z: number): SurfaceId;
  waterDepthAt?(x: number, z: number): number;
}

/** Multipliers from garage upgrades, and the chassis set-up. */
export interface Tune {
  readonly power: number;
  readonly brake: number;
  readonly grip: number;
  readonly mass: number;
  readonly spring: number;
  /** Chassis set-up: metres added to the ride height. */
  readonly ride?: number;
  /** Springs, dampers, and anti-roll bars together. */
  readonly stiffness?: number;
  /** Multiplier for every gear ratio. Above 1 the gears are shorter. */
  readonly gearing?: number;
  /** Share of the braking moved from the rear axle to the front. */
  readonly balance?: number;
}

export const STOCK_TUNE: Tune = { power: 1, brake: 1, grip: 1, mass: 1, spring: 1 };

export interface DriveInput {
  /** -1 full left, 1 full right. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
}

export interface WheelState {
  /** Rotation speed in rad/s, positive when rolling forward. */
  spin: number;
  /** Accumulated rotation in radians, for rendering. */
  angle: number;
  /** Steering angle around +Y in radians, positive to the left. */
  steer: number;
  /** Distance from strut top to wheel centre. */
  length: number;
  load: number;
  grounded: boolean;
  /** Combined slip where 1 is peak grip. */
  slip: number;
  surface: SurfaceId;
  contact: Vector3;
  normal: Vector3;
  /** False once torn off: the bare hub drags on the ground. */
  attached: boolean;
  /** Punctured: less grip and more drag. */
  flat: boolean;
  /** Bent steering, added to the wheel angle. */
  toe: number;
  /** Bent suspension, 0..1: the corner sags. */
  bent: number;
}

/** Collision groups: member of group 2, touches everything except broken parts in group 4. */
const CAR_COLLISIONS = (2 << 16) | (0xffff & ~4);
/** Radius and friction of a hub scraping along without its wheel. */
const HUB_RADIUS = 0.17;
const HUB_FRICTION = 0.42;
const FLAT_GRIP = 0.6;
/** Share of its spring that a corner loses when it is bent as far as it goes. */
const SAG = 0.45;
const WATER_DRAG = 95;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const DOWN = new Vector3(0, -1, 0);

/** Deterministic small bumps, so rough surfaces shake the car the same way every time. */
function roughnessAt(x: number, z: number): number {
  return (
    0.5 * Math.sin(x * 3.1 + Math.sin(z * 1.7)) * Math.sin(z * 2.7) +
    0.5 * Math.sin(x * 1.3 - z * 4.3 + 2 * Math.sin(x * 0.7))
  );
}

/**
 * Custom vehicle model. Rapier integrates the chassis and resolves collisions;
 * suspension, tyres, and drivetrain are computed here every fixed step.
 */
export class Vehicle {
  readonly body: RAPIER.RigidBody;
  readonly drivetrain: Drivetrain;
  readonly wheels: WheelState[];
  mode: DrivingMode = 'simcade';
  automatic = true;
  /** Signed forward speed in m/s. */
  speed = 0;
  /** Angle between heading and travel direction, in radians. Positive when sliding left. */
  slideAngle = 0;
  /** Weather grip multiplier for each surface. */
  readonly conditions: Record<SurfaceId, number> = { asphalt: 1, gravel: 1, mud: 1, snow: 1, grass: 1, sand: 1, water: 1 };
  /** Engine power left after damage, 0..1. */
  health = 1;
  /** Wind velocity in m/s. */
  readonly wind = new Vector3();

  private readonly collider: RAPIER.Collider;
  private readonly mass: number;
  /** The torque curve is so flat that shorter gears alone would gain nothing, so they also lose less on the way. */
  private readonly pull: number;
  /** Distance from strut top to wheel centre at full droop. */
  private readonly droop: number;
  private readonly acceleration = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly impact = { push: new Vector3(), point: new Vector3() };
  private readonly ground: Ground;
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly velocity = new Vector3();
  private readonly angular = new Vector3();
  private readonly up = new Vector3();
  private readonly forward = new Vector3();
  private readonly left = new Vector3();
  private readonly force = new Vector3();
  private readonly torque = new Vector3();
  private readonly tmp = new Vector3();
  private readonly arm = new Vector3();
  private readonly pointVel = new Vector3();
  private readonly mount = new Vector3();
  private readonly dirLong = new Vector3();
  private readonly dirLat = new Vector3();
  private readonly wheelForce = new Vector3();
  private readonly compression = [0, 0, 0, 0];

  constructor(rapier: typeof RAPIER, world: RAPIER.World, ground: Ground, private readonly tune: Tune = STOCK_TUNE) {
    this.ground = ground;
    this.mass = CAR.mass * tune.mass;
    this.drivetrain = new Drivetrain(tune.gearing);
    this.pull = (tune.gearing ?? 1) ** 0.8;
    this.droop = CAR.suspension.restLength + (tune.ride ?? 0);
    const { hx, hy, hz, y } = CAR.collider;
    this.body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setAdditionalMassProperties(this.mass, { x: 0, y: 0, z: 0 }, CAR.inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setCanSleep(false)
        .setCcdEnabled(true),
    );
    this.collider = world.createCollider(
      rapier.ColliderDesc.roundCuboid(hx - 0.1, hy - 0.1, hz - 0.1, 0.1)
        .setTranslation(0, y, 0)
        .setDensity(0)
        .setCollisionGroups(CAR_COLLISIONS)
        .setFriction(0.3)
        .setRestitution(0.1),
      this.body,
    );
    this.wheels = CAR.wheels.map(() => ({
      spin: 0,
      angle: 0,
      steer: 0,
      length: CAR.suspension.restLength,
      load: 0,
      grounded: false,
      slip: 0,
      surface: 'asphalt' as SurfaceId,
      contact: new Vector3(),
      normal: new Vector3(0, 1, 0),
      attached: true,
      flat: false,
      toe: 0,
      bent: 0,
    }));
  }

  /** Places the car upright on the ground, at rest. Heading is the yaw around +Y. */
  place(x: number, z: number, heading: number): void {
    const n = this.groundNormal(x, z, new Vector3());
    const q = new Quaternion()
      .setFromUnitVectors(new Vector3(0, 1, 0), n)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading));
    const height = this.droop - 0.09 + CAR.wheelRadius - CAR.suspension.mountY;
    const y = this.ground.heightAt(x, z) + height;
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(q, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.drivetrain.reset();
    for (const wheel of this.wheels) {
      wheel.spin = 0;
      wheel.steer = 0;
      wheel.slip = 0;
    }
    this.speed = 0;
    this.slideAngle = 0;
  }

  /** Computes and applies all vehicle forces. Call once before each world step. */
  step(dt: number, input: DriveInput): void {
    const assists = ASSISTS[this.mode];
    this.readBody();
    const { throttle, brake } = this.selectGear(input);
    this.updateSteering(input.steer, assists);

    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
    this.updateSuspension();
    this.updateWheels(dt, throttle, brake, input.handbrake, assists);
    this.applyAero();
    this.applyStability(input.steer, assists);
    if (input.handbrake < 0.3) this.straighten(assists);

    this.body.resetForces(true);
    this.body.resetTorques(true);
    this.body.addForce(this.force, true);
    this.body.addTorque(this.torque, true);
    this.acceleration.copy(this.force).divideScalar(this.mass);
    this.acceleration.y -= GRAVITY;
  }

  /**
   * Velocity change caused by collisions in the last world step, and where it happened,
   * both in the vehicle frame. `before` is the velocity ahead of that step. Reused object.
   */
  measureCollision(
    world: RAPIER.World,
    before: Readonly<{ x: number; y: number; z: number }>,
    dt: number,
  ): { push: Vector3; point: Vector3 } {
    const { push, point } = this.impact;
    const after = this.body.linvel();
    push
      .set(after.x - before.x, after.y - before.y, after.z - before.z)
      .addScaledVector(this.acceleration, -dt);
    point.set(0, 0, 0);
    if (push.lengthSq() < 9e-4) return this.impact;
    this.inverse.copy(this.body.rotation() as Quaternion).invert();
    push.applyQuaternion(this.inverse);
    let deepest = 0;
    let contacts = 0;
    world.contactPairsWith(this.collider, (other) => {
      world.contactPair(this.collider, other, (manifold, flipped) => {
        for (let i = 0; i < manifold.numContacts(); i++) {
          const local = flipped ? manifold.localContactPoint2(i) : manifold.localContactPoint1(i);
          const weight = manifold.contactImpulse(i);
          if (!local || weight <= 0) continue;
          point.x += local.x * weight;
          point.y += local.y * weight;
          point.z += local.z * weight;
          deepest += weight;
          contacts++;
        }
      });
    });
    if (contacts > 0) point.divideScalar(deepest);
    point.y += CAR.collider.y;
    // Without contact data, assume the side facing the push was struck.
    if (contacts === 0) point.set(-Math.sign(push.x) * CAR.collider.hx * Math.min(1, Math.abs(push.x)), 0, push.z < 0 ? 1.9 : -1.9);
    return this.impact;
  }

  private readBody(): void {
    this.position.copy(this.body.translation());
    this.rotation.copy(this.body.rotation() as Quaternion);
    this.velocity.copy(this.body.linvel());
    this.angular.copy(this.body.angvel());
    this.up.set(0, 1, 0).applyQuaternion(this.rotation);
    this.forward.set(0, 0, 1).applyQuaternion(this.rotation);
    this.left.set(1, 0, 0).applyQuaternion(this.rotation);
    this.speed = this.velocity.dot(this.forward);
    const lateral = this.velocity.dot(this.left);
    this.slideAngle = this.velocity.length() > 2 ? Math.atan2(lateral, Math.abs(this.speed)) : 0;
  }

  /** In automatic mode the brake doubles as reverse once stopped. */
  private selectGear(input: DriveInput): { throttle: number; brake: number } {
    const box = this.drivetrain;
    let { throttle, brake } = input;
    if (this.automatic) {
      if (box.gear >= 0 && brake > 0.1 && throttle < 0.1 && this.speed < 0.6) box.shiftTo(-1);
      else if (box.gear <= 0 && throttle > 0.1 && this.speed > -0.6) box.shiftTo(1);
      if (box.gear < 0) [throttle, brake] = [brake, throttle];
      box.autoShift(this.speed, throttle);
    }
    return { throttle, brake };
  }

  private updateSteering(steer: number, assists: Assists): void {
    const speed = Math.abs(this.speed);
    const surface = SURFACES[this.wheels[0]?.surface ?? 'asphalt'];
    // Lock shrinks with speed toward the slip angle where the front tyres peak.
    const lockAtSpeed = Math.min(CAR.maxSteer, surface.slipPeakLat * 1.35);
    const lock = lockAtSpeed + (CAR.maxSteer - lockAtSpeed) * Math.exp(-speed / 13);

    let follow = 0;
    if (this.speed > 3) {
      const yawRate = this.angular.dot(this.up);
      const lateral = this.velocity.dot(this.left) + yawRate * (WHEELBASE / 2);
      follow = Math.atan2(lateral, this.speed) * assists.counterSteer * clamp((this.speed - 3) / 6, 0, 1);
    }
    const angle = clamp(-steer * lock + follow, -CAR.maxSteer, CAR.maxSteer);
    CAR.wheels.forEach((config, i) => {
      const wheel = this.wheels[i];
      if (wheel) wheel.steer = (config.front ? angle : 0) + wheel.toe;
    });
  }

  private updateSuspension(): void {
    const s = CAR.suspension;
    CAR.wheels.forEach((config, i) => {
      const wheel = this.wheels[i];
      if (!wheel) return;
      this.mount.set(config.x, s.mountY, config.z).applyQuaternion(this.rotation).add(this.position);

      const radius = wheel.attached ? CAR.wheelRadius : HUB_RADIUS;
      // March the strut to the ground. Two refinements suffice on smooth terrain.
      let reach = this.droop + radius;
      const maxReach = reach;
      const contact = wheel.contact;
      const drop = Math.max(this.up.y, 0.2);
      for (let k = 0; k < 3; k++) {
        contact.copy(this.mount).addScaledVector(this.up, -reach);
        reach += (contact.y - this.surfaceHeight(contact.x, contact.z, this.mount.y)) / drop;
        if (reach > maxReach + 0.5) break;
      }
      wheel.grounded = this.up.y > 0.2 && reach < maxReach && reach > -0.5;
      wheel.surface = this.ground.surfaceAt(contact.x, contact.z);
      if (!wheel.grounded) {
        wheel.length = this.droop;
        wheel.load = 0;
        this.compression[i] = 0;
        return;
      }
      contact.copy(this.mount).addScaledVector(this.up, -reach);
      this.groundNormal(contact.x, contact.z, wheel.normal, this.mount.y);
      this.compression[i] = maxReach - reach;
      wheel.length = Math.max(this.droop - s.travel, reach - radius);
    });

    const stiff = this.tune.stiffness ?? 1;
    const spring = s.spring * this.tune.spring * stiff;
    CAR.wheels.forEach((_, i) => {
      const wheel = this.wheels[i];
      if (!wheel?.grounded) return;
      const x = this.compression[i] ?? 0;
      const opposite = this.compression[i ^ 1] ?? 0;
      this.velocityAt(wheel.contact, this.pointVel);
      const rate = -this.pointVel.dot(wheel.normal) / Math.max(this.up.dot(wheel.normal), 0.3);
      const damper = (rate > 0 ? s.damperBump : s.damperRebound) * Math.sqrt(stiff);
      const bump = Math.max(0, x - s.travel) * s.bumpStop;
      const load = spring * (1 - SAG * wheel.bent) * x + damper * clamp(rate, -4, 4) + s.antiRoll * stiff * (x - opposite) + bump;
      wheel.load = clamp(load, 0, NOMINAL_LOAD * 9);
    });
  }

  private updateWheels(dt: number, throttle: number, brake: number, handbrake: number, assists: Assists): void {
    const clutchOpen = handbrake > 0.3;
    const spins = this.wheels.map((w) => w.spin);
    const mean = spins.reduce((a, b) => a + b, 0) / 4;
    const driveTorque = (this.drivetrain.update(dt, throttle, mean, clutchOpen) * this.tune.power * this.pull * this.health) / 4;
    const inertia = CAR.wheelInertia + this.drivetrain.reflectedInertia(clutchOpen);
    const frontMean = ((spins[0] ?? 0) + (spins[1] ?? 0)) / 2;
    const rearMean = ((spins[2] ?? 0) + (spins[3] ?? 0)) / 2;
    const { diff, brakes, wheelRadius: radius } = CAR;
    const shift = (this.tune.balance ?? 0) * (brakes.front + brakes.rear);
    const centre = clutchOpen ? 0 : clamp((rearMean - frontMean) * diff.centre, -diff.centreMax, diff.centreMax) / 2;

    CAR.wheels.forEach((config, i) => {
      const wheel = this.wheels[i];
      if (!wheel) return;
      if (!wheel.attached) {
        this.dragHub(wheel);
        return;
      }
      const surface = SURFACES[wheel.surface];

      let velLong = 0;
      let velLat = 0;
      if (wheel.grounded) {
        this.velocityAt(wheel.contact, this.pointVel);
        this.dirLong
          .copy(this.forward)
          .multiplyScalar(Math.cos(wheel.steer))
          .addScaledVector(this.left, Math.sin(wheel.steer))
          .projectOnPlane(wheel.normal)
          .normalize();
        this.dirLat.crossVectors(wheel.normal, this.dirLong);
        velLong = this.pointVel.dot(this.dirLong);
        velLat = this.pointVel.dot(this.dirLat);
      }
      const grip = assists.grip * this.tune.grip * this.conditions[wheel.surface] * (wheel.flat ? FLAT_GRIP : 1);
      const tire = evaluateTire(surface, grip, wheel.load, NOMINAL_LOAD, velLong, velLat, wheel.spin * radius);
      const holdTorque = tire.limit * radius;

      let drive = driveTorque;
      if (assists.tractionControl > 0 && wheel.grounded) {
        const busy = Math.min(1, Math.abs(velLat) / Math.max(Math.abs(velLong), LOW_SPEED_REFERENCE) / surface.slipPeakLat);
        const cap = holdTorque * (1.9 - assists.tractionControl) * (1 - assists.cornering * busy);
        drive = clamp(drive, -cap, cap);
      }
      const other = spins[i ^ 1] ?? 0;
      drive += clamp((other - wheel.spin) * diff.axle, -diff.axleMax, diff.axleMax);
      drive += config.front ? centre : -centre;

      let brakeTorque = brake * (config.front ? brakes.front + shift : brakes.rear - shift) * this.tune.brake;
      if (assists.abs > 0 && wheel.grounded && Math.abs(velLong) > 2) {
        const cap = holdTorque * 0.96;
        brakeTorque = Math.min(brakeTorque, cap + (brakeTorque - cap) * (1 - assists.abs));
      }
      if (!config.front) brakeTorque += handbrake * brakes.handbrake;
      brakeTorque += (surface.rolling + (wheel.flat ? 0.06 : 0)) * wheel.load * radius;

      // Implicit solve for wheel speed against the tyre's secant stiffness.
      const effective = inertia + dt * radius * radius * tire.stiffnessLong;
      let spin = (inertia * wheel.spin + dt * drive + dt * radius * tire.stiffnessLong * velLong) / effective;
      const brakeDelta = (dt * brakeTorque) / effective;
      spin = Math.abs(spin) <= brakeDelta ? 0 : spin - Math.sign(spin) * brakeDelta;
      wheel.spin = clamp(spin, -260, 260);
      wheel.angle = (wheel.angle + wheel.spin * dt) % (Math.PI * 2);
      wheel.slip = wheel.grounded ? tire.rho : 0;
      if (!wheel.grounded) return;

      let forceLong = tire.stiffnessLong * (wheel.spin * radius - velLong);
      let forceLat = -tire.stiffnessLat * velLat;
      const total = Math.hypot(forceLong, forceLat);
      if (total > tire.limit) {
        forceLong *= tire.limit / total;
        forceLat *= tire.limit / total;
      }
      this.wheelForce
        .copy(wheel.normal)
        .multiplyScalar(wheel.load)
        .addScaledVector(this.dirLong, forceLong)
        .addScaledVector(this.dirLat, forceLat);
      if (wheel.surface === 'water') {
        const depth = this.ground.waterDepthAt?.(wheel.contact.x, wheel.contact.z) ?? 0;
        this.wheelForce.addScaledVector(this.pointVel, -WATER_DRAG * Math.min(depth, 1));
      }
      this.addForceAt(this.wheelForce, wheel.contact);
    });
  }

  /** A hub without its wheel ploughs the ground and pulls the car to that side. */
  private dragHub(wheel: WheelState): void {
    wheel.spin = 0;
    wheel.slip = 0;
    if (!wheel.grounded) return;
    this.velocityAt(wheel.contact, this.pointVel);
    this.pointVel.projectOnPlane(wheel.normal);
    const speed = this.pointVel.length();
    this.wheelForce
      .copy(wheel.normal)
      .multiplyScalar(wheel.load)
      .addScaledVector(this.pointVel, (-HUB_FRICTION * wheel.load) / Math.max(speed, 0.6));
    this.addForceAt(this.wheelForce, wheel.contact);
  }

  private applyAero(): void {
    const speed = this.velocity.length();
    this.force.addScaledVector(this.velocity, -CAR.aero.drag * speed);
    // Side area is about three times the frontal area, so crosswinds are felt.
    const cross = this.wind.dot(this.left) - this.velocity.dot(this.left);
    if (this.wind.lengthSq() > 0) this.force.addScaledVector(this.left, 1.6 * cross * Math.abs(cross));
    this.force.addScaledVector(this.up, -CAR.aero.lift * this.speed * this.speed);
    // Air damping keeps jumps controllable without affecting grounded handling.
    if (this.wheels.every((w) => !w.grounded)) this.torque.addScaledVector(this.angular, -700);
  }

  /** Nudges yaw rate toward what the driver is asking for. */
  private applyStability(steer: number, assists: Assists): void {
    if (assists.stability === 0 || Math.abs(this.speed) < LOW_SPEED_REFERENCE) return;
    const grounded = this.wheels.filter((w) => w.grounded).length;
    if (grounded < 3) return;
    const surface = SURFACES[this.wheels[0]?.surface ?? 'asphalt'];
    const grip = (surface.mu * assists.grip * GRAVITY) / Math.max(Math.abs(this.speed), 6);
    const target = -steer * grip * Math.sign(this.speed);
    const yawRate = this.angular.dot(this.up);
    const excess = yawRate - clamp(yawRate, Math.min(target, 0) - 0.15, Math.max(target, 0) + 0.15);
    this.torque.addScaledVector(this.up, -excess * CAR.inertia.y * 6 * assists.stability);
  }

  /** Pulls the nose back towards the direction of travel once the slide is wider than the mode allows. */
  private straighten({ slide, straighten }: Assists): void {
    const over = Math.abs(this.slideAngle) - slide;
    if (over <= 0 || this.speed < LOW_SPEED_REFERENCE || !this.wheels.some((w) => w.grounded)) return;
    const side = Math.sign(this.slideAngle);
    const growing = Math.max(0, -this.angular.dot(this.up) * side);
    this.torque.addScaledVector(this.up, side * CAR.inertia.y * straighten * Math.min(14, over * 55 + growing * 6));
  }

  private surfaceHeight(x: number, z: number, y: number): number {
    const { roughness } = SURFACES[this.ground.surfaceAt(x, z)];
    return this.ground.heightAt(x, z, y) + roughness * roughnessAt(x, z);
  }

  private groundNormal(x: number, z: number, out: Vector3, y?: number): Vector3 {
    const e = 0.25;
    const dx = this.ground.heightAt(x + e, z, y) - this.ground.heightAt(x - e, z, y);
    const dz = this.ground.heightAt(x, z + e, y) - this.ground.heightAt(x, z - e, y);
    return out.set(-dx, 2 * e, -dz).normalize();
  }

  private velocityAt(point: Vector3, out: Vector3): Vector3 {
    this.arm.subVectors(point, this.position);
    return out.crossVectors(this.angular, this.arm).add(this.velocity);
  }

  private addForceAt(force: Vector3, point: Vector3): void {
    this.force.add(force);
    this.arm.subVectors(point, this.position);
    this.torque.add(this.tmp.crossVectors(this.arm, force));
  }

  /** True when the car lies on its side or roof. */
  get overturned(): boolean {
    return this.up.dot(DOWN) > -0.25;
  }
}
