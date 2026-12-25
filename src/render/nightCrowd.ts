import { Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PointLight, SphereGeometry, Vector3 } from 'three/webgpu';
import type { Spectator } from '../world/roadside';
import type { Dust } from './dust';

/** A light in the hand of a fan. */
export interface HandLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly flare: boolean;
  readonly look: number;
}

const CAPACITY = 220;
/** Real light sources, given to the flares nearest the viewer. */
const SOURCES = 3;
/** Metres within which flares smoke. */
const SMOKY = 120;
const FLARE_COLORS = ['#ff3a1c', '#ff5a1e', '#ff2a4a'].map((c) => new Color(c).multiplyScalar(5));
const PHONE = new Color('#dfe9ff').multiplyScalar(2.2);

/** Which fans hold a flare up, and which film with the light of their phone. */
export function chooseLights(people: readonly Spectator[]): HandLight[] {
  return people.flatMap(({ x, y, z, yaw, look, mood, team }) => {
    if (mood === 'warn' || mood === 'work' || team !== undefined) return [];
    const pick = (look * 37) % 1;
    const flare = pick < 0.24;
    if (!flare && pick > 0.55) return [];
    const [right, ahead, up] = flare ? [-0.34, 0.08, 2.08] : [-0.1, 0.34, 1.42];
    return [{ x: x + right * Math.cos(yaw) + ahead * Math.sin(yaw), y: y + up, z: z + ahead * Math.cos(yaw) - right * Math.sin(yaw), flare, look }];
  });
}

/** Flares, their smoke, and phones along the road after dark. */
export class NightCrowd {
  readonly root = new Group();
  private readonly points: InstancedMesh;
  private readonly sources = Array.from({ length: SOURCES }, () => new PointLight('#ff4a22', 0, 17, 1.7));
  private lights: readonly HandLight[] = [];
  private flares: readonly HandLight[] = [];
  private clock = 0;
  private readonly at = new Vector3();
  private readonly drift = new Vector3();

  constructor() {
    this.points = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicNodeMaterial({ fog: false }), CAPACITY);
    this.points.instanceMatrix.setUsage(DynamicDrawUsage);
    this.points.frustumCulled = false;
    this.points.setColorAt(0, PHONE);
    this.points.count = 0;
    this.root.add(this.points, ...this.sources);
    this.points.visible = false;
  }

  show(people: readonly Spectator[]): void {
    this.lights = chooseLights(people).slice(0, CAPACITY);
    this.flares = this.lights.filter((l) => l.flare);
    const matrix = new Matrix4();
    this.lights.forEach(({ x, y, z, flare, look }, i) => {
      const size = flare ? 0.06 : 0.022;
      this.points.setMatrixAt(i, matrix.makeScale(size, size * (flare ? 1.9 : 1), size).setPosition(x, y, z));
      this.points.setColorAt(i, flare ? (FLARE_COLORS[Math.floor(look * 97) % FLARE_COLORS.length] ?? PHONE) : PHONE);
    });
    this.points.count = this.lights.length;
    this.points.instanceMatrix.needsUpdate = true;
    if (this.points.instanceColor) this.points.instanceColor.needsUpdate = true;
  }

  update(dt: number, night: number, eye: Vector3, dust: Dust): void {
    // The lights stay in the scene by day: adding them at dusk would rebuild every material and stop the game.
    this.points.visible = night > 0.35;
    if (!this.points.visible) {
      for (const light of this.sources) light.intensity = 0;
      return;
    }
    this.clock += dt;
    const near = this.flares
      .map((f) => ({ f, away: (f.x - eye.x) ** 2 + (f.z - eye.z) ** 2 }))
      .filter((n) => n.away < SMOKY ** 2)
      .sort((a, b) => a.away - b.away);
    this.sources.forEach((light, i) => {
      const flare = near[i]?.f;
      // Kept in the scene at no power, because adding a light rebuilds every material.
      light.intensity = flare ? night * 15 * (0.8 + 0.2 * Math.sin(this.clock * 23 + i * 2) * Math.sin(this.clock * 13.7 + i)) : 0;
      if (flare) light.position.set(flare.x, flare.y + 0.1, flare.z);
    });
    for (const { f } of near.slice(0, 9)) {
      if (Math.random() > dt * 5) continue;
      dust.spawn('flare', this.at.set(f.x, f.y + 0.15, f.z), this.drift.set(Math.random() * 0.8 - 0.2, 0.9, Math.random() * 0.6 - 0.3));
    }
  }
}
