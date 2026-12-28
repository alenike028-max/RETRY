import { beforeAll, describe, expect, it } from 'vitest';
import { applyDeadzone, DEFAULT_PAD_SETTINGS, type PadLike, PadReader } from '../src/input/gamepad';
import { KeyboardDriver } from '../src/input/keyboard';
import { mergeDrive } from '../src/input/merge';
import { initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { flat, IDLE, makeCar } from './helpers';

beforeAll(initPhysics);

function hold(driver: KeyboardDriver, seconds: number, speed = 0) {
  for (let i = 0; i < Math.round(seconds / PHYSICS_DT); i++) driver.update(PHYSICS_DT, 'simcade', speed);
}

describe('keyboard driver', () => {
  it('reaches full lock when held and centres when released', () => {
    const k = new KeyboardDriver();
    k.setKey('KeyD', true);
    hold(k, 1);
    expect(k.drive.steer).toBeCloseTo(1);
    k.setKey('KeyD', false);
    hold(k, 0.5);
    expect(k.drive.steer).toBe(0);
  });

  it.each(['arcade', 'simcade'] as const)('is gentle at high speed in %s, and still reaches full lock', (mode) => {
    const after = (speed: number, press: number, release = 0) => {
      const k = new KeyboardDriver();
      k.setKey('ArrowRight', true);
      for (let t = 0; t < press; t++) k.update(0.01, mode, speed);
      k.setKey('ArrowRight', false);
      for (let t = 0; t < release; t++) k.update(0.01, mode, speed);
      return k.drive.steer;
    };
    // A short tap makes a small correction, and letting go does not snap the wheel straight.
    expect(after(42, 10)).toBeLessThan(0.17);
    expect(after(42, 60, 8)).toBeGreaterThan(0.35);
    expect(after(42, 45)).toBeGreaterThan(0.95);
    // In slow corners nothing changes.
    expect(after(8, 10)).toBeGreaterThan(0.3);
    expect(after(8, 60, 13)).toBe(0);
  });

  it('catches a slide at full speed: the opposite key is not softened', () => {
    const k = new KeyboardDriver();
    k.setKey('ArrowRight', true);
    for (let t = 0; t < 60; t++) k.update(0.01, 'simcade', 42);
    k.setKey('ArrowRight', false);
    k.setKey('ArrowLeft', true);
    for (let t = 0; t < 14; t++) k.update(0.01, 'simcade', 42);
    expect(k.drive.steer).toBeLessThanOrEqual(0);
  });

  it('steers more slowly at speed', () => {
    const slow = new KeyboardDriver();
    const fast = new KeyboardDriver();
    for (const k of [slow, fast]) k.setKey('ArrowLeft', true);
    hold(slow, 0.2, 0);
    hold(fast, 0.2, 40);
    expect(slow.drive.steer).toBeLessThan(fast.drive.steer);
    expect(fast.drive.steer).toBeLessThan(0);
  });

  it('cancels opposite keys and releases everything when focus is lost', () => {
    const k = new KeyboardDriver();
    k.setKey('KeyA', true);
    k.setKey('KeyD', true);
    k.setKey('KeyW', true);
    hold(k, 0.5);
    expect(k.drive.steer).toBe(0);
    expect(k.drive.throttle).toBe(1);
    k.releaseAll();
    hold(k, 0.5);
    expect(k.drive).toEqual(IDLE);
  });

  it('ignores keys it does not use', () => {
    const k = new KeyboardDriver();
    expect(k.setKey('KeyZ', true)).toBe(false);
    expect(k.setKey('Space', true)).toBe(true);
  });

  it.each(['arcade', 'simcade'] as const)('answers quickly at rally speed in %s, both turning in and changing side', (mode) => {
    const k = new KeyboardDriver();
    const turn = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / PHYSICS_DT); i++) k.update(PHYSICS_DT, mode, 25);
    };
    k.setKey('KeyD', true);
    turn(0.25);
    expect(k.drive.steer).toBeGreaterThan(0.6);
    turn(0.15);
    expect(k.drive.steer).toBeGreaterThan(0.95);
    k.setKey('KeyD', false);
    k.setKey('KeyA', true);
    turn(0.4);
    expect(k.drive.steer).toBeLessThan(-0.6);
  });

  it('a 100 ms key tap in arcade corrects the line instead of changing lane', () => {
    const { car, run } = makeCar(flat('asphalt'));
    const k = new KeyboardDriver();
    car.mode = 'arcade';
    k.setKey('KeyW', true);
    const drive = () => {
      k.update(PHYSICS_DT, 'arcade', car.speed);
      return k.drive;
    };
    run(4, drive);
    const x = car.body.translation().x;
    k.setKey('KeyD', true);
    run(0.1, drive);
    k.setKey('KeyD', false);
    run(0.7, drive);
    const moved = x - car.body.translation().x;
    expect(moved).toBeGreaterThan(0.01);
    expect(moved).toBeLessThan(1.5);
  });
});

function pad(axes: number[], pressed: Record<number, number> = {}, mapping = 'standard'): PadLike {
  return {
    axes,
    mapping,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (pressed[i] ?? 0) > 0.5, value: pressed[i] ?? 0 })),
  };
}

describe('gamepad', () => {
  it('removes drift inside the deadzone and still reaches full range', () => {
    expect(applyDeadzone(0.1, 0.12)).toBe(0);
    expect(applyDeadzone(-0.1, 0.12)).toBe(0);
    expect(applyDeadzone(1, 0.12)).toBe(1);
    expect(applyDeadzone(-1, 0.12)).toBe(-1);
    expect(applyDeadzone(0.13, 0.12)).toBeLessThan(0.03);
  });

  it('maps triggers, stick and face button to driving input', () => {
    const { drive } = new PadReader().read(pad([-1, 0], { 7: 0.8, 6: 0.3, 0: 1 }), DEFAULT_PAD_SETTINGS);
    expect(drive).toEqual({ steer: -1, throttle: 0.8, brake: 0.3, handbrake: 1 });
  });

  it('scales steering with sensitivity without passing full lock', () => {
    const at = (sensitivity: number, x: number) =>
      new PadReader().read(pad([x, 0]), { ...DEFAULT_PAD_SETTINGS, sensitivity }).drive.steer;
    expect(at(1.5, 0.5)).toBeGreaterThan(at(1, 0.5));
    expect(at(1.5, 1)).toBe(1);
  });

  it('reports a button action once per press', () => {
    const reader = new PadReader();
    expect(reader.read(pad([0, 0], { 5: 1 }), DEFAULT_PAD_SETTINGS).actions).toEqual(['shiftUp']);
    expect(reader.read(pad([0, 0], { 5: 1 }), DEFAULT_PAD_SETTINGS).actions).toEqual([]);
    reader.read(pad([0, 0]), DEFAULT_PAD_SETTINGS);
    expect(reader.read(pad([0, 0], { 5: 1 }), DEFAULT_PAD_SETTINGS).actions).toEqual(['shiftUp']);
  });

  it('ignores pads with an unknown layout', () => {
    expect(new PadReader().read(pad([1, 1], { 7: 1 }, ''), DEFAULT_PAD_SETTINGS).drive).toEqual(IDLE);
  });
});

describe('merged input', () => {
  it('takes the stronger request from each device', () => {
    const merged = mergeDrive(
      { steer: 0.2, throttle: 1, brake: 0, handbrake: 0 },
      { steer: -0.6, throttle: 0.4, brake: 0.5, handbrake: 0 },
    );
    expect(merged).toEqual({ steer: -0.6, throttle: 1, brake: 0.5, handbrake: 0 });
  });
});
