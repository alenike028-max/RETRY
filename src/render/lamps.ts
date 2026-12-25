import { cameraPosition, color, exp, float, mix, modelWorldMatrix, positionGeometry, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { AdditiveBlending, Group, type Node, type Object3D, Quaternion, Sprite, SpriteNodeMaterial, Vector3 } from 'three/webgpu';
import type { LampPlaces, Point } from '../game/cars';
import { ENV } from './environment';

/** Side lights that stay on whenever the car is running. */
const RUNNING = 0.2;

/** Lit lenses, their glare towards the viewer, and the light they throw on the bodywork around them. */
export class Lamps {
  readonly root = new Group();
  /** 0 off, 1 full beams. */
  readonly head = uniform(0);
  readonly brake = uniform(0);
  /** Left and right headlight, 0 when broken. */
  private readonly alive = [uniform(1), uniform(1)] as const;
  private readonly ahead = uniform(new Vector3(0, 0, 1));
  private readonly turn = new Quaternion();

  constructor(private readonly at: LampPlaces) {
    [1, -1].forEach((side, i) => {
      const alive = this.alive[i] ?? uniform(1);
      for (const [x, y, z] of at.front) this.flare([x * side, y, z + 0.07], at.size, '#e6eeff', 1, this.head.mul(alive));
      const [x, y, z] = at.rear;
      this.flare([x * side, y, z - 0.08], 0.8, '#ff2a12', -1, this.brake.mul(0.6).add(this.head.mul(0.14)));
    });
  }

  /** `working` is the left and the right headlight. */
  update(on: boolean, braking: boolean, working: readonly boolean[], car: Object3D): void {
    this.head.value = on ? 1 : RUNNING;
    this.brake.value = braking ? 1 : 0;
    this.alive.forEach((alive, i) => (alive.value = working[i] === false ? 0 : 1));
    this.ahead.value.set(0, 0, 1).applyQuaternion(car.getWorldQuaternion(this.turn));
  }

  off(): void {
    this.head.value = this.brake.value = 0;
  }

  /** Bulbs behind the front lenses. */
  bulbs(): Node<'float'> {
    return this.near(this.at.front, 0.038).mul(9).add(this.near(this.at.front, 0.1).mul(0.9)).mul(this.head).mul(this.side());
  }

  /** Light caught by the panels around the lamps, to be multiplied by their colour. */
  spill(): Node<'vec3'> {
    const z = positionGeometry.z;
    const front = this.near(this.at.front, 0.2).mul(this.head).mul(this.side()).mul(0.55).mul(smoothstep(1, 1.4, z));
    const rear = this.near([this.at.rear], 0.22).mul(this.brake.mul(0.4).add(this.head.mul(0.07)));
    return color('#e6eeff').mul(front).add(color('#ff2a12').mul(rear)).mul(ENV.night.mul(0.75).add(0.25));
  }

  /** 0 on the side whose headlight is broken. */
  private side(): Node<'float'> {
    return mix(this.alive[1], this.alive[0], step(0, positionGeometry.x));
  }

  /** 1 at the given places, on both sides of the car, fading over `reach` metres. */
  private near(places: readonly Point[], reach: number): Node<'float'> {
    const p = vec3(positionGeometry.x.abs(), positionGeometry.y, positionGeometry.z);
    return places.reduce<Node<'float'>>((sum, at) => {
      const d = p.sub(vec3(...at)).length().div(reach);
      return sum.add(exp(d.mul(d).negate()));
    }, float(0));
  }

  private flare(at: Point, size: number, tint: string, facing: 1 | -1, power: Node<'float'>): void {
    const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    const here = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
    const seen = smoothstep(0, 0.95, cameraPosition.sub(here).normalize().dot(this.ahead).mul(facing));
    const p = uv().sub(vec2(0.5)).mul(2);
    const r = p.length();
    const edge = smoothstep(0.6, 1, r).oneMinus();
    // A hot core, a soft halo, and a thin streak to the sides.
    const core = exp(r.mul(r).mul(-90)).mul(2.4);
    const halo = exp(r.mul(-5.5)).mul(0.4);
    const streak = exp(p.y.abs().mul(-60)).mul(exp(p.x.abs().mul(-4.5))).mul(0.5);
    const dark = ENV.night.mul(0.7).add(0.3);
    material.colorNode = vec4(color(tint).mul(core.add(halo.add(streak).mul(dark))).mul(edge).mul(seen).mul(power), 1);
    const sprite = new Sprite(material);
    sprite.position.set(...at);
    sprite.scale.setScalar(size);
    sprite.renderOrder = 3;
    this.root.add(sprite);
  }
}
