import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { bend, LeverHand, Wheel } from '../src/render/arms';

const deg = (a: Vector3, b: Vector3): number => (a.angleTo(b) * 180) / Math.PI;

describe('bend', () => {
  it('places the elbow so that both halves keep their length', () => {
    const shoulder = new Vector3(0.2, 0.5, -0.3);
    for (const hand of [new Vector3(0.3, 0.45, 0.1), new Vector3(0, 0.4, 0), new Vector3(0.2, 0.7, 0.05)]) {
      const elbow = bend(shoulder, hand, 0.28, 0.25, new Vector3(0.5, -1, 0), new Vector3());
      expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 4);
      expect(elbow.distanceTo(hand)).toBeCloseTo(0.25, 4);
      expect(elbow.y).toBeLessThan((shoulder.y + hand.y) / 2);
    }
  });
});

describe('Wheel', () => {
  const wheel = new Wheel(new Vector3(0.33, 0.45, 0.19), new Vector3(0, 0.35, -1).normalize(), 0.17);
  const grip = (side: 1 | -1, turn: number) => wheel.grip(side, turn, new Vector3(), new Quaternion());

  it('is held left and right, a little above the middle', () => {
    const [left, right] = [grip(1, 0), grip(-1, 0)];
    expect(left.at.x).toBeGreaterThan(0.33 + 0.14);
    expect(right.at.x).toBeLessThan(0.33 - 0.14);
    expect(left.at.y).toBeGreaterThan(0.45);
    expect(left.at.y).toBeCloseTo(right.at.y, 5);
  });

  it('turns the hands with the rim', () => {
    // Steering right: the left hand goes up and over.
    const [left, right] = [grip(1, -0.8), grip(-1, -0.8)];
    expect(left.at.y).toBeGreaterThan(grip(1, 0).at.y + 0.05);
    expect(right.at.y).toBeLessThan(grip(-1, 0).at.y - 0.05);
    for (const hand of [left, right]) expect(hand.at.distanceTo(wheel.centre)).toBeCloseTo(0.17, 4);
  });

  it('keeps the thumbs up and the backs of the hands outside', () => {
    const { turned } = grip(1, 0);
    expect(deg(new Vector3(0, 1, 0).applyQuaternion(turned), new Vector3(0, 1, 0.3))).toBeLessThan(40);
    expect(new Vector3(0, 0, 1).applyQuaternion(turned).x).toBeGreaterThan(0.6);
  });
});

describe('LeverHand', () => {
  const run = (hand: LeverHand, seconds: number, pull: number): void => {
    for (let t = 0; t < seconds; t += 1 / 60) hand.update(1 / 60, pull);
  };

  it('leaves the wheel, takes the lever, and only then pulls', () => {
    const hand = new LeverHand();
    run(hand, 0.06, 1);
    expect(hand.away).toBeGreaterThan(0.1);
    expect(hand.pulled).toBeLessThan(0.15);
    run(hand, 0.4, 1);
    expect(hand.away).toBeGreaterThan(0.97);
    expect(hand.pulled).toBeGreaterThan(0.9);
  });

  it('goes back to the wheel a moment after the release', () => {
    const hand = new LeverHand();
    run(hand, 0.6, 1);
    run(hand, 0.12, 0);
    expect(hand.pulled).toBeLessThan(0.6);
    expect(hand.away).toBeGreaterThan(0.8);
    run(hand, 1, 0);
    expect(hand.away).toBeLessThan(0.02);
    expect(hand.pulled).toBeLessThan(0.02);
  });
});
