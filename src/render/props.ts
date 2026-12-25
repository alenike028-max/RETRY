import { color, mix, texture as sample, uniform, uv } from 'three/tsl';
import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  type Material,
  Mesh,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BarrierKind } from '../world/route';
import type { SignKind } from '../world/tile';
import { ENV } from './environment';
import { snowCovered } from './snow';

export interface PropPart {
  readonly geometry: BufferGeometry;
  readonly material: Material;
}

/** Joins geometries that share a material. */
export function merge(list: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
  if (!merged) throw new Error('Geometries do not match');
  return merged;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): BufferGeometry => new BoxGeometry(w, h, d).translate(x, y, z);

/** Two-metre barrier pieces, running along Z with their base at Y = 0. */
export function barrierParts(): Record<Exclude<BarrierKind, 'tunnel'>, PropPart[]> {
  const steel = snowCovered(new MeshStandardNodeMaterial({ color: '#a4aab0', roughness: 0.38, metalness: 0.75 }));
  const post = snowCovered(new MeshStandardNodeMaterial({ color: '#5b6066', roughness: 0.6, metalness: 0.5 }));
  const concrete = snowCovered(new MeshStandardNodeMaterial({ color: '#a7a299', roughness: 0.93 }));
  const red = snowCovered(new MeshStandardNodeMaterial({ color: '#b3231a', roughness: 0.7 }));
  const wood = snowCovered(new MeshStandardNodeMaterial({ color: '#76573a', roughness: 0.9 }));
  // W-beam: two ridges with a valley between them.
  const beam = merge([
    box(0.05, 0.1, 2.04, 0, 0.76, 0),
    box(0.03, 0.1, 2.04, 0.03, 0.67, 0),
    box(0.05, 0.1, 2.04, 0, 0.58, 0),
  ]);
  const block = merge([box(0.46, 0.22, 2.02, 0, 0.1, 0), box(0.3, 0.3, 2.02, 0, 0.35, 0), box(0.2, 0.4, 2.02, 0, 0.68, 0)]);
  return {
    rail: [
      { geometry: beam, material: steel },
      { geometry: box(0.1, 1.1, 0.1, 0.05, 0.3, 0), material: post },
    ],
    concrete: [
      { geometry: block, material: concrete },
      { geometry: box(0.21, 0.1, 0.9, 0, 0.8, 0), material: red },
    ],
    wood: [
      {
        geometry: merge([
          new CylinderGeometry(0.08, 0.08, 2.06, 8).rotateX(Math.PI / 2).translate(0, 0.82, 0),
          new CylinderGeometry(0.075, 0.075, 2.06, 8).rotateX(Math.PI / 2).translate(0, 0.46, 0),
          new CylinderGeometry(0.09, 0.1, 1.3, 8).translate(0, 0.35, 0),
        ]),
        material: wood,
      },
    ],
    bridge: [
      { geometry: merge([box(0.18, 0.24, 2.02, 0, 0.1, 0), box(0.1, 0.08, 2.04, 0, 0.98, 0), box(0.05, 0.05, 2.04, 0, 0.62, 0)]), material: steel },
      { geometry: merge([box(0.09, 1, 0.09, 0, 0.5, -0.5), box(0.09, 1, 0.09, 0, 0.5, 0.5)]), material: post },
    ],
  };
}

type Draw = (c: CanvasRenderingContext2D) => void;

const arrow =
  (path: string, mirror: boolean): Draw =>
  (c) => {
    if (mirror) {
      c.translate(256, 0);
      c.scale(-1, 1);
    }
    c.lineWidth = 26;
    c.lineJoin = 'round';
    c.stroke(new Path2D(path));
  };

const TURN = 'M150 196 V140 Q150 96 96 96 M122 62 L88 96 L122 130';
const HAIRPIN = 'M168 200 V112 Q168 70 128 70 Q88 70 88 112 V172 M58 142 L88 176 L118 142';

const DRAWINGS: Readonly<Record<SignKind, Draw>> = {
  left: arrow(TURN, false),
  right: arrow(TURN, true),
  hairpinLeft: arrow(HAIRPIN, false),
  hairpinRight: arrow(HAIRPIN, true),
  jump: (c) => {
    c.fillRect(114, 74, 28, 80);
    c.fillRect(114, 168, 28, 28);
  },
  crest: (c) => c.fill(new Path2D('M62 180 Q104 178 112 128 Q128 98 144 128 Q152 178 194 180 Z')),
  narrow: (c) => {
    c.lineWidth = 16;
    c.stroke(new Path2D('M98 200 V152 L114 124 V82 M158 200 V152 L142 124 V82'));
  },
  animals: (c) =>
    c.fill(new Path2D('M74 118 L92 104 L88 84 L96 84 L102 98 L112 94 L112 82 L119 82 L117 104 L128 116 L172 118 L184 134 L178 142 L190 186 L180 188 L164 150 L160 188 L150 188 L148 148 L126 146 L108 186 L98 182 L112 142 L104 124 L84 128 Z')),
  ford: (c) => {
    c.lineWidth = 13;
    for (const y of [130, 156, 182]) c.stroke(new Path2D(`M70 ${y} q14 -16 29 0 t29 0 t29 0 t29 0`));
    c.fillRect(100, 84, 56, 24);
  },
  bridge: (c) => {
    c.lineWidth = 14;
    c.stroke(new Path2D('M62 150 H194 M84 150 V184 M172 150 V184 M70 150 Q128 76 186 150'));
  },
  tunnel: (c) => {
    c.fill(new Path2D('M60 192 V126 A68 60 0 0 1 196 126 V192 H164 V134 A36 34 0 0 0 92 134 V192 Z'));
    c.lineWidth = 9;
    c.stroke(new Path2D('M128 192 V172 M128 158 V144'));
  },
  village: (c) => c.fill(new Path2D('M58 192 V136 L88 106 L118 136 V192 H98 V160 H78 V192 Z M126 192 V104 L160 72 L194 104 V192 H174 V154 H148 V192 Z')),
};

function signTexture(kind: SignKind): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = '#f6f3ea';
    c.fillRect(0, 0, 256, 256);
    c.lineWidth = 30;
    c.lineJoin = 'round';
    c.strokeStyle = '#c8201a';
    c.stroke(new Path2D('M128 26 L236 222 H20 Z'));
    c.fillStyle = c.strokeStyle = '#15181b';
    c.translate(128, 150);
    c.scale(0.66, 0.66);
    c.translate(-128, -128);
    DRAWINGS[kind](c);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** European warning triangles on a post, facing +Z. */
export function signParts(kind: SignKind): PropPart[] {
  const side = 1.05;
  const face = new CircleGeometry(side * 0.62, 3, Math.PI / 2);
  // Match the drawn triangle, whose tip is at the top centre of the texture.
  const uv = face.getAttribute('uv');
  const position = face.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + position.getX(i) / 1.15, 0.43 + position.getY(i) / 1.15);
  face.scale(1, 0.95, 1).translate(0, 1.95, 0.035);
  const grey = snowCovered(new MeshStandardNodeMaterial({ color: '#8b9196', roughness: 0.5, metalness: 0.6 }));
  return [
    { geometry: face, material: new MeshStandardNodeMaterial({ map: signTexture(kind), roughness: 0.4 }) },
    { geometry: merge([new CylinderGeometry(0.035, 0.035, 2.5, 8).translate(0, 1.2, 0), face.clone().rotateY(Math.PI)]), material: grey },
  ];
}

export function rockPart(): PropPart {
  const geometry = new DodecahedronGeometry(0.85, 1);
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const s = 0.86 + 0.2 * Math.sin(x * 5 + 1) * Math.cos(z * 4 + y * 3);
    p.setXYZ(i, x * s, y * s * 0.72, z * s);
  }
  geometry.computeVertexNormals();
  return { geometry, material: snowCovered(new MeshStandardNodeMaterial({ color: '#7a746a', roughness: 0.95 })) };
}

/** Lattice of tubes: four chords and zigzag braces, along Y. */
function lattice(length: number, size: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const r = size / 2;
  for (const x of [r, -r]) for (const z of [r, -r]) out.push(new CylinderGeometry(0.03, 0.03, length, 6).translate(x, length / 2, z));
  const steps = Math.round(length / size);
  const rise = length / steps;
  const brace = Math.hypot(size, rise);
  for (let i = 0; i < steps; i++) {
    const lean = (i % 2 ? 1 : -1) * Math.atan2(size, rise);
    for (const s of [r, -r]) {
      out.push(new CylinderGeometry(0.014, 0.014, brace, 5).rotateZ(lean).translate(0, (i + 0.5) * rise, s));
      out.push(new CylinderGeometry(0.014, 0.014, brace, 5).rotateX(lean).translate(s, (i + 0.5) * rise, 0));
    }
  }
  return out;
}

function trussLegs(x: number): BufferGeometry[] {
  return [x, -x].flatMap((at) => lattice(6.2, 0.42).map((g) => g.translate(at, 0, 0)));
}

function trussBeam(width: number): BufferGeometry[] {
  return lattice(width, 0.42).map((g) => g.translate(0, -width / 2, 0).rotateZ(Math.PI / 2).translate(0, 6.3, 0));
}

function chequers(): MeshStandardNodeMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 32;
  const c = canvas.getContext('2d');
  if (c) {
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 2; y++) {
        c.fillStyle = (x + y) % 2 ? '#e8e6df' : '#17191b';
        c.fillRect(x * 16, y * 16, 16, 16);
      }
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new MeshStandardNodeMaterial({ map, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
}

function banner(text: string, background: string, ink: string, squeeze = 1): MeshStandardNodeMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 112;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = background;
    c.fillRect(0, 0, 1024, 112);
    c.fillStyle = ink;
    c.font = 'bold 84px Bahnschrift, "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // Taller faces squeeze the lettering less.
    c.setTransform(squeeze, 0, 0, 1, 512 * (1 - squeeze), 0);
    c.fillText(text, 512, 62);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const m = new MeshStandardNodeMaterial({ map: texture, roughness: 0.7 });
  m.emissiveNode = sample(texture, uv()).rgb.mul(ENV.night).mul(0.6);
  return m;
}

/** Arch over the road. Drivers approach it along +Z and read the side facing -Z. */
export class Gantry {
  readonly root = new Group();
  private readonly lamps: ReturnType<typeof uniform>[] = [];
  /** Chequered line painted across the road. */
  private readonly line: Mesh;

  constructor(text: string, withLights: boolean) {
    const dark = snowCovered(new MeshStandardNodeMaterial({ color: '#1b1f22', roughness: 0.55, metalness: 0.3 }));
    const width = 12.4;
    const steel = snowCovered(new MeshStandardNodeMaterial({ color: '#b4babf', roughness: 0.4, metalness: 0.6 }));
    this.add(merge(trussLegs(width / 2)), steel);
    this.add(merge(trussBeam(width)), steel);
    this.add(box(width + 0.1, 1.25, 0.3, 0, 5.4, 0), dark);
    // Sponsor towers beside the legs.
    const towers = [1, -1].map((s) => box(1.05, 4.1, 0.12, s * (width / 2 + 0.85), 2.05, 0));
    const feet = [1, -1].map((s) => box(1, 0.12, 1.3, (s * width) / 2, 0.05, 0));
    this.add(merge([...towers, ...feet]), dark);
    const side = banner(text, '#ff5a2b', '#14181b', 0.62);
    for (const s of [1, -1]) {
      for (const z of [1, -1]) {
        const panel = new PlaneGeometry(3.9, 0.95).rotateZ(Math.PI / 2);
        if (z < 0) panel.rotateY(Math.PI);
        this.add(panel.translate(s * (width / 2 + 0.85), 2.05, z * 0.07), side);
      }
    }
    const strip = new MeshStandardNodeMaterial({ color: '#fff1d6', emissive: '#ffe2b0', emissiveIntensity: 1.6 });
    this.add(merge([box(width - 0.7, 0.05, 0.06, 0, 4.74, -0.2), box(width - 0.7, 0.05, 0.06, 0, 6.06, -0.2)]), strip);
    this.line = new Mesh(new PlaneGeometry(2, 0.9).rotateX(-Math.PI / 2).translate(0, 0.03, 0), chequers());
    this.line.receiveShadow = true;
    this.root.add(this.line);
    const face = new PlaneGeometry(width - 0.6, 1.02).rotateY(Math.PI).translate(0, 5.4, -0.21);
    this.add(face, banner(text, '#ff5a2b', '#14181b'));
    if (!withLights) return;
    this.add(box(2.5, 0.72, 0.3, 0, 4.35, -0.05), dark);
    for (let i = 0; i < 4; i++) {
      const level = uniform(0);
      const lamp = new MeshStandardNodeMaterial({ roughness: 0.3 });
      const on = color(i < 3 ? '#ff1408' : '#1dff55');
      lamp.colorNode = mix(color('#17191b'), on, 0.16);
      lamp.emissiveNode = on.mul(level).mul(ENV.night.mul(-1.1).add(2.4));
      this.add(new SphereGeometry(0.23, 24, 12).scale(1, 1, 0.4).translate(0.88 - i * 0.587, 4.35, -0.2), lamp);
      this.lamps.push(level);
    }
  }

  /** Stretches the painted line across a road, and tilts it with the slope. */
  fit(halfWidth: number, pitch: number): void {
    this.line.scale.x = halfWidth;
    this.line.rotation.x = pitch;
  }

  /** Lights `red` red lamps, or the green one. */
  signal(red: number, green: boolean): void {
    this.lamps.forEach((lamp, i) => (lamp.value = i < 3 ? (!green && i < red ? 1 : 0) : green ? 1 : 0));
  }

  private add(geometry: BufferGeometry, material: Material): void {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    this.root.add(mesh);
  }
}

/** A deer, about 1.2 m at the shoulder, facing +Z. Origin at the centre of the body. */
export class Deer {
  readonly root = new Group();
  private readonly legs: Mesh[] = [];

  constructor() {
    const coat = new MeshStandardNodeMaterial({ color: '#80552f', roughness: 0.95 });
    const pale = new MeshStandardNodeMaterial({ color: '#c8b08a', roughness: 0.95 });
    const horn = new MeshStandardNodeMaterial({ color: '#5a4630', roughness: 0.8 });
    const add = (g: BufferGeometry, m: Material): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    add(new CapsuleGeometry(0.24, 0.72, 8, 16).rotateX(Math.PI / 2).scale(0.86, 1.08, 1), coat);
    add(new SphereGeometry(0.17, 12, 10).translate(0, 0.02, -0.55), pale);
    add(new CylinderGeometry(0.09, 0.16, 0.62, 12).rotateX(0.62).translate(0, 0.36, 0.66), coat);
    add(new SphereGeometry(0.125, 14, 10).scale(0.85, 0.9, 1.25).translate(0, 0.66, 0.86), coat);
    add(new CylinderGeometry(0.045, 0.08, 0.24, 10).rotateX(Math.PI / 2 - 0.2).translate(0, 0.62, 1.05), coat);
    for (const s of [1, -1]) {
      add(new ConeGeometry(0.05, 0.19, 8).rotateZ(s * -1.05).translate(s * 0.15, 0.77, 0.8), coat);
      add(new CylinderGeometry(0.012, 0.02, 0.5, 6).rotateZ(s * -0.42).translate(s * 0.15, 1, 0.76), horn);
      add(new CylinderGeometry(0.009, 0.014, 0.26, 6).rotateX(0.9).translate(s * 0.17, 1.03, 0.86), horn);
      add(new CylinderGeometry(0.009, 0.014, 0.22, 6).rotateX(0.8).translate(s * 0.23, 1.18, 0.84), horn);
    }
    for (const [x, z] of [[0.13, 0.36], [-0.13, 0.36], [0.13, -0.4], [-0.13, -0.4]] as const) {
      const leg = add(new CylinderGeometry(0.065, 0.028, 0.82, 8).translate(0, -0.41, 0), coat);
      leg.position.set(x, -0.1, z);
      this.legs.push(leg);
    }
  }

  gallop(phase: number, stride: number): void {
    this.legs.forEach((leg, i) => (leg.rotation.x = Math.sin(phase + (i < 2 ? 0 : 2.4) + (i % 2) * 0.5) * stride));
  }
}

