import { attribute, cameraPosition, cameraViewMatrix, float, instanceIndex, mix, normalWorld, positionGeometry, positionLocal, sin, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import {
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  Quaternion,
  type Texture,
  Vector3,
} from 'three/webgpu';
import type { Plant, PlantKind, Tile } from '../world/tile';
import type { Model } from './assets';
import { ENV } from './environment';
import { DETAIL_LAYER } from './instances';
import { type PropPart, rockPart } from './props';

/** Which model a plant uses. Rocks come in several shapes. */
type Shape = PlantKind | `rock_${number}`;

/** Atlas column and height in metres at scale 1. Bushes reuse a small tree. */
const BILLBOARDS: Readonly<Partial<Record<PlantKind, readonly [column: number, size: number]>>> = {
  tree_a: [0, 8.72],
  tree_b: [1, 7.45],
  spruce: [2, 10.64],
  bush: [1, 1.9],
};
const FAR_TREES = 9000;
const NEAR_TREES = 700;
const ROCKS = 200;
const GRASS = 9000;
const UP = new Vector3(0, 1, 0);

/** Trees, bushes, rocks, and grass. Close plants are models, distant ones are flat pictures. */
export class Vegetation {
  readonly root = new Group();
  treeRange = 85;
  grassRange = 48;
  private readonly tiles = new Map<string, Tile>();
  private readonly models = new Map<Shape, InstancedMesh[]>();
  private readonly rocks: number;
  private readonly grass: InstancedMesh[] = [];
  private readonly far: Mesh;
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly farGeometry: InstancedBufferGeometry;
  private readonly at = new Vector3(Infinity, 0, 0);
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly turn = new Quaternion();
  private readonly scale = new Vector3();
  private stale = false;

  constructor(plants: Model | null, atlas: Texture, rocks: readonly PropPart[]) {
    const instanced = (part: PropPart, capacity: number, shadows: boolean): InstancedMesh => {
      const mesh = new InstancedMesh(part.geometry, part.material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      // Only grass casts none.
      if (!shadows) mesh.layers.set(DETAIL_LAYER);
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.root.add(mesh);
      return mesh;
    };
    const part = (name: string): PropPart[] => {
      const parts: PropPart[] = [];
      plants?.scene.getObjectByName(name)?.traverse((o) => {
        if (o instanceof Mesh) parts.push({ geometry: o.geometry, material: foliage(o.material as MeshStandardNodeMaterial, /^grass/.test(name)) });
      });
      return parts;
    };
    for (const kind of ['tree_a', 'tree_b', 'spruce', 'bush'] as const) {
      const source = kind === 'bush' ? 'tree_b' : kind;
      this.models.set(kind, part(source).map((p) => instanced(p, NEAR_TREES, true)));
    }
    const shapes = rocks.length > 0 ? rocks : [rockPart()];
    this.rocks = shapes.length;
    shapes.forEach((shape, i) => this.models.set(`rock_${i}`, [instanced(shape, ROCKS, true)]));
    for (const name of ['grass_a', 'grass_b']) this.grass.push(...part(name).map((p) => instanced(p, GRASS / 2, false)));

    const quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.farGeometry = new InstancedBufferGeometry();
    this.farGeometry.setAttribute('position', quad.getAttribute('position'));
    this.farGeometry.setAttribute('normal', quad.getAttribute('normal'));
    this.farGeometry.setAttribute('uv', quad.getAttribute('uv'));
    this.farGeometry.setIndex(quad.getIndex());
    this.place = new InstancedBufferAttribute(new Float32Array(FAR_TREES * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.look = new InstancedBufferAttribute(new Float32Array(FAR_TREES * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.farGeometry.setAttribute('place', this.place);
    this.farGeometry.setAttribute('look', this.look);
    this.farGeometry.instanceCount = 0;
    this.far = new Mesh(this.farGeometry, billboards(atlas));
    this.far.frustumCulled = false;
    this.root.add(this.far);
  }

  add(tile: Tile): void {
    this.tiles.set(tile.key, tile);
    this.stale = true;
  }

  remove(key: string): void {
    if (this.tiles.delete(key)) this.stale = true;
  }

  /** Sorts plants into near and far again when the viewer has moved. */
  update(eye: Vector3): void {
    const moved = this.at.distanceToSquared(eye) > 36;
    if (!moved && !this.stale) return;
    this.stale = false;
    this.at.copy(eye);
    const counts = new Map<Shape, number>();
    const range = this.treeRange ** 2;
    let far = 0;
    let tufts = 0;
    for (const tile of this.tiles.values()) {
      const gap = Math.hypot(
        Math.max(0, tile.x - eye.x, eye.x - tile.x - tile.size),
        Math.max(0, tile.z - eye.z, eye.z - tile.z - tile.size),
      );
      for (const p of tile.plants) {
        const d = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
        const board = BILLBOARDS[p.kind];
        if (d < range || !board) {
          if (d < range * 4) this.addModel(p, counts);
        } else if (far < FAR_TREES) {
          this.place.setXYZW(far, p.x, p.y, p.z, board[1] * p.scale);
          this.look.setXY(far++, board[0], p.yaw);
        }
      }
      if (gap < this.grassRange) tufts = this.addGrass(tile, eye, tufts);
    }
    for (const [kind, meshes] of this.models) {
      for (const mesh of meshes) {
        mesh.count = counts.get(kind) ?? 0;
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.grass.forEach((mesh, i) => {
      mesh.count = Math.min(GRASS / 2, Math.floor((tufts + 1 - i) / 2));
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    });
    this.farGeometry.instanceCount = far;
    this.far.visible = far > 0;
    this.place.needsUpdate = this.look.needsUpdate = true;
  }

  private addModel(p: Plant, counts: Map<Shape, number>): void {
    const shape: Shape = p.kind === 'rock' ? `rock_${Math.floor(p.yaw * 50) % this.rocks}` : p.kind;
    const n = counts.get(shape) ?? 0;
    if (n >= (p.kind === 'rock' ? ROCKS : NEAR_TREES)) return;
    counts.set(shape, n + 1);
    const s = p.scale * (p.kind === 'bush' ? 0.26 : 1);
    this.position.set(p.x, p.y, p.z);
    this.turn.setFromAxisAngle(UP, p.yaw);
    this.matrix.compose(this.position, this.turn, this.scale.set(s, p.kind === 'bush' ? s * 0.85 : s, s));
    for (const mesh of this.models.get(shape) ?? []) mesh.setMatrixAt(n, this.matrix);
  }

  private addGrass(tile: Tile, eye: Vector3, tufts: number): number {
    const { grass } = tile;
    if (this.grass.length < 2) return tufts;
    for (let i = 0; i < grass.length; i += 4) {
      const [x = 0, y = 0, z = 0, size = 1] = grass.subarray(i, i + 4);
      const d = Math.hypot(x - eye.x, z - eye.z);
      if (d > this.grassRange || tufts >= GRASS) continue;
      // Shrinks toward the edge of the range, so tufts do not pop in.
      const s = size * Math.min(1, (this.grassRange - d) / 10);
      this.turn.setFromAxisAngle(UP, i * 2.4);
      this.matrix.compose(this.position.set(x, y, z), this.turn, this.scale.set(s * 0.6, s * 0.55, s * 0.6));
      this.grass[tufts % 2]?.setMatrixAt(Math.floor(tufts / 2), this.matrix);
      tufts++;
    }
    return tufts;
  }
}

/** Leaves that sway, take on the season's colour, and catch snow. */
function foliage(source: MeshStandardNodeMaterial, grass: boolean): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: DoubleSide });
  const leafy = source.name !== 'Bark';
  if (leafy) m.alphaTest = 0.38;
  else m.side = source.side;
  if (source.map) {
    const texel = texture(source.map, uv());
    const own = leafy ? texel.rgb.mul(ENV.leaf).mul(grass ? 0.5 : source.name === 'Needles' ? 1.7 : 0.8) : texel.rgb;
    const lying = ENV.snow.mul(smoothstep(leafy ? -0.45 : 0.25, 0.7, normalWorld.y)).mul(0.88);
    m.colorNode = vec4(mix(own, vec3(0.88, 0.92, 0.96), lying), texel.a);
  }
  if (leafy) {
    // Light foliage as a soft volume instead of as separate cards.
    m.normalNode = cameraViewMatrix.mul(vec4(normalWorld.mul(0.45).add(vec3(0, 0.75, 0)).normalize(), 0)).xyz;
  }
  const gust = ENV.wind.length().mul(0.006).add(0.012);
  const phase = ENV.clock.mul(1.7).add(float(instanceIndex).mul(1.7));
  const bend = sin(phase).add(sin(phase.mul(2.3)).mul(0.4)).mul(gust).mul(grass ? positionLocal.y.mul(2.2) : positionLocal.y.mul(positionLocal.y).mul(0.045));
  m.positionNode = positionLocal.add(vec3(bend, 0, bend.mul(0.6)));
  return m;
}

function billboards(atlas: Texture): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.95, side: DoubleSide, alphaTest: 0.35 });
  const place = attribute<'vec4'>('place', 'vec4');
  const look = attribute<'vec2'>('look', 'vec2');
  const away = cameraPosition.sub(place.xyz).mul(vec3(1, 0, 1)).normalize();
  const right = vec3(away.z, 0, away.x.negate());
  m.positionNode = place.xyz.add(right.mul(positionGeometry.x).mul(place.w)).add(vec3(0, 1, 0).mul(positionGeometry.y).mul(place.w));
  const texel = texture(atlas, vec2(uv().x.add(look.x).div(3), uv().y));
  const shade = sin(look.y.mul(7)).mul(0.14).add(0.86);
  const isSpruce = smoothstep(1.4, 1.6, look.x);
  const own = texel.rgb.mul(ENV.leaf).mul(shade).mul(mix(float(0.62), float(1.35), isSpruce));
  m.colorNode = vec4(mix(own, vec3(0.85, 0.9, 0.95), ENV.snow.mul(smoothstep(0, 0.22, texel.g.add(uv().y.mul(0.15)))).mul(0.82)), texel.a);
  m.normalNode = cameraViewMatrix.mul(vec4(away.mul(0.5).add(vec3(0, 0.85, 0)).normalize(), 0)).xyz;
  return m;
}
