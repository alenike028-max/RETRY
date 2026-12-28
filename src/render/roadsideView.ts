import { Euler, Group, type Material, Matrix4, Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, type Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { type Prop, type PropKind, RALLY_LOOKS, type RoadsideItems, type StandingCar } from '../world/roadside';
import type { Model } from './assets';
import { buildCar } from './builtCar';
import { campParts, type KindParts } from './campProps';
import { InstancePool } from './instances';
import { merge, type PropPart } from './props';
import { snowCovered } from './snow';
import { NightCrowd } from './nightCrowd';
import { Spectators } from './spectators';

/** Nodes of the visitors' model, in the order of their looks. */
const VISITORS = ['hatchback', 'van', 'offroad', 'pickup'] as const;

export interface ParkedModels {
  readonly rally: readonly (Model | null)[];
  readonly visitors: Model | null;
  readonly camp: Model | null;
  readonly people: Model | null;
  readonly scenery: Model | null;
}

/** Metres within which each thing is drawn. */
const CAR_RANGE = 210;
const PEOPLE_RANGE = 280;
const PROP_RANGE = 480;
const SMALL_RANGE = 200;
const SMALL: ReadonlySet<PropKind> = new Set(['tape', 'cone', 'tyres', 'triangle', 'chest', 'generator', 'crate', 'barrel', 'sign', 'fox', 'goat', 'bighorn']);
/** Metres the viewer moves before the choice is made again. */
const STEP = 12;

/** Draws the crowds, cars, and service parks near the viewer. */
export class RoadsideView {
  readonly root = new Group();
  readonly night = new NightCrowd();
  private readonly sections = new Map<string, RoadsideItems>();
  private readonly people: Spectators;
  private readonly cars: readonly InstancePool[];
  /** Pools for each sponsor, and one for the parts that all sponsors share. */
  private readonly props = new Map<PropKind, { readonly variants: readonly InstancePool[]; readonly shared: InstancePool }>();
  private readonly at = new Vector3(Infinity, 0, 0);
  private stale = false;
  private reach = 1;

  /** `rally` follows the order of the looks. `visitors` holds one node for each ordinary car. */
  constructor({ rally, visitors, camp, people, scenery }: ParkedModels) {
    this.people = new Spectators(people);
    const built = carParts(buildCar());
    const looks = rally.map((m) => (m ? carParts(m.scene) : built));
    if (looks.length !== RALLY_LOOKS) throw new Error('Wrong number of rally cars');
    for (const name of VISITORS) {
      const car = visitors?.scene.getObjectByName(name);
      looks.push(car ? carParts(car) : built);
    }
    this.cars = looks.map((parts) => new InstancePool(parts, true, true));
    for (const [kind, { variants, shared }] of Object.entries(campParts(camp, scenery)) as [PropKind, KindParts][]) {
      this.props.set(kind, { variants: variants.map((parts) => new InstancePool(parts, !SMALL.has(kind), true)), shared: new InstancePool(shared, !SMALL.has(kind), true) });
    }
    this.root.add(this.people.root, this.night.root, ...this.pools().map((p) => p.root));
  }

  add(key: string, items: RoadsideItems): void {
    if (items.people.length + items.cars.length + items.props.length === 0) return;
    this.sections.set(key, items);
    this.stale = true;
  }

  remove(key: string): void {
    if (this.sections.delete(key)) this.stale = true;
  }

  /** Share of the usual distances at which things are drawn. */
  set range(share: number) {
    if (share === this.reach) return;
    this.reach = share;
    this.stale = true;
  }

  update(eye: Vector3): void {
    if (!this.stale && this.at.distanceToSquared(eye) < STEP * STEP) return;
    this.stale = false;
    this.at.copy(eye);
    const near = <T extends { x: number; z: number }>(list: readonly T[], range: (item: T) => number): T[] =>
      list.filter((i) => (i.x - eye.x) ** 2 + (i.z - eye.z) ** 2 < (range(i) * this.reach) ** 2);
    const all = [...this.sections.values()];
    const people = all.flatMap((s) => near(s.people, () => PEOPLE_RANGE));
    this.people.show(people, eye);
    this.night.show(people);
    const cars = all.flatMap((s) => near(s.cars, () => CAR_RANGE));
    const props = all.flatMap((s) => near(s.props, (p) => (SMALL.has(p.kind) ? SMALL_RANGE : PROP_RANGE)));
    this.cars.forEach((pool, model) => refill(pool, cars.filter((c) => c.model === model).map(carMatrix)));
    for (const [kind, { variants, shared }] of this.props) {
      const mine = props.filter((p) => p.kind === kind);
      refill(shared, mine.map(propMatrix));
      variants.forEach((pool, i) => refill(pool, mine.filter((p) => p.brand % variants.length === i).map(propMatrix)));
    }
  }

  private pools(): InstancePool[] {
    return [...this.cars, ...[...this.props.values()].flatMap((p) => [...p.variants, p.shared])];
  }
}

function refill(pool: InstancePool, matrices: Matrix4[]): void {
  pool.delete('near');
  pool.set('near', matrices);
  pool.flush();
}

const ONE = new Vector3(1, 1, 1);
const carMatrix = (c: StandingCar): Matrix4 =>
  new Matrix4().compose(new Vector3(c.x, c.y, c.z), new Quaternion().setFromEuler(new Euler(c.pitch, c.yaw, c.roll, 'YXZ')), ONE);
const propMatrix = (p: Prop): Matrix4 =>
  new Matrix4().compose(new Vector3(p.x, p.y, p.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.yaw), ONE);

/** Joins a car's meshes by material, so each parked car costs few draw calls. */
const carParts = (root: Object3D): PropPart[] => joined(root, (source) => snowCovered(plainFinish(source)));

/** The same for scenery, whose materials are all matt. */
export const plainParts = (root: Object3D): PropPart[] =>
  joined(root, ({ map, color, alphaTest }) => snowCovered(new MeshStandardNodeMaterial({ map, color, alphaTest, roughness: 0.85 })));

function joined(root: Object3D, finish: (source: MeshStandardNodeMaterial) => Material): PropPart[] {
  root.updateMatrixWorld(true);
  const groups = new Map<string, { source: MeshStandardNodeMaterial; meshes: Mesh[] }>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const source = o.material as MeshStandardNodeMaterial;
    const group = groups.get(source.uuid);
    if (group) group.meshes.push(o);
    else groups.set(source.uuid, { source, meshes: [o] });
  });
  return [...groups.values()].map(({ source, meshes }) => ({
    geometry: merge(
      meshes.map((m) => {
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        return g;
      }),
    ),
    material: finish(source),
  }));
}

function plainFinish(source: MeshStandardNodeMaterial): MeshStandardNodeMaterial {
  const { name } = source;
  const paint = /wrc_2017_body|car_paint|^paint/.test(name);
  const glass = name === 'darkglass';
  const m = paint || glass ? new MeshPhysicalNodeMaterial({ clearcoat: 0.8, clearcoatRoughness: 0.1 }) : new MeshStandardNodeMaterial();
  m.name = name;
  m.color.copy(source.color);
  m.map = source.map;
  m.side = source.side;
  m.alphaTest = source.alphaTest;
  m.roughness = glass ? 0.08 : paint ? 0.42 : /tire/.test(name) ? 0.92 : 0.6;
  m.metalness = /rim|disc|exhaust|caliper/.test(name) ? 0.5 : 0.08;
  return m;
}
