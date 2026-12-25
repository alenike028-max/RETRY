import { Euler, Group, type Material, Matrix4, Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { Prop, PropKind, RoadsideItems, StandingCar } from '../world/roadside';
import type { Model } from './assets';
import { buildCar } from './builtCar';
import { campParts } from './campProps';
import { InstancePool } from './instances';
import { merge, type PropPart } from './props';
import { Spectators } from './spectators';

/** Metres within which each thing is drawn. */
const CAR_RANGE = 210;
const PEOPLE_RANGE = 280;
const PROP_RANGE = 480;
const SMALL_RANGE = 200;
const SMALL: ReadonlySet<PropKind> = new Set(['tape', 'cone', 'tyres', 'triangle']);
/** Metres the viewer moves before the choice is made again. */
const STEP = 12;

/** Draws the crowds, cars, and service parks near the viewer. */
export class RoadsideView {
  readonly root = new Group();
  private readonly sections = new Map<string, RoadsideItems>();
  private readonly people = new Spectators();
  private readonly cars: readonly InstancePool[];
  private readonly props = new Map<PropKind, readonly InstancePool[]>();
  private readonly at = new Vector3(Infinity, 0, 0);
  private stale = false;

  constructor(models: readonly (Model | null)[]) {
    const built = carParts(buildCar());
    this.cars = models.map((m) => new InstancePool(m ? carParts(m.scene) : built));
    for (const [kind, variants] of Object.entries(campParts()) as [PropKind, PropPart[][]][]) {
      this.props.set(kind, variants.map((parts) => new InstancePool(parts)));
    }
    this.root.add(this.people.root, ...this.pools().map((p) => p.root));
  }

  add(key: string, items: RoadsideItems): void {
    if (items.people.length + items.cars.length + items.props.length === 0) return;
    this.sections.set(key, items);
    this.stale = true;
  }

  remove(key: string): void {
    if (this.sections.delete(key)) this.stale = true;
  }

  update(eye: Vector3): void {
    if (!this.stale && this.at.distanceToSquared(eye) < STEP * STEP) return;
    this.stale = false;
    this.at.copy(eye);
    const near = <T extends { x: number; z: number }>(list: readonly T[], range: (item: T) => number): T[] =>
      list.filter((i) => (i.x - eye.x) ** 2 + (i.z - eye.z) ** 2 < range(i) ** 2);
    const all = [...this.sections.values()];
    this.people.show(all.flatMap((s) => near(s.people, () => PEOPLE_RANGE)));
    const cars = all.flatMap((s) => near(s.cars, () => CAR_RANGE));
    const props = all.flatMap((s) => near(s.props, (p) => (SMALL.has(p.kind) ? SMALL_RANGE : PROP_RANGE)));
    this.cars.forEach((pool, model) => refill(pool, cars.filter((c) => c.model === model).map(carMatrix)));
    for (const [kind, pools] of this.props) {
      const mine = props.filter((p) => p.kind === kind);
      pools.forEach((pool, i) => refill(pool, mine.filter((p) => p.brand % pools.length === i).map(propMatrix)));
    }
  }

  private pools(): InstancePool[] {
    return [...this.cars, ...[...this.props.values()].flat()];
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
function carParts(root: Group): PropPart[] {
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
    material: plainFinish(source),
  }));
}

function plainFinish(source: MeshStandardNodeMaterial): Material {
  const { name } = source;
  const paint = /wrc_2017_body|car_paint|^paint$/.test(name);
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
