import { cameraViewMatrix, color, mix, positionWorld, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  type DataTexture,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  Quaternion,
  type Texture,
  Vector3,
} from 'three/webgpu';
import { type BarrierKind, type Feature, type River, riverCentre, type Route } from '../world/route';
import { RIVER_HALF_LENGTH, type Stage } from '../world/stage';
import type { Chunk } from '../world/streamer';
import { type BarrierSegment, FAR_SIZE, NEAR_SIZE, type Section, SECTION, type SignKind, type Tile } from '../world/tile';
import type { Model } from './assets';
import { oneOfEach } from './effects';
import { ENV } from './environment';
import { createGroundMaterial } from './groundMaterial';
import { DETAIL_LAYER, InstancePool, isDistant } from './instances';
import { barrierParts, type PropPart, signParts } from './props';
import { snowCovered } from './snow';
import { Tunnels } from './tunnel';
import type { Dust } from './dust';
import { type ParkedModels, plainParts, RoadsideView } from './roadsideView';
import { Vegetation } from './vegetation';

const SIGNS: readonly SignKind[] = ['left', 'right', 'hairpinLeft', 'hairpinRight', 'jump', 'crest', 'narrow', 'animals', 'ford', 'bridge', 'tunnel', 'village'];
/** The walls of a tunnel are drawn with the tunnel. */
type DrawnBarrier = Exclude<BarrierKind, 'tunnel'>;
const SKIRT = 7;
/** Coarse terrain is lowered under the fine tiles around the road. */
const FAR_SINK = 7;
const NEAR_REACH = 78;
const OFF_ROAD = 99;

/** Size of the stone bridge model: its length, half the space between the parapets, and the height of its roadway. */
const BRIDGE = { length: 55.5, inside: 3.85, road: 13.05 };

function rockParts(scenery: Model | null): PropPart[] {
  return [0, 1, 2, 3, 4].flatMap((i) => {
    const rock = scenery?.scene.getObjectByName(`rock_${i}`);
    return rock ? plainParts(rock).slice(0, 1) : [];
  });
}

function railParts(scenery: Model | null): PropPart[] | null {
  const rail = scenery?.scene.getObjectByName('rail');
  // The beams of the model stand beside its middle.
  return rail ? plainParts(rail).map(({ geometry, material }) => ({ geometry: geometry.translate(0.18, 0, 0), material })) : null;
}

/** Draws the chunks that the streamer loads. */
export class Landscape {
  readonly root = new Group();
  readonly plants: Vegetation;
  private readonly roadside: RoadsideView;
  private stage: Stage | null = null;
  private readonly ground: MeshStandardNodeMaterial;
  private readonly water: MeshPhysicalNodeMaterial;
  private readonly meshes = new Map<string, Mesh[]>();
  private readonly barriers: Record<DrawnBarrier, InstancePool>;
  private readonly tunnels: Tunnels;
  private readonly signs = new Map<SignKind, InstancePool>();
  private readonly decks: InstancePool;
  /** Stone bridges. Without their model, plain slabs carry the road. */
  private readonly bridges: InstancePool | null;
  private readonly indices = new Map<number, BufferAttribute>();

  constructor(noise: DataTexture, detail: DataTexture, plants: Model | null, atlas: Texture, parked: ParkedModels) {
    this.ground = createGroundMaterial(noise, detail);
    this.water = waterMaterial(noise);
    this.tunnels = new Tunnels(this.ground, noise);
    const { scenery } = parked;
    this.plants = new Vegetation(plants, atlas, rockParts(scenery));
    this.roadside = new RoadsideView(parked);
    const parts = barrierParts();
    this.barriers = {
      rail: new InstancePool(railParts(scenery) ?? parts.rail),
      concrete: new InstancePool(parts.concrete),
      wood: new InstancePool(parts.wood),
      bridge: new InstancePool(parts.bridge),
    };
    for (const kind of SIGNS) this.signs.set(kind, new InstancePool(signParts(kind)));
    const bridge = scenery?.scene.getObjectByName('bridge');
    this.bridges = bridge ? new InstancePool(plainParts(bridge)) : null;
    if (this.bridges) this.root.add(this.bridges.root);
    const concrete = snowCovered(new MeshStandardNodeMaterial({ color: '#8d8a83', roughness: 0.9 }));
    this.decks = new InstancePool([{ geometry: new BoxGeometry(1, 1, 1), material: concrete }]);
    this.root.add(this.plants.root, this.roadside.root, this.decks.root, ...Object.values(this.barriers).map((p) => p.root), ...[...this.signs.values()].map((p) => p.root));
  }

  setStage(stage: Stage): void {
    this.stage = stage;
  }

  add({ key, type, data }: Chunk): void {
    if (!this.stage) return;
    if (type === 'tile') {
      this.show(key, this.tileGeometry(data, this.stage.route), this.ground, data.type === 'near');
      this.plants.add(data);
      return;
    }
    if (data.index.length > 0) this.show(key, sectionGeometry(data, this.stage.route), this.ground, true);
    this.addObjects(data, this.stage);
    this.roadside.add(key, data);
  }

  remove({ key, type, data }: Chunk): void {
    for (const mesh of this.meshes.get(key) ?? []) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.meshes.delete(key);
    if (type === 'tile') {
      this.plants.remove(data.key);
      return;
    }
    for (const pool of this.pools()) pool.delete(key);
    this.roadside.remove(key);
  }

  /** Share of the usual distances at which roadside things are drawn. */
  set range(share: number) {
    this.roadside.range = share;
  }

  update(eye: Vector3): void {
    for (const list of this.meshes.values()) {
      for (const mesh of list) {
        const bounds = (mesh.geometry as BufferGeometry).boundingSphere;
        mesh.layers.set(bounds && isDistant(bounds, eye) ? DETAIL_LAYER : 0);
      }
    }
    for (const pool of this.pools()) pool.flush();
    this.plants.update(eye);
    this.roadside.update(eye);
  }

  /** Flares and phones of the crowd. */
  lightCrowd(dt: number, night: number, eye: Vector3, dust: Dust): void {
    this.roadside.night.update(dt, night, eye, dust);
  }

  /** One of each tunnel and river that the stage has further along. The caller frees their geometry. */
  samples(): Mesh[] {
    const { stage } = this;
    return stage ? oneOfEach(stage.route.features, (f) => this.featureMeshes(stage, f)) : [];
  }

  private featureMeshes(stage: Stage, f: Feature): Mesh[] {
    const built = f.kind === 'tunnel' ? this.tunnels.build(stage, f) : [];
    if (!f.river) return built;
    const mesh = new Mesh(riverGeometry(f.river), this.water);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    return [...built, mesh];
  }

  private pools(): InstancePool[] {
    return [...Object.values(this.barriers), ...this.signs.values(), this.decks, ...(this.bridges ? [this.bridges] : [])];
  }

  private show(key: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial, shadows: boolean): void {
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = shadows;
    // Ground is built in place and never moves.
    mesh.matrixAutoUpdate = false;
    this.root.add(mesh);
    const list = this.meshes.get(key);
    if (list) list.push(mesh);
    else this.meshes.set(key, [mesh]);
  }

  private addObjects(s: Section, stage: Stage): void {
    const euler = new Euler();
    const turn = new Quaternion();
    const one = new Vector3(1, 1, 1);
    const at = (x: number, y: number, z: number, yaw: number, pitch = 0, scale = one): Matrix4 =>
      new Matrix4().compose(new Vector3(x, y, z), turn.setFromEuler(euler.set(pitch, yaw, 0, 'YXZ')).clone(), scale);
    for (const kind of Object.keys(this.barriers) as DrawnBarrier[]) {
      // The stone bridge has parapets of its own.
      if (kind === 'bridge' && this.bridges) continue;
      // The front of a barrier faces the road.
      const facing = (b: BarrierSegment): Matrix4 => {
        const size = new Vector3(1, 1, b.length / 2);
        return b.side > 0 ? at(b.x, b.y, b.z, b.yaw, b.pitch, size) : at(b.x, b.y, b.z, b.yaw + Math.PI, -b.pitch, size);
      };
      this.barriers[kind].set(s.key, s.barriers.filter((b) => b.kind === kind).map(facing));
    }
    for (const [kind, pool] of this.signs) {
      pool.set(s.key, s.signs.filter((sign) => sign.kind === kind).map((sign) => at(sign.x, sign.y, sign.z, sign.yaw)));
    }
    const { route } = stage;
    const from = s.number * SECTION;
    const slabs = (this.bridges ? [] : s.decks).map((d) => at(d.x, d.y - 0.47, d.z, d.yaw, 0, new Vector3(d.width, 0.86, 2.05)));
    for (const f of route.features) {
      if (f.from < from || f.from >= from + SECTION) continue;
      const built = this.featureMeshes(stage, f);
      if (built.length > 0) {
        this.root.add(...built);
        this.meshes.set(s.key, [...(this.meshes.get(s.key) ?? []), ...built]);
      }
      if (!f.river) continue;
      if (f.kind !== 'bridge') continue;
      if (this.bridges) {
        const i = (f.from + f.to) / 2;
        const inside = route.half(i) + 0.62;
        const span = new Vector3(inside / BRIDGE.inside, 1, (f.to - f.from + 12) / BRIDGE.length);
        this.bridges.set(s.key, [at(route.x(i), route.y(i) - BRIDGE.road - 0.05, route.z(i), route.headingAt(i), 0, span)]);
        continue;
      }
      for (const i of [f.from + 15, f.to - 15]) {
        for (const side of [1, -1]) {
          const h = route.headingAt(i);
          const offset = side * (route.half(i) - 0.7);
          const pillar = new Vector3(0.9, 9, 0.9);
          slabs.push(at(route.x(i) + Math.cos(h) * offset, route.y(i) - 5.2, route.z(i) - Math.sin(h) * offset, h, 0, pillar));
        }
      }
    }
    this.decks.set(s.key, slabs);
  }

  private tileGeometry(tile: Tile, route: Route): BufferGeometry {
    const n = tile.cells + 1;
    const cell = tile.size / tile.cells;
    const rim = n * 4;
    const total = n * n + rim;
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const road = new Float32Array(total * 3);
    normal.set(tile.normals);
    const covered = tile.type === 'far' ? coverage(tile, route) : null;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const drop = covered ? (covered(tile.x + i * cell, tile.z + j * cell) ? FAR_SINK : 0) : (tile.sunk[k] ?? 0);
        position.set([tile.x + i * cell, (tile.heights[k] ?? 0) - drop, tile.z + j * cell], k * 3);
      }
    }
    // A curtain around the edge hides cracks between tiles of different detail.
    for (let i = 0; i < n; i++) {
      [i, (n - 1) * n + i, i * n, i * n + n - 1].forEach((from, side) => {
        const to = (n * n + side * n + i) * 3;
        position.set([position[from * 3] ?? 0, (position[from * 3 + 1] ?? 0) - SKIRT, position[from * 3 + 2] ?? 0], to);
        normal.set(normal.subarray(from * 3, from * 3 + 3), to);
      });
    }
    for (let k = 0; k < total; k++) road.set([OFF_ROAD, 0, 4], k * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('normal', new BufferAttribute(normal, 3));
    g.setAttribute('road', new BufferAttribute(road, 3));
    g.setAttribute('splat', new BufferAttribute(new Float32Array(total * 4), 4));
    g.setAttribute('sand', new BufferAttribute(new Float32Array(total), 1));
    g.setIndex(this.tileIndex(tile.cells));
    g.computeBoundingSphere();
    return g;
  }

  private tileIndex(cells: number): BufferAttribute {
    const known = this.indices.get(cells);
    if (known) return known;
    const n = cells + 1;
    const index: number[] = [];
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const a = j * n + i;
        index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    }
    for (let i = 0; i < cells; i++) {
      [[i, 1], [(n - 1) * n + i, 1], [i * n, n], [i * n + n - 1, n]].forEach(([a = 0, step = 0], side) => {
        const low = n * n + side * n + i;
        const quad = side === 0 || side === 3 ? [a, a + step, low, a + step, low + 1, low] : [a, low, a + step, a + step, low, low + 1];
        index.push(...quad);
      });
    }
    const attribute = new BufferAttribute(new Uint32Array(index), 1);
    this.indices.set(cells, attribute);
    return attribute;
  }
}

/** Tells which corners of a coarse tile lie fully under fine tiles. */
function coverage(tile: Tile, route: Route): (x: number, z: number) => boolean {
  const cells = new Set<string>();
  const cell = (v: number): number => Math.floor(v / NEAR_SIZE);
  const to = route.indexAtZ(tile.z + FAR_SIZE + 160);
  for (let i = route.indexAtZ(tile.z - 160); i < to; i += 16) {
    for (let ix = cell(route.x(i) - NEAR_REACH + 8); ix <= cell(route.x(i) + NEAR_REACH - 8); ix++) {
      for (let iz = cell(route.z(i) - NEAR_REACH + 8); iz <= cell(route.z(i) + NEAR_REACH - 8); iz++) cells.add(`${ix}:${iz}`);
    }
  }
  return (x, z) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([dx = 0, dz = 0]) => cells.has(`${cell(x + dx)}:${cell(z + dz)}`));
}

function sectionGeometry(s: Section, route: Route): BufferGeometry {
  const count = s.sand.length;
  const road = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) {
    const along = s.road[k * 2 + 1] ?? 0;
    road.set([s.road[k * 2] ?? 0, along, route.half(along)], k * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(s.position, 3));
  g.setAttribute('normal', new BufferAttribute(s.normal, 3));
  g.setAttribute('road', new BufferAttribute(road, 3));
  g.setAttribute('splat', new BufferAttribute(s.splat, 4));
  g.setAttribute('sand', new BufferAttribute(s.sand, 1));
  g.setIndex(new BufferAttribute(s.index, 1));
  g.computeBoundingSphere();
  return g;
}

function riverGeometry(river: River): BufferGeometry {
  const step = 6;
  const rows = Math.floor((RIVER_HALF_LENGTH * 2) / step);
  const width = river.halfWidth + river.bank * 0.7;
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const x = river.x - RIVER_HALF_LENGTH + r * step;
    const z = riverCentre(river, x);
    for (const side of [-1, 1]) {
      position.push(x, river.level, z + side * width);
      normal.push(0, 1, 0);
    }
    if (r < rows) index.push(r * 2, r * 2 + 1, r * 2 + 2, r * 2 + 2, r * 2 + 1, r * 2 + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(index);
  return g;
}

function waterMaterial(noise: DataTexture): MeshPhysicalNodeMaterial {
  const at = positionWorld.xz;
  const flow = ENV.clock;
  const ripple = (scale: number, dx: number, dz: number) => texture(noise, at.mul(1 / scale).add(vec2(flow.mul(dx), flow.mul(dz)))).rg.sub(0.5);
  const waves = ripple(7, 0.09, 0.012).add(ripple(3.1, 0.16, -0.03).mul(0.6)).add(ripple(19, 0.03, 0).mul(0.8));
  const normal = vec3(waves.x.mul(0.22), 1, waves.y.mul(0.22)).normalize();
  const m = new MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, metalness: 0, roughness: 0.05 });
  const foam = smoothstep(0.72, 0.95, texture(noise, at.mul(1 / 13).add(vec2(flow.mul(0.14), 0))).g);
  m.colorNode = mix(mix(color('#17373a'), color('#9fb4b6'), ENV.snow.mul(0.6)), color('#dfe8e8'), foam.mul(0.4));
  m.opacityNode = mix(0.8, 0.95, foam);
  m.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz;
  return m;
}
