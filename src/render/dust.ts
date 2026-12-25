import { attribute, cameraViewMatrix, smoothstep, texture, uv, vec2, vec4 } from 'three/tsl';
import {
  type Camera,
  Color,
  type DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertNodeMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { SurfaceId } from '../physics/surfaces';

const CAPACITY = 700;

interface Look {
  readonly color: Color;
  readonly alpha: number;
  readonly size: number;
  readonly growth: number;
  readonly life: number;
  /** Vertical acceleration, m/s^2. */
  readonly fall: number;
}

export type PuffKind = SurfaceId | 'smoke' | 'steam' | 'spark' | 'flare';

const LOOKS: Readonly<Record<PuffKind, Look>> = {
  asphalt: { color: new Color('#c4c6c8'), alpha: 0.4, size: 0.35, growth: 1.9, life: 1.1, fall: 0.5 },
  gravel: { color: new Color('#b5a282'), alpha: 0.62, size: 0.45, growth: 2.3, life: 1.7, fall: 0.15 },
  mud: { color: new Color('#4a3825'), alpha: 0.95, size: 0.14, growth: 0.5, life: 0.7, fall: -8 },
  snow: { color: new Color('#f1f5f9'), alpha: 0.7, size: 0.35, growth: 1.7, life: 1.2, fall: -1 },
  grass: { color: new Color('#7d7350'), alpha: 0.5, size: 0.3, growth: 1.3, life: 0.9, fall: -1.5 },
  sand: { color: new Color('#cf9d63'), alpha: 0.72, size: 0.5, growth: 2.9, life: 1.9, fall: 0.1 },
  water: { color: new Color('#d5e3e8'), alpha: 0.8, size: 0.3, growth: 1.1, life: 0.75, fall: -9 },
  smoke: { color: new Color('#3b3c3e'), alpha: 0.55, size: 0.3, growth: 1.8, life: 1.6, fall: 1.6 },
  steam: { color: new Color('#d9dee2'), alpha: 0.4, size: 0.25, growth: 1.5, life: 1.2, fall: 1.4 },
  flare: { color: new Color('#d8573f'), alpha: 0.3, size: 0.25, growth: 1.9, life: 3, fall: 0.35 },
  spark: { color: new Color('#ffb648'), alpha: 1, size: 0.07, growth: 0, life: 0.45, fall: -9 },
};

interface Particle {
  look: Look;
  age: number;
  spin: number;
  readonly position: Vector3;
  readonly velocity: Vector3;
}

/** Camera-facing puffs thrown up by the tyres. */
export class Dust {
  readonly mesh: InstancedMesh;
  private readonly particles: Particle[] = [];
  private readonly fade: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();
  private readonly roll = new Quaternion();
  private readonly scale = new Vector3();
  private next = 0;

  constructor(noise: DataTexture) {
    const geometry = new PlaneGeometry(1, 1);
    this.fade = new InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2);
    this.fade.setUsage(DynamicDrawUsage);
    geometry.setAttribute('fade', this.fade);
    const material = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false });
    // x: opacity, y: per-particle texture offset.
    const fade = attribute<'vec2'>('fade', 'vec2');
    const round = smoothstep(0.08, 0.5, uv().distance(vec2(0.5))).oneMinus();
    const wisps = smoothstep(0.1, 0.6, texture(noise, uv().mul(0.3).add(fade.y)).r);
    material.opacityNode = round.mul(wisps).mul(fade.x);
    // Light every puff from above, whichever way it faces.
    material.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    this.mesh = new InstancedMesh(geometry, material, CAPACITY);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    for (let i = 0; i < CAPACITY; i++) this.mesh.setColorAt(i, LOOKS.gravel.color);
    this.mesh.count = 0;
  }

  clear(): void {
    this.particles.length = 0;
    this.next = 0;
  }

  spawn(surface: PuffKind, position: Vector3, velocity: Vector3): void {
    let p = this.particles[this.next];
    if (!p) {
      p = { look: LOOKS[surface], age: 0, spin: 0, position: new Vector3(), velocity: new Vector3() };
      this.particles[this.next] = p;
    }
    p.look = LOOKS[surface];
    p.age = 0;
    p.spin = Math.random() * Math.PI * 2;
    p.position.copy(position);
    p.velocity.copy(velocity);
    this.mesh.setColorAt(this.next, p.look.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.next = (this.next + 1) % CAPACITY;
  }

  update(dt: number, camera: Camera): void {
    this.particles.forEach((p, i) => {
      p.age += dt;
      const t = Math.min(p.age / p.look.life, 1);
      p.velocity.multiplyScalar(Math.exp(-dt * 1.8));
      p.velocity.y += p.look.fall * dt;
      p.position.addScaledVector(p.velocity, dt);
      const size = t < 1 ? p.look.size + p.look.growth * Math.sqrt(t) : 0;
      this.roll.setFromAxisAngle(FORWARD, p.spin).premultiply(camera.quaternion);
      this.mesh.setMatrixAt(i, this.matrix.compose(p.position, this.roll, this.scale.setScalar(size)));
      this.fade.setXY(i, p.look.alpha * Math.min(1, p.age * 25) * (1 - t) ** 1.4, p.spin);
    });
    this.mesh.count = this.particles.length;
    this.mesh.visible = this.particles.length > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.needsUpdate = true;
  }
}

const FORWARD = new Vector3(0, 0, 1);
