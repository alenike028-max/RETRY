import { existsSync, readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CARS, STOCK_SETUP, statsFor } from '../src/game/cars';
import { steeringTurn } from '../src/render/cockpit';

interface Node {
  readonly name: string;
  readonly rotation?: [number, number, number, number];
  readonly translation?: [number, number, number];
}

function nodesOf(model: string): Node[] {
  const path = `public/models/${model}`;
  if (!existsSync(path)) throw new Error(`Missing ${path}`);
  const file = readFileSync(path);
  return (JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as { nodes: Node[] }).nodes;
}

/** Everything that can turn, bend, or come off. */
const PARTS = [
  'shell', 'hood', 'door_l', 'door_r', 'wing', 'bumper_front', 'bumper_rear', 'glass', 'interior', 'steering', 'wiper_a', 'wiper_b',
  ...['fl', 'fr', 'rl', 'rr'].flatMap((c) => [`rim_${c}`, `tire_${c}`]),
];

describe('cars', () => {
  it('offers the two newest cars', () => {
    expect(CARS.map((c) => c.model)).toEqual(expect.arrayContaining(['audi.glb', 'lancia.glb']));
  });

  it('places lamps at the ends of every car', () => {
    for (const { name, lamps } of CARS) {
      expect(lamps.front.length, name).toBeGreaterThan(0);
      for (const [x, y, z] of lamps.front) expect(x > 0 && x < 0.85 && y > 0 && y < 0.6 && z > 1.6 && z < 2.2, name).toBe(true);
      const [x, y, z] = lamps.rear;
      expect(x > 0.4 && x < 0.85 && y > 0 && y < 0.7 && z < -1.5, name).toBe(true);
    }
  });

  it('gives every car its own character', () => {
    const seen = CARS.map((c) => {
      const s = statsFor(c, STOCK_SETUP);
      return [s.power, s.weight, s.braking.toFixed(2), s.handling.toFixed(2)].join('/');
    });
    expect(new Set(seen).size).toBe(CARS.length);
  });

  describe.each(CARS.flatMap((c) => (c.model ? [{ ...c, model: c.model }] : [])))('$name', ({ model, eye, hips, display }) => {
    const nodes = nodesOf(model);
    const wheel = nodes.find((n) => n.name === 'steering');
    const rest = new Quaternion(...(wheel?.rotation ?? [0, 0, 0, 1]));
    const at = new Vector3(...(wheel?.translation ?? [0, 0, 0]));

    it('has every part that moves or breaks', () => {
      expect(nodes.map((n) => n.name)).toEqual(expect.arrayContaining(PARTS));
    });

    it('has a steering wheel that turns toward the side the driver steers', () => {
      const axis = new Vector3(0, 1, 0).applyQuaternion(rest);
      expect(axis.z).toBeLessThan(-0.5);
      const top = new Vector3(0, 1, 0).projectOnPlane(axis).normalize();
      const turned = (steer: number): Vector3 =>
        top.clone().applyQuaternion(rest.clone().invert()).applyQuaternion(steeringTurn(steer, new Quaternion())).applyQuaternion(rest);
      expect(turned(-0.3).x).toBeGreaterThan(0.3);
      expect(turned(0.3).x).toBeLessThan(-0.3);
      expect(turned(-0.3).dot(axis)).toBeCloseTo(0);
    });

    it('seats the driver behind the wheel, with the display ahead of it', () => {
      expect(eye[1]).toBeGreaterThan(at.y + 0.1);
      expect(Math.abs(eye[0] - at.x)).toBeLessThan(0.05);
      expect(at.z - eye[2]).toBeGreaterThan(0.3);
      expect(at.z - eye[2]).toBeLessThan(0.55);
      expect(at.z - hips[2]).toBeGreaterThan(0.5);
      expect(at.z - hips[2]).toBeLessThan(0.75);
      expect(display?.at[2]).toBeGreaterThan(at.z);
    });
  });
});
