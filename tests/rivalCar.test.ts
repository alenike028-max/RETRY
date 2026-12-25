import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { EARSHOT, loudnessAt, rivalEngine } from '../src/audio/rivalEngine';
import { CAR } from '../src/physics/config';
import type { Model } from '../src/render/assets';
import { hubsOf, RivalCarView, splitWheels } from '../src/render/rivalCar';

const body = (): BoxGeometry => new BoxGeometry(1.8, 0.6, 4).translate(0, 0.4, 0);
const wheel = (x: number, z: number): CylinderGeometry => new CylinderGeometry(0.32, 0.32, 0.22, 12).rotateZ(Math.PI / 2).translate(x, -0.14, z) as CylinderGeometry;
const onePiece = () => mergeGeometries([body(), ...CAR.wheels.map(({ x, z }) => wheel(x, z))]);

describe('a rival car', () => {
  it('is divided into a body and four wheels without losing a triangle', () => {
    const whole = onePiece();
    const [rest, ...wheels] = splitWheels(whole);
    expect(rest.getIndex()?.count).toBe(body().getIndex()?.count);
    expect(wheels).toHaveLength(4);
    for (const w of wheels) {
      expect(w.getIndex()?.count).toBe(wheel(0, 0).getIndex()?.count);
      // Centred on its hub, so it turns without wobbling.
      const p = w.getAttribute('position');
      const used = [...(w.getIndex()?.array ?? [])].map((v) => Math.hypot(p.getY(v), p.getZ(v)));
      expect(Math.max(...used)).toBeLessThan(0.33);
    }
  });

  it('has its hubs where its tyres are, not where ours are', () => {
    const tyres = mergeGeometries([wheel(0.84, 1.48), wheel(-0.84, 1.48), wheel(0.84, -1.32), wheel(-0.84, -1.32), wheel(0, -1.2).translate(0, 0.4, 0)]);
    const hubs = hubsOf([tyres]);
    expect(hubs.map((h) => [h.x, h.z].map((v) => +v.toFixed(2)))).toEqual([[0.84, 1.48], [-0.84, 1.48], [0.84, -1.32], [-0.84, -1.32]]);
    expect(hubs[0]?.y).toBeCloseTo(-0.14);
    expect(hubs[0]?.radius).toBeCloseTo(0.32);
    expect(hubsOf([]).map((h) => h.z)).toEqual(CAR.wheels.map((w) => w.z));
  });

  it('rolls its wheels as far as it drives', () => {
    const scene = new Group();
    scene.add(new Mesh(onePiece(), new MeshStandardMaterial()));
    const car = new RivalCarView({ scene, animations: [] } as unknown as Model);
    let angle = 0;
    const spins = (): number => {
      let x = 0;
      car.traverse((o) => (x ||= o.rotation.x));
      return x;
    };
    car.animate(0.02);
    for (let i = 0; i < 5; i++) {
      car.position.z += 0.1;
      angle += 0.1 / CAR.wheelRadius;
      car.animate(0.02);
    }
    expect(spins()).toBeCloseTo(angle, 5);
    expect(car.speed).toBeGreaterThan(1);
    // Being put somewhere else is not driving.
    car.position.z += 50;
    car.animate(0.02);
    expect(spins()).toBeCloseTo(angle, 5);
  });

  it('sounds like an engine that changes gear, and fades with distance', () => {
    expect(rivalEngine(0, 0)).toMatchObject({ throttle: 0 });
    let drops = 0;
    for (let v = 1; v < 50; v += 0.25) {
      const { rpm } = rivalEngine(v, 1);
      expect(rpm).toBeGreaterThanOrEqual(1100);
      expect(rpm).toBeLessThanOrEqual(7400);
      if (rivalEngine(v + 0.25, 1).rpm < rpm - 500) drops++;
    }
    expect(drops).toBeGreaterThanOrEqual(4);
    expect(rivalEngine(20, -5).throttle).toBe(0);
    expect(loudnessAt(5)).toBeGreaterThan(loudnessAt(40));
    expect(loudnessAt(EARSHOT)).toBe(0);
  });
});
