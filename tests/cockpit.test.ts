import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { dashReadout, steeringTurn } from '../src/render/cockpit';
import { openingScene } from '../src/world/opening';
import { STAGES } from '../src/world/stages';

describe('steering wheel', () => {
  // Rest rotations of the `steering` node in each model.
  it.each([
    ['yaris', new Quaternion(0.00825671, 0.80057281, -0.59907699, 0.01103379)],
    ['i20', new Quaternion(0.07491375, -0.86442155, 0.47837043, 0.13537009)],
  ])('turns in its own plane, toward the side the driver steers (%s)', (_, rest) => {
    const inverse = rest.clone().invert();
    // The rim's topmost point, and the column axis the rim must stay square to.
    const axis = new Vector3(0, 1, 0).applyQuaternion(rest);
    const top = new Vector3(0, 1, 0).projectOnPlane(axis).normalize();
    const turned = (steer: number): Vector3 =>
      top.clone().applyQuaternion(inverse).applyQuaternion(steeringTurn(steer, new Quaternion())).applyQuaternion(rest);
    expect(turned(-0.3).x).toBeGreaterThan(0.3);
    expect(turned(0.3).x).toBeLessThan(-0.3);
    expect(turned(-0.3).dot(axis)).toBeCloseTo(0);
  });
});

describe('dashboard display', () => {
  it.each([
    [1, 0, '1', '0'],
    [3, 27.8, '3', '100'],
    [0, 5, 'N', '18'],
    [-1, -5, 'R', '18'],
  ])('shows gear %s at %s m/s', (gear, speed, label, kmh) => {
    expect(dashReadout({ gear, speed, rpm: 4000 })).toMatchObject({ gear: label, speed: kmh });
  });
});

describe('cockpit view', () => {
  it('looks slightly down, over the wheel', () => {
    const rig = new CameraRig({ heightAt: () => 0 });
    rig.view = 'cockpit';
    rig.snap({ position: new Vector3(), rotation: new Quaternion(), velocity: new Vector3() });
    const ahead = new Vector3(0, 0, -1).applyQuaternion(rig.rotation);
    expect(ahead.z).toBeGreaterThan(0.95);
    expect(ahead.y).toBeLessThan(-0.05);
  });
});

describe('opening scene', () => {
  it('is never the same as the last one', () => {
    for (const stage of STAGES) {
      for (const r of [0, 0.3, 0.6, 0.999]) {
        const next = openingScene({ stage: stage.id, weather: 'rain' }, () => r);
        expect(next.stage).not.toBe(stage.id);
        expect(next.weather).not.toBe('rain');
      }
    }
  });

  it('reaches every stage and weather, but never snow in the desert', () => {
    const seen = new Set<string>();
    let last = { stage: 'mulini', weather: 'sun' } as ReturnType<typeof openingScene>;
    for (let i = 0; i < 2000; i++) {
      last = openingScene(last, Math.random);
      seen.add(last.stage).add(last.weather);
      expect(last).not.toEqual({ stage: 'dune', weather: 'snow' });
    }
    expect(seen.size).toBe(STAGES.length + 7);
  });
});
