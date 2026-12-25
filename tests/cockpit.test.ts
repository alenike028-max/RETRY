import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { dashReadout } from '../src/render/cockpit';
import { openingScene } from '../src/world/opening';
import { STAGES } from '../src/world/stages';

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
