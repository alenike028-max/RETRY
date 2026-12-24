import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  type Material,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
} from 'three/webgpu';
import { CAR } from '../physics/config';
import type { WheelState } from '../physics/vehicle';

type Profile = readonly (readonly [z: number, y: number])[];

const WHEEL_WIDTH = 0.23;
const ARCH_RADIUS = 0.41;
/** Wheel centre height at rest. */
const AXLE_Y = -0.14;
const SILL_Y = -0.24;
const BELT_Y = 0.48;

/** Extrudes a side profile across the car, centred on x = 0. */
function extrude(shape: Shape, width: number, bevel: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    // Keep the outline where the profile says, instead of growing it.
    bevelOffset: -bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 20,
  });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

function polygon(points: Profile): Shape {
  const shape = new Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  shape.closePath();
  return shape;
}

/** Leans the sides inward above the belt line. */
function taper(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - Math.max(0, p.getY(i) - BELT_Y) * 0.32));
  g.computeVertexNormals();
  return g;
}

function bodyShape(): Shape {
  const s = new Shape();
  const lift = Math.asin((SILL_Y - AXLE_Y) / ARCH_RADIUS);
  s.moveTo(-1.98, SILL_Y + 0.08);
  for (const axle of [-1.3, 1.24]) s.absarc(axle, AXLE_Y, ARCH_RADIUS, Math.PI - lift, lift, true);
  s.lineTo(1.98, SILL_Y);
  s.lineTo(2.06, 0.02);
  s.quadraticCurveTo(2.05, 0.24, 1.82, 0.31);
  s.quadraticCurveTo(1.3, 0.43, 0.8, 0.49);
  s.lineTo(-1.72, 0.55);
  s.quadraticCurveTo(-2, 0.52, -2.02, 0.32);
  s.lineTo(-2.07, 0.02);
  s.closePath();
  return s;
}

function numberPlate(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = '#f2f0ea';
    c.fillRect(0, 0, 256, 160);
    c.fillStyle = '#15181b';
    c.font = 'bold 116px Bahnschrift, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('27', 128, 68);
    c.font = 'bold 26px Bahnschrift, sans-serif';
    c.fillText('RETRY', 128, 140);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Placeholder car: an invented rally hatchback built from code. Replaced in milestone 3. */
export class CarModel {
  readonly root = new Group();
  private readonly hubs: { steer: Group; spin: Group }[] = [];
  private readonly brakeLight = new MeshStandardNodeMaterial({ color: '#2a0403', emissive: new Color('#ff1808'), roughness: 0.4 });

  constructor() {
    const paint = new MeshPhysicalNodeMaterial({ color: '#98170a', roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.08 });
    const white = new MeshPhysicalNodeMaterial({ color: '#eceae4', roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.1 });
    const glass = new MeshPhysicalNodeMaterial({ color: '#0b0f12', roughness: 0.06, metalness: 0.2, clearcoat: 1 });
    const black = new MeshStandardNodeMaterial({ color: '#141516', roughness: 0.75 });
    const lamp = new MeshStandardNodeMaterial({ color: '#f4f6f8', emissive: new Color('#dfeaff'), emissiveIntensity: 1.4, roughness: 0.2 });

    this.add(extrude(bodyShape(), 1.74, 0.07), paint);
    this.add(new BoxGeometry(1.16, 0.5, 3.6).translate(0, 0.08, 0), black);

    const cabin: Profile = [[0.86, BELT_Y], [0.16, 0.93], [-1.12, 0.96], [-1.78, 0.53]];
    this.add(taper(extrude(polygon(cabin), 1.5, 0.05)), glass);
    this.add(taper(extrude(polygon([[0.2, 0.91], [0.12, 0.97], [-1.16, 1.0], [-1.24, 0.92]]), 1.56, 0.03)), white);
    // Pillars, slightly proud of the glass.
    this.add(taper(extrude(polygon([[0.94, 0.49], [0.85, 0.49], [0.12, 0.96], [0.24, 0.96]]), 1.53, 0)), paint);
    this.add(taper(extrude(polygon([[-0.3, 0.5], [-0.42, 0.5], [-0.4, 0.96], [-0.3, 0.96]]), 1.53, 0)), paint);
    this.add(taper(extrude(polygon([[-1.08, 0.53], [-1.86, 0.53], [-1.2, 0.98], [-0.98, 0.96]]), 1.53, 0)), paint);
    // The pillar profiles span the car, so cover their centre with windscreen and rear glass.
    this.add(taper(extrude(polygon([[0.97, 0.49], [0.9, 0.49], [0.2, 0.95], [0.285, 0.95]]), 1.36, 0)), glass);
    this.add(taper(extrude(polygon([[-1.8, 0.56], [-1.875, 0.56], [-1.3, 0.95], [-1.2, 0.95]]), 1.3, 0)), glass);

    // Aero and details.
    this.add(new BoxGeometry(1.66, 0.035, 0.36).rotateX(0.1).translate(0, 1.09, -1.62), black);
    for (const x of [0.82, -0.82]) this.add(new BoxGeometry(0.03, 0.2, 0.42).translate(x, 1.05, -1.62), paint);
    for (const x of [0.42, -0.42]) this.add(new BoxGeometry(0.04, 0.2, 0.2).rotateX(-0.35).translate(x, 0.99, -1.5), black);
    this.add(new BoxGeometry(0.46, 0.1, 0.42).rotateX(0.06).translate(0, 1.03, -0.12), black);
    this.add(new BoxGeometry(1.7, 0.03, 0.3).translate(0, SILL_Y + 0.01, 2.0), black);
    this.add(new BoxGeometry(1.2, 0.17, 0.06).translate(0, 0.0, 2.035), black);
    this.add(new BoxGeometry(1.4, 0.14, 0.06).translate(0, -0.13, -2.05), black);
    this.add(new BoxGeometry(0.42, 0.012, 0.95).rotateX(0.135).translate(0, 0.427, 1.33), white);
    for (const x of [0.89, -0.89]) {
      this.add(new BoxGeometry(0.06, 0.09, 1.6).translate(x * 0.985, SILL_Y + 0.05, -0.03), black);
      this.add(new BoxGeometry(0.17, 0.1, 0.09).translate(x * 1.02, 0.58, 0.62), paint);
      const plate = new Mesh(new PlaneGeometry(0.72, 0.44), new MeshStandardNodeMaterial({ map: numberPlate(), roughness: 0.5 }));
      plate.position.set(Math.sign(x) * 0.874, 0.2, 0.02);
      plate.rotation.y = (Math.sign(x) * Math.PI) / 2;
      this.root.add(plate);
    }
    for (const x of [0.62, -0.62]) {
      this.add(new BoxGeometry(0.4, 0.11, 0.1).rotateY(x * 0.45).translate(x, 0.21, 1.985), lamp);
      this.add(new BoxGeometry(0.38, 0.12, 0.06).translate(x, 0.36, -2.035), this.brakeLight);
    }
    const flare = new TorusGeometry(ARCH_RADIUS + 0.02, 0.05, 8, 24, Math.PI).rotateY(Math.PI / 2);
    for (const w of CAR.wheels) this.add(flare.clone().translate(Math.sign(w.x) * 0.86, AXLE_Y, w.z), black);

    this.buildWheels(black);
    this.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
  }

  /** Applies suspension, steering, and rotation. `ahead` is time since the last physics step. */
  update(wheels: readonly WheelState[], braking: boolean, ahead: number): void {
    wheels.forEach((wheel, i) => {
      const hub = this.hubs[i];
      if (!hub) return;
      hub.steer.position.y = CAR.suspension.mountY - wheel.length;
      hub.steer.rotation.y = wheel.steer;
      hub.spin.rotation.x = wheel.angle + wheel.spin * ahead;
    });
    this.brakeLight.emissiveIntensity = braking ? 3.5 : 0.25;
  }

  private add(geometry: BufferGeometry, material: Material): void {
    this.root.add(new Mesh(geometry, material));
  }

  private buildWheels(black: Material): void {
    const r = CAR.wheelRadius;
    const rubber = new MeshStandardNodeMaterial({ color: '#1b1b1c', roughness: 0.92 });
    const alloy = new MeshStandardNodeMaterial({ color: '#d5d3cc', roughness: 0.35, metalness: 0.5 });
    const tyre = new CylinderGeometry(r, r, WHEEL_WIDTH, 32).rotateZ(Math.PI / 2);
    const shoulder = new TorusGeometry(r - 0.035, 0.035, 8, 32).rotateY(Math.PI / 2);
    const barrel = new CylinderGeometry(r * 0.7, r * 0.7, 0.02, 28).rotateZ(Math.PI / 2);
    const rim = new TorusGeometry(r * 0.7, 0.018, 8, 32).rotateY(Math.PI / 2);
    const spoke = new BoxGeometry(0.03, r * 0.72, 0.055).translate(0, r * 0.35, 0);
    for (const config of CAR.wheels) {
      const steer = new Group();
      const spin = new Group();
      const out = Math.sign(config.x);
      steer.position.set(config.x, AXLE_Y, config.z);
      spin.add(new Mesh(tyre, rubber));
      const face = out * (WHEEL_WIDTH / 2 + 0.004);
      const parts: [BufferGeometry, Material, number][] = [
        [shoulder, rubber, out * (WHEEL_WIDTH / 2 - 0.02)],
        [barrel, black, face],
        [rim, alloy, face + out * 0.006],
      ];
      for (const [geometry, material, x] of parts) {
        const mesh = new Mesh(geometry, material);
        mesh.position.x = x;
        spin.add(mesh);
      }
      for (let i = 0; i < 7; i++) {
        const mesh = new Mesh(spoke, alloy);
        mesh.position.x = face + out * 0.015;
        mesh.rotation.x = (i / 7) * Math.PI * 2;
        spin.add(mesh);
      }
      steer.add(spin);
      this.root.add(steer);
      this.hubs.push({ steer, spin });
    }
  }
}
