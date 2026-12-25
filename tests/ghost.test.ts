import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeGhost, encodeGhost, GHOST_RATE, GhostRecorder, GhostTrack } from '../src/game/ghost';

const level = new Quaternion();

/** Drives along +X at 20 m/s. */
function drive(seconds: number, recorder = new GhostRecorder()): GhostRecorder {
  for (let t = 0; t <= seconds; t += 1 / 240) recorder.add(t, new Vector3(100 + t * 20, 5, -300), level);
  return recorder;
}
const at = (track: GhostTrack, time: number) => {
  const position = new Vector3();
  const rotation = new Quaternion();
  return { shown: track.sample(time, position, rotation), position, rotation };
};

describe('ghost', () => {
  it('is where the car was at the same race time', () => {
    const track = new GhostTrack(drive(10).frames);
    for (const t of [0, 1.23, 5.5, 9.7]) expect(at(track, t).position.x).toBeCloseTo(100 + t * 20, 0);
  });

  it('is gone before the start and after its finish', () => {
    const track = new GhostTrack(drive(10).frames);
    expect(at(track, -0.1).shown).toBe(false);
    expect(at(track, 12).shown).toBe(false);
  });

  it('stands still while its driver serves a time penalty', () => {
    const recorder = drive(4);
    // Put back on the road at x = 170, five seconds later on the clock.
    for (let t = 9; t < 12; t += 1 / 240) recorder.add(t, new Vector3(170 + (t - 9) * 20, 5, -300), level);
    const track = new GhostTrack(recorder.frames);
    expect(at(track, 6).position.x).toBeCloseTo(at(track, 8).position.x, 1);
    expect(at(track, 11).position.x).toBeCloseTo(210, 0);
  });

  it('jumps instead of gliding when the car is moved far', () => {
    const recorder = drive(2);
    for (let t = 2; t < 4; t += 1 / 240) recorder.add(t, new Vector3(-500, 5, -300), level);
    const track = new GhostTrack(recorder.frames);
    for (let t = 1.8; t < 2.4; t += 0.01) {
      const { x } = at(track, t).position;
      expect(x > 130 || x < -495).toBe(true);
    }
  });

  it('turns the short way round', () => {
    const recorder = new GhostRecorder();
    const up = new Vector3(0, 1, 0);
    for (let t = 0; t < 2; t += 1 / 240) {
      const q = new Quaternion().setFromAxisAngle(up, 3 + t * 0.3);
      if (Math.floor(t * 4) % 2) q.set(-q.x, -q.y, -q.z, -q.w);
      recorder.add(t, new Vector3(), q);
    }
    const track = new GhostTrack(recorder.frames);
    for (let t = 0.2; t < 1.8; t += 0.05) {
      const wanted = new Quaternion().setFromAxisAngle(up, 3 + t * 0.3);
      expect(at(track, t).rotation.angleTo(wanted)).toBeLessThan(0.05);
    }
  });

  it('survives being sent as text', () => {
    const { frames } = drive(60);
    const text = encodeGhost(frames);
    expect(text).toMatch(/^[A-Za-z0-9+/]+=*$/);
    const back = decodeGhost(text);
    expect(back?.length).toBe(frames.length);
    frames.forEach((v, i) => expect(Math.abs((back?.[i] ?? NaN) - v)).toBeLessThan(0.02));
    // Small enough to share: about 60 KB for five minutes.
    expect(text.length * 5).toBeLessThan(65_000);
    expect(frames.length / 7).toBeGreaterThan(60 * GHOST_RATE - 2);
  });

  it.each(['', 'abc', '!!!!', 'AAAA'])('refuses %j', (text) => {
    expect(decodeGhost(text)).toBeNull();
  });
});
