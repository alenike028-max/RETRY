import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig, type CameraTarget } from '../src/render/cameraRig';
import { SkidTrail } from '../src/render/skidTrail';
import { placeTrees } from '../src/world/trees';
import { TestTrack, WORLD_HALF } from '../src/world/track';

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

describe('trees', () => {
  const track = new TestTrack();
  const trees = placeTrees(track);

  it('leaves the road and its verge clear', () => {
    const near = trees.filter((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) < WORLD_HALF);
    expect(near.length).toBeGreaterThan(1500);
    expect(Math.min(...near.map((t) => track.road(t.x, t.z).distance))).toBeGreaterThan(8);
  });

  it('is the same every time', () => {
    expect(placeTrees(track).slice(0, 50)).toEqual(trees.slice(0, 50));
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
