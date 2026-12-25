import { abs, attribute, color, float, fract, mix, positionWorld, smoothstep, texture } from 'three/tsl';
import { BufferAttribute, BufferGeometry, type DataTexture, ExtrudeGeometry, type Material, Mesh, MeshStandardNodeMaterial, Path, Shape } from 'three/webgpu';
import { type Feature, TUNNEL } from '../world/route';
import type { Stage } from '../world/stage';
import { ENV } from './environment';
import { snowCovered } from './snow';

/** Height of the straight walls, and of the vault above them. */
const WALL = 2.7;
const VAULT = 3;
const STEP = 2;
/** Metres between lamps. */
const LAMPS = 12;
const PORTAL = { side: 4.6, height: 9.3, thick: 1 } as const;

/** The inside of the tunnel: walls and vault, seen only from within. */
function lining(stage: Stage, f: Feature): BufferGeometry {
  const { route } = stage;
  const half = route.half(f.from) + TUNNEL.wall;
  const profile: [number, number][] = [[half, -0.5], [half, WALL]];
  for (let k = 1; k < 12; k++) {
    const a = (k / 12) * Math.PI;
    profile.push([Math.cos(a) * half, WALL + Math.sin(a) * VAULT]);
  }
  profile.push([-half, WALL], [-half, -0.5]);
  const n = profile.length;
  const position: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  let rows = 0;
  for (let i = f.from; ; i = Math.min(f.to, i + STEP)) {
    const h = route.headingAt(i);
    for (const [out, up] of profile) {
      position.push(route.x(i) + Math.cos(h) * out, route.y(i) + up, route.z(i) - Math.sin(h) * out);
      along.push(i - f.from, up, Math.min(i - f.from, f.to - i));
    }
    if (rows++ > 0) {
      for (let k = 0; k < n - 1; k++) {
        const [a, b] = [(rows - 2) * n + k, (rows - 1) * n + k];
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    if (i === f.to) break;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('along', new BufferAttribute(new Float32Array(along), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Ground that closes the hill over the vault, between the slopes that the terrain makes at its sides. */
function cap(stage: Stage, f: Feature): BufferGeometry {
  const { route } = stage;
  const half = route.half(f.from);
  const outer = half + 6.5;
  const cols = 12;
  const position: number[] = [];
  const index: number[] = [];
  let rows = 0;
  for (let i = f.from; ; i = Math.min(f.to, i + STEP)) {
    const h = route.headingAt(i);
    const at = (out: number): [number, number] => [route.x(i) + Math.cos(h) * out, route.z(i) - Math.sin(h) * out];
    const edge = (side: number): number => stage.terrainAt(...at(side * (half + 4.4)));
    const [left, right] = [edge(1), edge(-1)];
    // At the mouths the slopes start from the ground, but the vault still needs its cover.
    const top = route.y(i) + TUNNEL.hill;
    for (let k = 0; k <= cols; k++) {
      const out = outer * (1 - (2 * k) / cols);
      const [x, z] = at(out);
      const over = Math.abs(out) > half + 4.3 ? stage.terrainAt(x, z) + 0.05 : Math.max(top, right + (left - right) * (0.5 + out / (2 * (half + 4.4)))) + 0.5 * (1 - (out / (half + 4.4)) ** 2);
      position.push(x, over, z);
    }
    if (rows++ > 0) {
      const n = cols + 1;
      for (let k = 0; k < cols; k++) {
        const [a, b] = [(rows - 2) * n + k, (rows - 1) * n + k];
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    if (i === f.to) break;
  }
  const count = position.length / 3;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('road', new BufferAttribute(new Float32Array(count * 3).map((_, i) => [99, 0, 4][i % 3] ?? 0), 3));
  g.setAttribute('splat', new BufferAttribute(new Float32Array(count * 4), 4));
  g.setAttribute('sand', new BufferAttribute(new Float32Array(count), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Stone front with an arched opening, facing -Z. */
function portal(half: number): BufferGeometry {
  const w = half + TUNNEL.wall;
  const wide = w + PORTAL.side;
  const front = new Shape();
  front.moveTo(-wide, -1.5);
  front.lineTo(wide, -1.5);
  front.lineTo(wide, PORTAL.height - 1.6);
  front.lineTo(wide * 0.62, PORTAL.height);
  front.lineTo(-wide * 0.62, PORTAL.height);
  front.lineTo(-wide, PORTAL.height - 1.6);
  const hole = new Path();
  hole.moveTo(-w, -1.4);
  hole.lineTo(-w, WALL);
  for (let k = 1; k <= 16; k++) {
    const a = Math.PI * (1 - k / 16);
    hole.lineTo(Math.cos(a) * w, WALL + Math.sin(a) * VAULT);
  }
  hole.lineTo(w, -1.4);
  front.holes.push(hole);
  return new ExtrudeGeometry(front, { depth: PORTAL.thick, bevelEnabled: false });
}

export class Tunnels {
  private readonly inside: Material;
  private readonly stone: Material;

  constructor(
    private readonly ground: Material,
    noise: DataTexture,
  ) {
    const place = attribute<'vec3'>('along', 'vec3');
    const at = place.xy;
    const lamp = abs(fract(at.x.div(LAMPS)).sub(0.5)).mul(LAMPS);
    const grain = texture(noise, at.mul(0.17)).r;
    const m = new MeshStandardNodeMaterial({ roughness: 0.85 });
    const soot = smoothstep(1.2, 0.1, at.y).mul(0.5);
    // A pale band at the height of the headlights guides the driver.
    const band = smoothstep(0.95, 1, at.y).mul(smoothstep(1.25, 1.2, at.y));
    m.colorNode = mix(mix(color('#6d675e'), color('#48433c'), soot.add(grain.mul(0.5)).clamp(0, 1)), color('#d8d2c2'), band.mul(0.7)).mul(
      // Daylight only reaches the first metres, also when seen from outside.
      smoothstep(16, 0, place.z).mul(0.72).add(0.28),
    );
    // Lamps hang at the foot of the vault, and light the wall around them.
    const height = abs(at.y.sub(WALL + 0.35));
    const strip = smoothstep(0.75, 0.65, lamp).mul(smoothstep(0.1, 0.06, height));
    const pool = lamp.mul(lamp).mul(0.09).add(height.mul(height).mul(0.32)).negate().exp();
    m.emissiveNode = color('#ffb765').mul(strip.mul(5).add(pool.mul(float(0.3).add(grain.mul(0.12)))));
    this.inside = m;
    const blocks = snowCovered(new MeshStandardNodeMaterial({ color: '#8f877a', roughness: 0.95 }));
    const p = positionWorld;
    const row = fract(p.y.div(0.55));
    const shift = p.y.div(0.55).floor().mod(2).mul(0.5);
    const column = fract(p.x.add(p.z).div(1.15).add(shift));
    const joint = smoothstep(0.04, 0.08, row).mul(smoothstep(0.02, 0.045, column));
    blocks.colorNode = mix(color('#5d564c'), mix(color('#7f776a'), color('#a59c8c'), texture(noise, p.xy.add(p.z).mul(0.11)).g), joint).mul(float(1).add(ENV.snow.mul(0.12)));
    this.stone = blocks;
  }

  build(stage: Stage, f: Feature): Mesh[] {
    const { route } = stage;
    const cover = new Mesh(cap(stage, f), this.ground);
    const vault = new Mesh(lining(stage, f), this.inside);
    // The vault keeps the sun out: its outside faces up, and shadows are cast by back faces.
    vault.castShadow = vault.receiveShadow = cover.receiveShadow = true;
    const half = route.half(f.from);
    const fronts = [f.from, f.to].map((i, n) => {
      const mesh = new Mesh(portal(half), this.stone);
      mesh.position.set(route.x(i), route.y(i), route.z(i));
      mesh.rotation.y = route.headingAt(i) + (n ? Math.PI : 0);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.translateZ(-PORTAL.thick / 2);
      return mesh;
    });
    return [cover, vault, ...fronts];
  }
}
