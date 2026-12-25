import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  type Material,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  RingGeometry,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
} from 'three/webgpu';
import { CAR } from '../physics/config';
import type { RimStyle } from '../game/cars';
import { merge } from './props';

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

/**
 * RETRY 4: an invented rally hatchback built from code. Also stands in for downloaded
 * models that are not installed. Parts use the same names as the imported cars.
 */
export function buildCar(): Group {
  const root = new Group();
  const parts = new Map<string, Group>();
  const add = (part: string, geometry: BufferGeometry, material: Material): void => {
    let group = parts.get(part);
    if (!group) {
      group = new Group();
      group.name = part;
      parts.set(part, group);
      root.add(group);
    }
    group.add(new Mesh(geometry, material));
  };
  const paint = new MeshPhysicalNodeMaterial({ color: '#98170a', roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.08 });
  paint.name = 'paint';
  const white = new MeshPhysicalNodeMaterial({ color: '#eceae4', roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.1 });
  const glass = new MeshPhysicalNodeMaterial({ color: '#0b0f12', roughness: 0.06, metalness: 0.2, clearcoat: 1 });
  glass.name = 'darkglass';
  const black = new MeshStandardNodeMaterial({ color: '#141516', roughness: 0.75 });
  const lamp = new MeshStandardNodeMaterial({ color: '#f4f6f8', roughness: 0.2 });
  const tail = new MeshStandardNodeMaterial({ color: '#7a0a08', roughness: 0.35 });

  add('shell', extrude(bodyShape(), 1.74, 0.07), paint);
  add('shell', new BoxGeometry(1.16, 0.5, 3.6).translate(0, 0.08, 0), black);
  const cabin: Profile = [[0.86, BELT_Y], [0.16, 0.93], [-1.12, 0.96], [-1.78, 0.53]];
  add('glass', taper(extrude(polygon(cabin), 1.5, 0.05)), glass);
  add('shell', taper(extrude(polygon([[0.2, 0.91], [0.12, 0.97], [-1.16, 1.0], [-1.24, 0.92]]), 1.56, 0.03)), white);
  add('shell', taper(extrude(polygon([[0.94, 0.49], [0.85, 0.49], [0.12, 0.96], [0.24, 0.96]]), 1.53, 0)), paint);
  add('shell', taper(extrude(polygon([[-0.3, 0.5], [-0.42, 0.5], [-0.4, 0.96], [-0.3, 0.96]]), 1.53, 0)), paint);
  add('shell', taper(extrude(polygon([[-1.08, 0.53], [-1.86, 0.53], [-1.2, 0.98], [-0.98, 0.96]]), 1.53, 0)), paint);
  // The pillar profiles span the car, so cover their centre with windscreen and rear glass.
  add('glass', taper(extrude(polygon([[0.97, 0.49], [0.9, 0.49], [0.2, 0.95], [0.285, 0.95]]), 1.36, 0)), glass);
  add('glass', taper(extrude(polygon([[-1.8, 0.56], [-1.875, 0.56], [-1.3, 0.95], [-1.2, 0.95]]), 1.3, 0)), glass);

  add('wing', new BoxGeometry(1.66, 0.035, 0.36).rotateX(0.1).translate(0, 1.09, -1.62), black);
  for (const x of [0.82, -0.82]) add('wing', new BoxGeometry(0.03, 0.2, 0.42).translate(x, 1.05, -1.62), paint);
  for (const x of [0.42, -0.42]) add('wing', new BoxGeometry(0.04, 0.2, 0.2).rotateX(-0.35).translate(x, 0.99, -1.5), black);
  add('shell', new BoxGeometry(0.46, 0.1, 0.42).rotateX(0.06).translate(0, 1.03, -0.12), black);
  add('bumper_front', new BoxGeometry(1.7, 0.03, 0.3).translate(0, SILL_Y + 0.01, 2.0), black);
  add('bumper_front', new BoxGeometry(1.66, 0.26, 0.14, 8, 3, 2).translate(0, -0.06, 2.03), paint);
  add('bumper_front', new BoxGeometry(1.2, 0.15, 0.06).translate(0, 0, 2.09), black);
  add('bumper_rear', new BoxGeometry(1.66, 0.28, 0.12, 8, 3, 2).translate(0, -0.05, -2.06), paint);
  add('bumper_rear', new BoxGeometry(1.4, 0.13, 0.06).translate(0, -0.13, -2.12), black);
  add('hood', new BoxGeometry(1.36, 0.02, 0.95, 8, 1, 6).rotateX(0.135).translate(0, 0.422, 1.33), white);
  for (const [side, name] of [[1, 'door_l'], [-1, 'door_r']] as const) {
    const x = side * 0.89;
    add('shell', new BoxGeometry(0.06, 0.09, 1.6).translate(x * 0.985, SILL_Y + 0.05, -0.03), black);
    add(name, new BoxGeometry(0.17, 0.1, 0.09).translate(x * 1.02, 0.58, 0.62), paint);
    add(name, new BoxGeometry(0.03, 0.56, 1.05, 1, 5, 8).translate(side * 0.872, 0.17, 0.02), paint);
    const plate = new PlaneGeometry(0.72, 0.44).rotateY((side * Math.PI) / 2).translate(side * 0.89, 0.2, 0.02);
    add(name, plate, new MeshStandardNodeMaterial({ name: 'plate', map: numberPlate(), roughness: 0.5 }));
  }
  for (const x of [0.62, -0.62]) {
    add('lights_front', new BoxGeometry(0.4, 0.11, 0.1).rotateY(x * 0.45).translate(x, 0.21, 1.985), lamp);
    add('lights_rear', new BoxGeometry(0.38, 0.12, 0.06).translate(x, 0.36, -2.035), tail);
  }
  const flare = new TorusGeometry(ARCH_RADIUS + 0.02, 0.05, 8, 24, Math.PI).rotateY(Math.PI / 2);
  for (const w of CAR.wheels) add('shell', flare.clone().translate(Math.sign(w.x) * 0.86, AXLE_Y, w.z), black);

  const rubber = new MeshStandardNodeMaterial({ color: '#1b1b1c', roughness: 0.92 });
  const r = CAR.wheelRadius;
  const names = ['fl', 'fr', 'rl', 'rr'];
  CAR.wheels.forEach((config, i) => {
    const out = Math.sign(config.x);
    const corner = names[i] ?? '';
    add(`tire_${corner}`, new CylinderGeometry(r, r, WHEEL_WIDTH, 36, 1, true).rotateZ(Math.PI / 2), rubber);
    for (const side of [1, -1]) {
      const wall = new RingGeometry(r * 0.7, r, 36).rotateY((side * Math.PI) / 2).translate(side * (WHEEL_WIDTH / 2), 0, 0);
      add(`tire_${corner}`, wall, rubber);
    }
    const rim = createRim('five', out);
    rim.name = `rim_${corner}`;
    const tire = parts.get(`tire_${corner}`);
    tire?.position.set(config.x, AXLE_Y, config.z);
    rim.position.set(config.x, AXLE_Y, config.z);
    root.add(rim);
  });
  return root;
}

/** A replacement rim centred on the hub. `out` is the outward direction along X. */
export function createRim(style: RimStyle, out: number): Group {
  const rim = new Group();
  const r = CAR.wheelRadius * 0.72;
  const alloy = new MeshStandardNodeMaterial({ color: '#d5d3cc', roughness: 0.3, metalness: 0.75 });
  alloy.name = 'rim';
  const dark = new MeshStandardNodeMaterial({ color: '#0d0e0f', roughness: 0.6, metalness: 0.4 });
  const face = out * (WHEEL_WIDTH / 2 - 0.015);
  const pieces = new Map<Material, BufferGeometry[]>([[alloy, []], [dark, []]]);
  const add = (geometry: BufferGeometry, material: Material, x: number): void => {
    pieces.get(material)?.push(geometry.translate(x, 0, 0));
  };
  /** One mesh for each material: a wheel is drawn several times per frame. */
  const join = (): Group => {
    for (const [material, list] of pieces) rim.add(new Mesh(merge(list), material));
    return rim;
  };
  add(new CylinderGeometry(r, r, WHEEL_WIDTH - 0.03, 36, 1, true).rotateZ(Math.PI / 2), alloy, 0);
  add(new CylinderGeometry(r * 0.96, r * 0.96, 0.02, 32).rotateZ(Math.PI / 2), dark, face - out * 0.09);
  add(new TorusGeometry(r, 0.014, 8, 40).rotateY(Math.PI / 2), alloy, face);
  add(new CylinderGeometry(0.045, 0.05, 0.05, 16).rotateZ(Math.PI / 2), alloy, face);
  if (style === 'disc') {
    add(new CylinderGeometry(r * 0.97, r * 0.97, 0.018, 36).rotateZ(Math.PI / 2), alloy, face - out * 0.008);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add(new CylinderGeometry(0.028, 0.028, 0.022, 12).rotateZ(Math.PI / 2).translate(0, Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68), dark, face - out * 0.006);
    }
    return join();
  }
  if (style === 'turbine') {
    // Broad blades, each leaning like a fan's.
    for (let i = 0; i < 9; i++) {
      add(new BoxGeometry(0.012, r * 0.84, 0.085).rotateY(out * 0.5).translate(0, r * 0.56, 0).rotateX((i / 9) * Math.PI * 2), alloy, face - out * 0.018);
    }
    return join();
  }
  if (style === 'star') {
    // Pairs of thin spokes that meet at the rim.
    for (let i = 0; i < 6; i++) {
      for (const lean of [-0.2, 0.2]) {
        add(new BoxGeometry(0.026, r, 0.024).translate(0, r / 2, 0).rotateX((i / 6) * Math.PI * 2 + lean), alloy, face - out * 0.004);
      }
      add(new CylinderGeometry(0.02, 0.02, 0.03, 10).rotateZ(Math.PI / 2).translate(0, r * 0.86, 0).rotateX((i / 6) * Math.PI * 2), alloy, face);
    }
    return join();
  }
  const spokes = style === 'multi' ? 12 : 5;
  for (let i = 0; i < spokes; i++) {
    const spoke = new BoxGeometry(0.028, r, style === 'multi' ? 0.02 : 0.062).translate(0, r / 2, 0).rotateX((i / spokes) * Math.PI * 2);
    add(spoke, alloy, face - out * 0.004);
  }
  return join();
}
