import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, rebind } from '../src/input/bindings';
import { KeyboardDriver } from '../src/input/keyboard';
import { Countdown } from '../src/game/countdown';
import { PaceCaller } from '../src/game/paceCaller';
import { formatTime } from '../src/ui/format';
import { noteText } from '../src/ui/notes';
import { WEATHER, WeatherBlend } from '../src/world/weather';
import type { PaceNote } from '../src/world/route';

describe('countdown', () => {
  it('counts 3, 2, 1, go and then releases the car', () => {
    const c = new Countdown();
    const calls: string[] = [];
    let releasedAt = 0;
    for (let t = 0; t < 7; t += 0.02) {
      const event = c.update(0.02);
      if (event !== null) calls.push(String(event));
      if (c.released && !releasedAt) releasedAt = t;
    }
    expect(calls).toEqual(['3', '2', '1', '0']);
    expect(releasedAt).toBeGreaterThan(3);
  });
});

describe('pace notes', () => {
  const notes: PaceNote[] = [
    { index: 200, kind: 'left', grade: 3, long: false, length: 30 },
    { index: 420, kind: 'jump', grade: 0, long: false, length: 20 },
  ];

  it('are called once each, earlier at higher speed', () => {
    const at = (speed: number) => {
      const c = new PaceCaller(notes);
      for (let i = 0; i < 600; i++) if (c.update(i, speed).some((n) => n.index === 200)) return i;
      return Infinity;
    };
    expect(at(40)).toBeLessThan(at(10));
    expect(at(10)).toBeLessThan(200);
    const c = new PaceCaller(notes);
    let count = 0;
    for (let i = 0; i < 600; i++) count += c.update(i, 20).length;
    expect(count).toBe(2);
  });

  it('are finished well before the bend, however long the co-driver talks', () => {
    for (const speed of [8, 20, 35]) {
      for (const talk of [1, 2.5]) {
        const c = new PaceCaller(notes);
        let i = 0;
        while (!c.update(i, speed, talk).some((n) => n.index === 200)) i++;
        expect((200 - i) / speed - talk).toBeGreaterThan(2.9);
      }
    }
  });

  it('are read together when the next bend follows at once', () => {
    const bend = (index: number): PaceNote => ({ index, kind: 'left', grade: 3, long: false, length: 30 });
    const c = new PaceCaller([bend(200), bend(260), bend(500)]);
    let i = 0;
    let due: PaceNote[] = [];
    while (due.length === 0) due = c.update(i++, 10);
    expect(due.map((n) => n.index)).toEqual([200, 260]);
  });

  it('lists what comes next with distances', () => {
    const c = new PaceCaller(notes);
    expect(c.upcoming(150, 3).map((n) => n.index - 150)).toEqual([50, 270]);
    expect(c.upcoming(300, 3)).toHaveLength(1);
  });

  it('read naturally in Italian and English', () => {
    const [bend, jump] = notes;
    if (!bend || !jump) throw new Error('missing');
    expect(noteText(bend, 'it')).toBe('sinistra 3');
    expect(noteText({ ...bend, kind: 'hairpin', grade: -1 }, 'it')).toBe('tornante destro');
    expect(noteText({ ...bend, long: true }, 'en')).toBe('left 3, long');
    expect(noteText(jump, 'it')).toContain('salto');
  });
});

describe('key bindings', () => {
  it('moves a key and frees it from its old control', () => {
    const next = rebind(DEFAULT_BINDINGS, 'throttle', 0, 'KeyR');
    expect(next.throttle[0]).toBe('KeyR');
    expect(next.reset).not.toContain('KeyR');
    expect(DEFAULT_BINDINGS.throttle[0]).toBe('KeyW');
  });

  it('are used by the keyboard driver', () => {
    const k = new KeyboardDriver();
    k.bindings = rebind(DEFAULT_BINDINGS, 'throttle', 0, 'KeyI');
    k.setKey('KeyI', true);
    for (let i = 0; i < 240; i++) k.update(1 / 240, 'arcade', 0);
    expect(k.drive.throttle).toBe(1);
  });
});

describe('weather', () => {
  it('rain and snow cut grip', () => {
    expect(WEATHER.rain.grip.asphalt).toBeLessThan(0.85);
    expect(WEATHER.sun.grip.asphalt).toBe(1);
    expect(WEATHER.snow.snow).toBe(1);
  });

  it('blends from one state to another', () => {
    const b = new WeatherBlend('sun');
    b.go('rain', 4);
    b.update(2);
    expect(b.now.rain).toBeGreaterThan(0.1);
    expect(b.now.rain).toBeLessThan(WEATHER.rain.rain);
    b.update(3);
    expect(b.now.rain).toBeCloseTo(WEATHER.rain.rain);
    expect(b.moving).toBe(false);
  });
});

describe('times', () => {
  it('show minutes, seconds and hundredths', () => {
    expect(formatTime(83.456)).toBe('1:23.45');
    expect(formatTime(5)).toBe('0:05.00');
  });
});
