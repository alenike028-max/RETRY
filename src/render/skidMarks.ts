import { attribute, color } from 'three/tsl';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import type { WheelState } from '../physics/vehicle';
import { SkidTrail } from './skidTrail';

const SEGMENTS = 700;
const LIFT = 0.025;

/** Dark tyre marks: rubber on asphalt when sliding, ruts on loose ground. */
export class SkidMarks {
  readonly root = new Group();
  private readonly trails: { trail: SkidTrail; geometry: BufferGeometry }[] = [];
  private readonly point = new Vector3();

  constructor(wheels: number) {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    material.colorNode = color('#0d0c0b');
    material.opacityNode = attribute<'float'>('strength', 'float');
    for (let i = 0; i < wheels; i++) {
      const trail = new SkidTrail(SEGMENTS, 0.2);
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(trail.positions, 3).setUsage(DynamicDrawUsage));
      geometry.setAttribute('strength', new BufferAttribute(trail.strengths, 1).setUsage(DynamicDrawUsage));
      const index = new Uint32Array(SEGMENTS * 6);
      for (let s = 0; s < SEGMENTS; s++) index.set([0, 1, 2, 2, 1, 3].map((k) => s * 4 + k), s * 6);
      geometry.setIndex(new BufferAttribute(index, 1));
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.root.add(mesh);
      this.trails.push({ trail, geometry });
    }
  }

  lift(): void {
    for (const { trail } of this.trails) trail.lift();
  }

  /** Erases every mark, for a new run. */
  clear(): void {
    for (const { trail, geometry } of this.trails) {
      trail.lift();
      trail.strengths.fill(0);
      geometry.getAttribute('strength').needsUpdate = true;
    }
  }

  /** `side` is the car's left axis. */
  update(wheels: readonly WheelState[], side: Vector3, speed: number): void {
    wheels.forEach((wheel, i) => {
      const entry = this.trails[i];
      if (!entry) return;
      const strength = markStrength(wheel, speed);
      if (strength <= 0.02) {
        entry.trail.lift();
        return;
      }
      this.point.copy(wheel.contact).addScaledVector(wheel.normal, LIFT);
      if (!entry.trail.mark(this.point, side, strength)) return;
      for (const name of ['position', 'strength']) entry.geometry.getAttribute(name).needsUpdate = true;
    });
  }
}

function markStrength(wheel: WheelState, speed: number): number {
  if (!wheel.grounded || wheel.surface === 'water' || Math.abs(speed) + Math.abs(wheel.spin) * 0.3 < 1) return 0;
  const slide = Math.min(Math.max(wheel.slip - 1, 0) / 2, 1);
  if (wheel.surface === 'asphalt') return slide * 0.6;
  if (wheel.surface === 'grass') return slide * 0.3;
  return 0.1 + slide * 0.28;
}
