import { Mesh, Quaternion, Sphere, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { RimStyle } from '../src/game/cars';
import { createRim } from '../src/render/builtCar';
import { isDistant } from '../src/render/instances';
import { CameraRig, type CameraTarget } from '../src/render/cameraRig';
import { SkidTrail } from '../src/render/skidTrail';

const flatGround = { heightAt: () => 0 };
const Y = new Vector3(0, 1, 0);

function target(yaw = 0, speed = 20): CameraTarget {
  const rotation = new Quaternion().setFromAxisAngle(Y, yaw);
  return {
    position: new Vector3(0, 0.5, 0),
    rotation,
    velocity: new Vector3(0, 0, speed).applyQuaternion(rotation),
  };
}

describe('camera rig', () => {
  it('chase sits behind and above the car, looking forward', () => {
    const rig = new CameraRig(flatGround);
    rig.snap(target());
    expect(rig.position.z).toBeLessThan(-3);
    expect(rig.position.y).toBeGreaterThan(1.5);
    expect(new Vector3(0, 0, -1).applyQuaternion(rig.rotation).z).toBeGreaterThan(0.9);
  });

  it('is seated only while it follows the car from the cockpit', () => {
    const rig = new CameraRig(flatGround);
    rig.view = 'cockpit';
    rig.snap(target());
    expect(rig.seated).toBe(true);
    rig.frame(new Vector3(5, 2, 5), new Vector3(), 42);
    expect(rig.seated).toBe(false);
    rig.update(1 / 60, target());
    expect(rig.seated).toBe(true);
    rig.view = 'chase';
    expect(rig.seated).toBe(false);
  });

  it('chase swings round gradually after a sudden turn', () => {
    const rig = new CameraRig(flatGround);
    rig.snap(target());
    rig.update(1 / 60, target(Math.PI / 2));
    expect(rig.position.z).toBeLessThan(-3);
    for (let i = 0; i < 180; i++) rig.update(1 / 60, target(Math.PI / 2));
    expect(rig.position.x).toBeLessThan(-3);
  });

  it('chase does not flip when reversing', () => {
    const rig = new CameraRig(flatGround);
    rig.snap(target(0, 0));
    for (let i = 0; i < 120; i++) rig.update(1 / 60, target(0, -6));
    expect(rig.position.z).toBeLessThan(-3);
  });

  it('chase stays above rising ground', () => {
    const rig = new CameraRig({ heightAt: () => 8 });
    rig.snap(target());
    expect(rig.position.y).toBeGreaterThan(8);
  });

  it('hood is fixed to the car and rolls with it', () => {
    const rig = new CameraRig(flatGround);
    rig.cycle();
    expect(rig.view).toBe('hood');
    const t = target();
    t.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.2);
    rig.snap(t);
    expect(rig.position.distanceTo(t.position)).toBeLessThan(1.6);
    expect(new Vector3(0, 1, 0).applyQuaternion(rig.rotation).x).toBeCloseTo(-Math.sin(0.2));
  });

  it('widens the view with speed', () => {
    const rig = new CameraRig(flatGround);
    rig.snap(target(0, 0));
    const slow = rig.fov;
    rig.snap(target(0, 45));
    expect(rig.fov).toBeGreaterThan(slow + 5);
  });
});

describe('skid trail', () => {
  const at = (z: number) => new Vector3(0, 0, z);
  const side = new Vector3(1, 0, 0);

  it('joins consecutive points into one strip', () => {
    const s = new SkidTrail(8, 0.2);
    s.mark(at(0), side, 1);
    expect(s.segments).toBe(0);
    s.mark(at(1), side, 1);
    s.mark(at(2), side, 1);
    expect(s.segments).toBe(2);
    expect(s.positions.slice(12, 15)).toEqual(s.positions.slice(6, 9));
  });

  it('starts a new strip after lifting', () => {
    const s = new SkidTrail(8, 0.2);
    s.mark(at(0), side, 1);
    s.mark(at(1), side, 1);
    s.lift();
    s.mark(at(50), side, 1);
    expect(s.segments).toBe(1);
  });

  it('skips points that are too close together', () => {
    const s = new SkidTrail(8, 0.2);
    s.mark(at(0), side, 1);
    expect(s.mark(at(0.05), side, 1)).toBe(false);
  });

  it('reuses the oldest segments when full', () => {
    const s = new SkidTrail(3, 0.2);
    for (let i = 0; i <= 5; i++) s.mark(at(i), side, 1);
    expect(s.segments).toBe(3);
    expect(s.positions).toHaveLength(3 * 12);
    expect(s.positions[2]).toBe(3);
  });
});

describe('draw calls', () => {
  it('joins the pieces of a wheel that share a material', () => {
    for (const style of ['disc', 'multi', 'five'] as RimStyle[]) {
      let meshes = 0;
      createRim(style, 1).traverse((o) => { if (o instanceof Mesh) meshes++; });
      expect(meshes, style).toBeLessThanOrEqual(2);
    }
  });

  it('leaves distant ground out of the contact shadow pass', () => {
    const eye = new Vector3(0, 2, 0);
    expect(isDistant(new Sphere(new Vector3(0, 0, 60), 40), eye)).toBe(false);
    expect(isDistant(new Sphere(new Vector3(0, 0, 200), 40), eye)).toBe(true);
  });
});

describe('looking around with the mouse', () => {
  const still = (): CameraTarget => ({ position: new Vector3(0, 1, 0), rotation: new Quaternion(), velocity: new Vector3() });
  const facing = (rig: CameraRig): Vector3 => new Vector3(0, 0, -1).applyQuaternion(rig.rotation);

  it('turns the head in the cockpit: right for a drag to the right', () => {
    const rig = new CameraRig(flatGround);
    rig.view = 'cockpit';
    rig.snap(still());
    rig.glance(0.8, 0);
    rig.update(1 / 60, still());
    // +X is the left of the car.
    expect(facing(rig).x).toBeLessThan(-0.5);
    expect(rig.position.distanceTo(new Vector3().copy(rig.eye).setY(rig.eye.y + 1))).toBeLessThan(0.05);
  });

  it('circles the car from outside and keeps it in the picture', () => {
    const rig = new CameraRig(flatGround);
    rig.snap(still());
    rig.glance(Math.PI, 0);
    rig.update(1 / 60, still());
    expect(rig.position.z).toBeGreaterThan(4);
    const toCar = still().position.sub(rig.position).normalize();
    expect(facing(rig).dot(toCar)).toBeGreaterThan(0.95);
  });

  it('never looks straight up or down', () => {
    const rig = new CameraRig(flatGround);
    for (const view of ['chase', 'cockpit'] as const) {
      rig.view = view;
      for (let i = 0; i < 50; i++) rig.glance(0, 1);
      rig.update(1 / 60, still());
      expect(Math.abs(facing(rig).y)).toBeLessThan(0.95);
    }
  });

  it('stays while the button is held and returns to the road afterwards', () => {
    const rig = new CameraRig(flatGround);
    rig.snap(still());
    const before = rig.position.clone();
    rig.glance(1.5, 0.2);
    for (let i = 0; i < 180; i++) rig.update(1 / 60, still());
    expect(rig.position.distanceTo(before)).toBeGreaterThan(3);
    rig.release();
    for (let i = 0; i < 180; i++) rig.update(1 / 60, still());
    expect(rig.position.distanceTo(before)).toBeLessThan(0.05);
  });
});
