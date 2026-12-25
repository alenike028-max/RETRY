import { attribute, color, distance, float, mix, positionGeometry, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
  Object3D,
  Quaternion,
  Raycaster,
  SpotLight,
  type Texture,
  Vector3,
} from 'three/webgpu';
import { type CarSetup, type CarSpec, type Opening, OPENINGS, type RimStyle } from '../game/cars';
import { CAR } from '../physics/config';
import { type Damage, type DamageState, PART_IDS, type PartId } from '../physics/damage';
import type { WheelState } from '../physics/vehicle';
import type { Model } from './assets';
import { buildCar, createRim } from './builtCar';
import { Arms, Wheel } from './arms';
import { DashDisplay, PART_AXIS, steeringTurn } from './cockpit';
import { Person } from './crew';
import { ENV, setRgb } from './environment';
import { GLOSS } from './smooth';
import { buildEngine } from './engineBay';
import { Lamps } from './lamps';
import { Livery } from './livery';
import { WiperRig } from './wipers';
import { Roadbook } from './roadbook';

const CORNERS = ['fl', 'fr', 'rl', 'rr'] as const;
const AXLE_Y = -0.14;
const MAX_DENT = 0.34;

/** Where each part turns when it comes loose, in the vehicle frame. */
const HINGES: Readonly<Record<PartId, readonly [number, number, number]>> = {
  bumper_front: [0.72, 0.05, 1.8],
  bumper_rear: [-0.72, 0.05, -1.8],
  hood: [0, 0.48, 0.82],
  door_l: [0.82, 0.1, 0.62],
  door_r: [-0.82, 0.1, 0.62],
  wing: [0.5, 0.75, -1.5],
};

/** Radians when fully open. */
const WIDE: Readonly<Record<Opening, number>> = { hood: -0.95, door_l: 1.1, door_r: -1.1 };

interface Dent {
  readonly rest: Float32Array;
  readonly geometry: BufferGeometry;
}

/** Something that has come off the car, ready to become a physics object. */
export interface LoosePiece {
  readonly object: Group;
  readonly half: Vector3;
  readonly wheel: boolean;
}

export interface CarFrame {
  readonly wheels: readonly WheelState[];
  readonly damage: Damage;
  readonly braking: boolean;
  readonly steer: number;
  readonly handbrake: number;
  readonly speed: number;
  readonly gear: number;
  readonly rpm: number;
  /** Position along the route, in metres. */
  readonly index: number;
  readonly lights: boolean;
  /** Strength of the beams, from 0 to 1. */
  readonly beam: number;
  /** Wiper travel, 0 parked to 1 fully across. */
  readonly wiper: number;
  /** Seconds since the last physics step. */
  readonly ahead: number;
  readonly dt: number;
}

/** A car on screen: imported or built, with crew, paint, and visible damage. */
export class CarModel {
  readonly root = new Group();
  readonly ready: boolean;
  private readonly parts = new Map<string, Object3D>();
  private readonly pivots = new Map<PartId, Group>();
  private readonly hubs: { steer: Group; spin: Group; rim: Object3D | null; original: Object3D | null }[] = [];
  private readonly dents: Dent[] = [];
  private readonly steering: Object3D | null;
  private readonly steeringRest = new Quaternion();
  /** Null on the stand-in car, which has no wipers. */
  readonly wipers: WiperRig | null = null;
  private readonly lamps: Lamps;
  /** Lamp over the seats, on while a door is open. */
  private readonly cabin = uniform(0);
  /** How far each part has been opened by hand, 0 to 1. */
  private readonly opened = new Map<Opening, { wanted: number; now: number }>();
  private readonly dirt = uniform(0);
  private readonly paint = uniform(new Vector3());
  private readonly painted = uniform(0);
  private readonly glass: MeshPhysicalNodeMaterial[] = [];
  private readonly beams: SpotLight[] = [];
  private readonly livery = new Livery();
  private readonly lampPod = new Group();
  private readonly crew: { driver: Person; codriver: Person };
  readonly roadbook = new Roadbook();
  private arms: Arms | null = null;
  private readonly display: DashDisplay | null = null;
  private readonly turn = new Quaternion();
  private shake = 0;

  constructor(
    readonly spec: CarSpec,
    model: Model | null,
    person: Model | null,
    private readonly noise: Texture,
  ) {
    this.ready = model !== null || spec.model === undefined;
    this.lamps = new Lamps(spec.lamps);
    this.root.add(this.lamps.root);
    const source = model ? model.scene.clone(true) : buildCar();
    const nodes = [...source.children];
    // Some exporters wrap everything in one extra node.
    const list = nodes.length === 1 && nodes[0] ? [...nodes[0].children] : nodes;
    for (const node of list) this.parts.set(node.name, node);
    const materials = new Map<string, Material>();
    for (const [name, node] of this.parts) {
      node.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const material = o.material as Material;
        // Rims are coloured on their own, even where they share a material with the cabin.
        const own = /^(lights|bumper)/.test(name) ? name : name.startsWith('rim') ? 'rim' : '';
        const key = `${material.uuid}:${own}`;
        let mine = materials.get(key);
        if (!mine) materials.set(key, (mine = this.dress(material as MeshStandardNodeMaterial, name, model !== null)));
        o.material = mine;
        o.castShadow = name !== 'glass';
        o.receiveShadow = true;
      });
      if (!/^(rim|tire|steering|wiper)/.test(name)) this.root.add(node);
    }
    this.prepareDents();
    this.hangParts();
    this.buildWheels();
    this.steering = this.parts.get('steering') ?? null;
    if (this.steering) {
      this.steeringRest.copy(this.steering.quaternion);
      this.root.add(this.steering);
    }
    const arms = ['wiper_a', 'wiper_b'].flatMap((name) => this.parts.get(name) ?? []);
    const glass = this.parts.get('glass');
    if (glass && arms.length > 0) {
      this.wipers = new WiperRig(glass, arms);
      this.root.add(...this.wipers.blades.map((b) => b.root));
    }
    if (model && spec.display) {
      this.display = new DashDisplay(spec.display);
      this.root.add(this.display.mesh);
    }
    if (model && spec.bareBay) this.root.add(buildEngine());
    this.crew = this.seatCrew(person);
    this.addBeams();
    this.addLamps();
  }

  apply(setup: CarSetup): void {
    this.livery.apply(setup);
    // The player's own number takes the place of the one the car came with.
    const stock = setup.number === null && setup.name === '';
    this.root.traverse((o) => {
      if (o instanceof Mesh && (o.material as MeshStandardNodeMaterial).name === 'plate') o.visible = stock;
    });
    this.painted.value = setup.paint ? 1 : 0;
    this.lampPod.visible = setup.lamps;
    // The extra lamps throw the same two beams farther, wider, and brighter.
    for (const beam of this.beams) [beam.distance, beam.angle] = setup.lamps ? [260, 0.5] : [130, 0.42];
    if (setup.paint) setRgb(this.paint.value, setup.paint);
    this.hubs.forEach((_, i) => this.fitRim(i, setup.rims, setup.rimColor));
  }

  /** In the cockpit the driver's own head would block the view. */
  showDriver(visible: boolean): void {
    this.crew.driver.root.visible = visible;
    if (this.arms) this.arms.root.visible = !visible;
    // The lens effects stand in for the windscreen, so the glass itself goes nearly clear.
    for (const glass of this.glass) glass.opacity = visible ? 0.3 : 0.05;
  }

  /** Gives the inside view the driver's arms. */
  addArms(model: Model | null): void {
    const { steering } = this;
    if (!model || !steering || this.arms) return;
    let radius = 0;
    const corner = new Vector3();
    steering.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const spots = (o as Mesh).geometry.getAttribute('position');
      for (let i = 0; i < spots.count; i++) radius = Math.max(radius, Math.hypot(corner.fromBufferAttribute(spots, i).x, corner.z));
    });
    const axis = PART_AXIS.clone().applyQuaternion(this.steeringRest);
    // The bar is as thick as a glove can hold, so the hands close on its middle.
    this.arms = new Arms(model, new Wheel(steering.position.clone(), axis, radius - 0.014), this.spec.hips);
    this.arms.root.visible = false;
    this.root.add(this.arms.root);
  }

  setDirt(amount: number): void {
    this.dirt.value = amount;
  }

  update(f: CarFrame): void {
    f.wheels.forEach((wheel, i) => {
      const hub = this.hubs[i];
      if (!hub) return;
      hub.steer.position.y = CAR.suspension.mountY - wheel.length;
      hub.steer.rotation.y = wheel.steer;
      // Bent suspension leans the wheel.
      hub.steer.rotation.z = Math.sign(CAR.wheels[i]?.x ?? 1) * -0.22 * (f.damage.wheels[i]?.level ?? 0);
      hub.spin.rotation.x = wheel.angle + wheel.spin * f.ahead;
      hub.spin.scale.set(1, wheel.flat ? 0.9 : 1, wheel.flat ? 0.9 : 1);
    });
    const working = f.damage.lamps.map((level) => level < 1);
    this.lamps.update(f.lights, f.braking, working, this.root);
    // The extra lamps sit on the bonnet and go with it.
    const extra = this.lampPod.visible && f.damage.parts.hood.state !== 'off';
    this.beams.forEach((beam, i) => {
      beam.intensity = (extra ? 760 : 260) * f.beam;
      beam.visible = f.lights && (extra || working[i] !== false);
    });
    if (this.steering) {
      this.steering.quaternion.copy(this.steeringRest).multiply(steeringTurn(f.steer, this.turn));
    }
    if (this.arms?.root.visible) this.arms.update(f.dt, f.steer, f.handbrake);
    this.display?.update(f);
    this.wipers?.pose(f.wiper);
    const left = Math.max(0, -f.steer);
    const right = Math.max(0, f.steer);
    this.crew.driver.pose({ drive: 1 - left - right, drive_left: left, drive_right: right });
    this.crew.driver.update(f.dt);
    this.crew.codriver.update(f.dt);
    this.crew.codriver.hold(this.roadbook);
    this.roadbook.update(f.dt, f.index);
    this.swing(f);
  }

  /** Opens or closes a door or the bonnet. Returns whether it is now open. */
  toggle(id: Opening): boolean {
    const part = this.opened.get(id) ?? { wanted: 0, now: 0 };
    part.wanted = this.pivots.has(id) && this.parts.has('interior') ? 1 - part.wanted : 0;
    this.opened.set(id, part);
    return part.wanted === 1;
  }

  /** The door or bonnet that an object belongs to. */
  openingOf(object: Object3D): Opening | null {
    for (let o: Object3D | null = object; o; o = o.parent) {
      const id = OPENINGS.find((k) => this.pivots.get(k) === o);
      if (id) return id;
    }
    return null;
  }

  /** Standing in the service park, with the engine off. */
  stand(dt: number, lights: boolean): void {
    this.lamps.update(lights, false, [true, true], this.root);
    if (!lights) this.lamps.off();
    let door = 0;
    for (const [id, part] of this.opened) {
      const pivot = this.pivots.get(id);
      if (!pivot) continue;
      part.now += (part.wanted - part.now) * (1 - Math.exp(-dt * 5));
      pivot.rotation[id === 'hood' ? 'x' : 'y'] = WIDE[id] * part.now;
      if (id !== 'hood') door = Math.max(door, part.now);
    }
    this.cabin.value = door;
    this.crew.driver.update(dt);
    this.crew.codriver.update(dt);
    this.crew.codriver.hold(this.roadbook);
  }

  /** Crumples the bodywork around a hit. `push` is the velocity change in the vehicle frame. */
  dent(point: Vector3, push: Vector3): void {
    const strength = push.length();
    if (strength < 1.8) return;
    const depth = Math.min(0.24, (strength - 1.2) * 0.02);
    const radius = Math.min(1.15, 0.45 + strength * 0.045);
    const dir = push.clone().normalize();
    // Struck low or high, the whole flank gives way, so distance along Y counts for less.
    for (const { rest, geometry } of this.dents) {
      const position = geometry.getAttribute('position') as BufferAttribute;
      const normal = geometry.getAttribute('normal') as BufferAttribute;
      const scuff = geometry.getAttribute('scuff') as BufferAttribute;
      const p = position.array;
      let touched = false;
      for (let i = 0; i < position.count; i++) {
        const k = i * 3;
        const [x = 0, y = 0, z = 0] = [p[k], p[k + 1], p[k + 2]];
        const d = Math.hypot(x - point.x, (y - point.y) * 0.65, z - point.z) / radius;
        if (d >= 1) continue;
        // Folds: vertices close together move together, neighbours further away do not.
        const fold = 0.62 + 0.38 * Math.sin(x * 23 + z * 17) * Math.sin(y * 29 + x * 11);
        const move = depth * (1 - d * d) * fold;
        const [rx = 0, ry = 0, rz = 0] = [rest[k], rest[k + 1], rest[k + 2]];
        let [nx, ny, nz] = [x + dir.x * move - rx, y + (dir.y * move - move * 0.25 * (1 - d)) - ry, z + dir.z * move - rz];
        const size = Math.hypot(nx, ny, nz);
        if (size > MAX_DENT) [nx, ny, nz] = [(nx * MAX_DENT) / size, (ny * MAX_DENT) / size, (nz * MAX_DENT) / size];
        position.setXYZ(i, rx + nx, ry + ny, rz + nz);
        const tilt = (1 - d) * Math.min(1, depth * 6);
        const wx = normal.getX(i) + Math.sin(x * 31 + z * 19) * 0.45 * tilt;
        const wy = normal.getY(i) + Math.sin(y * 37 + x * 13) * 0.45 * tilt;
        const wz = normal.getZ(i) + Math.sin(z * 29 + y * 23) * 0.45 * tilt;
        const l = Math.hypot(wx, wy, wz) || 1;
        normal.setXYZ(i, wx / l, wy / l, wz / l);
        scuff.setX(i, Math.min(1, scuff.getX(i) + (1 - d) * Math.min(1, strength / 9)));
        touched = true;
      }
      if (touched) for (const a of [position, normal, scuff]) a.needsUpdate = true;
    }
  }

  /** Shows damage from an earlier stage. */
  wear({ panels, parts }: Pick<DamageState, 'panels' | 'parts'>): void {
    const hits: readonly (readonly [level: number, x: number, z: number])[] = [
      [panels.front, 0.35, 1.9], [panels.rear, -0.3, -1.9], [panels.left, 0.86, 0.3], [panels.right, -0.86, 0.3],
    ];
    for (const [level, x, z] of hits) {
      if (level > 0.08) this.dent(new Vector3(x, 0.1, z), new Vector3(-x, 0, Math.abs(z) > 1 ? -z : 0).setLength(3 + level * 9));
    }
    for (const id of PART_IDS) if (parts[id].state === 'off') this.release(id);
    if (Math.max(panels.front, panels.left, panels.right) > 0.65) this.crackGlass();
  }

  crackGlass(): void {
    for (const glass of this.glass) glass.opacityNode = this.cracks();
    for (const glass of this.glass) glass.needsUpdate = true;
  }

  /** Takes a body part off the car. */
  release(id: PartId): LoosePiece | null {
    const pivot = this.pivots.get(id);
    if (!pivot) return null;
    this.pivots.delete(id);
    return this.takeOff(pivot, false);
  }

  releaseWheel(i: number): LoosePiece | null {
    const hub = this.hubs[i];
    if (!hub) return null;
    return this.takeOff(hub.spin, true);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.display?.dispose();
    this.livery.dispose();
    this.roadbook.dispose();
    for (const { geometry } of this.dents) geometry.dispose();
  }

  private takeOff(part: Object3D, wheel: boolean): LoosePiece {
    this.root.updateMatrixWorld(true);
    const object = new Group();
    const local = new Box3();
    const inverse = part.matrixWorld.clone().invert();
    part.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const geometry = o.geometry as BufferGeometry;
      geometry.computeBoundingBox();
      if (geometry.boundingBox) local.union(geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inverse));
    });
    const centre = local.getCenter(new Vector3());
    const half = local.getSize(new Vector3()).multiplyScalar(0.5);
    part.matrixWorld.decompose(object.position, object.quaternion, object.scale);
    object.position.copy(centre).applyMatrix4(part.matrixWorld);
    object.scale.setScalar(1);
    part.removeFromParent();
    part.position.copy(centre).negate();
    part.quaternion.identity();
    object.add(part);
    return { object, half, wheel };
  }

  /** Loose parts swing and rattle, more so at speed. */
  private swing(f: CarFrame): void {
    this.shake += f.dt * (5 + Math.min(Math.abs(f.speed), 40));
    const pace = Math.min(Math.abs(f.speed) / 30, 1);
    const rattle = Math.sin(this.shake * 2.3) * 0.5 + Math.sin(this.shake * 3.7) * 0.5;
    for (const [id, pivot] of this.pivots) {
      const { state, level } = f.damage.parts[id];
      const sag = level < 0.2 ? 0 : level * 0.03;
      const loose = state === 'loose' ? 1 : 0;
      const r = pivot.rotation;
      if (id === 'hood') r.x = -loose * (0.1 + 0.75 * pace + 0.09 * rattle * pace);
      else if (id === 'door_l') r.y = loose * (0.3 + 0.2 * rattle * pace) + sag;
      else if (id === 'door_r') r.y = -loose * (0.3 + 0.2 * rattle * pace) - sag;
      else if (id === 'wing') r.z = loose * (0.2 + 0.1 * rattle * pace) + sag;
      else r.z = (id === 'bumper_front' ? 1 : -1) * (loose * (0.14 + 0.035 * rattle * pace) + sag);
    }
  }

  private hangParts(): void {
    for (const [id, [x, y, z]] of Object.entries(HINGES) as [PartId, readonly [number, number, number]][]) {
      const part = this.parts.get(id);
      if (!part) continue;
      const pivot = new Group();
      pivot.position.set(x, y, z);
      part.position.sub(pivot.position);
      pivot.add(part);
      this.root.add(pivot);
      this.pivots.set(id, pivot);
    }
  }

  private buildWheels(): void {
    CAR.wheels.forEach((config, i) => {
      const steer = new Group();
      const spin = new Group();
      steer.position.set(config.x, AXLE_Y, config.z);
      const corner = CORNERS[i] ?? 'fl';
      const tire = this.parts.get(`tire_${corner}`);
      const rim = this.parts.get(`rim_${corner}`) ?? null;
      for (const o of [tire, rim]) {
        if (!o) continue;
        o.position.set(0, 0, 0);
        spin.add(o);
      }
      steer.add(spin);
      this.root.add(steer);
      this.hubs.push({ steer, spin, rim, original: rim });
      // The bare hub that shows once the wheel is gone.
      const hub = createRim('disc', Math.sign(config.x));
      hub.scale.set(0.35, 0.55, 0.55);
      steer.add(hub);
    });
  }

  private fitRim(i: number, style: RimStyle, colour: string): void {
    const hub = this.hubs[i];
    if (!hub) return;
    if (hub.rim) hub.spin.remove(hub.rim);
    hub.rim = style === 'original' ? hub.original : createRim(style, Math.sign(CAR.wheels[i]?.x ?? 1));
    if (!hub.rim) return;
    hub.spin.add(hub.rim);
    hub.rim.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = true;
      const material = o.material as MeshStandardNodeMaterial;
      if (material.name === 'rim' || (style === 'original' && material.name !== 'cabin_black')) material.color.set(colour);
    });
  }

  private seatCrew(person: Model | null): CarModel['crew'] {
    const [x, y, z] = this.spec.hips;
    const driver = new Person(person);
    const codriver = new Person(person);
    driver.root.position.set(x, y, z);
    const [mx, my, mz] = this.spec.mate ?? [-x, y, z];
    codriver.root.position.set(mx, my, mz);
    // On the knees, turned up to the face.
    this.roadbook.root.position.set(mx, my + 0.33, mz + 0.37);
    this.roadbook.root.rotation.set(-0.72, Math.PI, 0, 'YXZ');
    driver.snap({ drive: 1 });
    codriver.pose({ codrive: 1 });
    codriver.snap({ codrive: 1 });
    // The code-built cabin is opaque, and its stand-in crew cannot sit.
    const seated = person !== null && this.parts.has('interior');
    if (seated) this.root.add(driver.root, codriver.root, this.roadbook.root);
    return { driver, codriver };
  }

  private addBeams(): void {
    for (const side of [1, -1]) {
      const beam = new SpotLight('#eaf1ff', 260, 130, 0.42, 0.55, 1.5);
      beam.position.set(side * 0.6, 0.25, 2.1);
      beam.target.position.set(side * 0.9, -0.9, 22);
      beam.visible = false;
      this.root.add(beam, beam.target);
      this.beams.push(beam);
    }
  }

  /** Four round lamps on the nose, standing on the bonnet. */
  private addLamps(): void {
    const hood = this.parts.get('hood');
    const nose = [hood, this.parts.get('bumper_front'), this.parts.get('shell')].filter((o) => o !== undefined);
    const down = new Raycaster();
    this.root.updateMatrixWorld(true);
    const housing = new MeshStandardNodeMaterial({ color: '#15171a', roughness: 0.4, metalness: 0.6 });
    const lens = new MeshStandardNodeMaterial({ color: '#cfd8e0', roughness: 0.15 });
    lens.emissiveNode = color('#eaf1ff').mul(this.lamps.head).mul(6);
    for (const x of [-0.42, -0.14, 0.14, 0.42]) {
      // Low on the nose, so they stay out of the driver's sight.
      const z = 1.74 - Math.abs(x) * 0.2;
      down.set(new Vector3(x, 2, z), new Vector3(0, -1, 0));
      const top = down.intersectObjects(nose, true)[0]?.point.y;
      const lamp = new Group();
      lamp.position.set(x, (top ?? 0.3) + 0.055, z);
      const shell = new Mesh(new CylinderGeometry(0.09, 0.065, 0.09, 20).rotateX(Math.PI / 2), housing);
      const glass = new Mesh(new CylinderGeometry(0.08, 0.08, 0.012, 20).rotateX(Math.PI / 2).translate(0, 0, 0.045), lens);
      const foot = new Mesh(new BoxGeometry(0.03, 0.12, 0.03).translate(0, -0.1, -0.02), housing);
      shell.castShadow = true;
      lamp.add(shell, glass, foot);
      this.lampPod.add(lamp);
    }
    this.root.add(this.lampPod);
    // They go with the bonnet when it flies off.
    hood?.attach(this.lampPod);
  }

  /** Gives every body panel its own copy of the mesh data, so it can be bent. */
  private prepareDents(): void {
    for (const name of ['shell', 'hood', 'bumper_front', 'bumper_rear', 'door_l', 'door_r', 'wing', 'lights_front', 'lights_rear', 'glass']) {
      this.parts.get(name)?.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const geometry = (o.geometry as BufferGeometry).clone();
        o.geometry = geometry;
        const position = geometry.getAttribute('position');
        geometry.setAttribute('scuff', new BufferAttribute(new Float32Array(position.count), 1));
        this.dents.push({ rest: Float32Array.from(position.array), geometry });
      });
    }
  }

  private cracks() {
    const web = texture(this.noise, uv().mul(0.6)).r;
    return mix(0.34, 0.85, smoothstep(0.45, 0.5, web).mul(smoothstep(0.5, 0.55, web).oneMinus()));
  }

  /** Turns an imported material into one that suits the game's lighting. */
  private dress(source: MeshStandardNodeMaterial, part: string, imported: boolean): Material {
    const { name, map, normalMap } = source;
    if (part === 'glass' && imported) {
      const glass = new MeshPhysicalNodeMaterial({ color: '#0a0f11', roughness: 0.04, transparent: true, opacity: 0.3, side: DoubleSide, depthWrite: false });
      this.glass.push(glass);
      return glass;
    }
    const isPaint = /wrc_2017_body|car_paint|^paint$/.test(name);
    const m = isPaint
      ? new MeshPhysicalNodeMaterial({ clearcoat: 0.9, clearcoatRoughness: 0.07, roughness: 0.42, metalness: 0.05 })
      : new MeshStandardNodeMaterial();
    m.name = name;
    m.color.copy(source.color);
    m.map = map;
    m.normalMap = normalMap;
    m.side = source.side;
    if (!isPaint) [m.roughness, m.metalness] = finishOf(name, imported ? 0.6 : source.roughness, imported ? 0.1 : source.metalness);
    if (source.transparent) {
      m.transparent = true;
      m.opacity = Math.max(source.opacity, 0.55);
      m.roughness = 0.08;
    }
    if (source.alphaTest > 0 && map) {
      m.alphaTest = source.alphaTest;
      m.opacityNode = texture(map, uv()).a;
    }

    if (/^lights/.test(part)) {
      const rear = part.endsWith('rear');
      const glow = map ? texture(map, uv()).rgb : vec3(1, 1, 1);
      const level = rear ? this.lamps.brake.mul(3).add(this.lamps.head.mul(0.7)).add(0.08) : this.lamps.head.mul(4).add(0.12);
      const lit = glow.mul(rear ? color('#ff2410') : color('#f2f6ff')).mul(level);
      m.emissiveNode = rear ? lit : lit.add(color('#f2f6ff').mul(this.lamps.bulbs()));
      m.roughness = 0.15;
      return m;
    }
    const outside = /^(shell|hood|bumper|door|wing)/.test(part);
    if (part === 'interior' || part === 'steering') {
      // Light that enters through the windows. Fog colour follows the brightness of the day.
      const own = map ? texture(map, uv()).rgb : vec3(m.color.r, m.color.g, m.color.b);
      const day = own.add(0.015).mul(ENV.fog).mul(0.65);
      // By night the instruments light the dashboard, and the cabin lamp everything when a door is open.
      const [x, y, z] = this.spec.display?.at ?? [0.35, 0.45, 0.4];
      const dash = smoothstep(0.05, 0.75, distance(positionGeometry, vec3(x, y, z))).oneMinus();
      m.emissiveNode = day.add(own.add(0.03).mul(color('#ffb27a')).mul(dash.mul(ENV.night).mul(0.35).add(this.cabin.mul(0.6))));
    }
    if (!outside) return m;
    // Paint shop: only the base colour of the livery changes, so stickers stay.
    const own = map ? texture(map, uv()).rgb : vec3(m.color.r, m.color.g, m.color.b);
    const { base, spread = 0.16 } = this.spec;
    const swap = !isPaint ? float(0) : map && base ? smoothstep(spread, spread * 1.8, distance(own, vec3(...base))).oneMinus() : float(1);
    const coat = mix(own, this.paint, this.painted.mul(swap));
    const decal = this.livery.node();
    const painted = isPaint ? mix(coat, decal.rgb, decal.a) : coat;
    // Scratches down to primer and bare metal, then road dirt from the sills up.
    const scuff = attribute<'float'>('scuff', 'float');
    const streaks = texture(this.noise, uv().mul(9)).g;
    const worn = smoothstep(0.35, 0.8, scuff.mul(streaks.add(0.55)));
    const mud = this.dirt.mul(smoothstep(0.25, 0.75, texture(this.noise, uv().mul(3)).r.add(this.dirt.mul(0.35)))).mul(0.85);
    m.colorNode = mix(mix(painted, color('#6f7073'), worn), color('#5c4a34'), mud);
    // Wide enough reflections do not break up into white dots.
    m.roughnessNode = mix(mix(m.roughness, 0.55, worn), 0.95, mud).max(GLOSS * 0.5);
    let light: Node<'vec3'> = m.colorNode.rgb.mul(this.lamps.spill());
    if (imported && !this.parts.has('lights_rear')) {
      // Lamps that are part of the bodywork: the red ones at the back, and the lenses over the front ones.
      const at = positionGeometry;
      const [, y, z] = this.spec.lamps.rear;
      const box = smoothstep(0.46, 0.48, at.x.abs()).mul(smoothstep(0.075, 0.06, at.y.sub(y).abs())).mul(smoothstep(z + 0.25, z + 0.2, at.z));
      const red = smoothstep(0.02, 0.08, own.r.sub(own.g.mul(1.6)));
      light = light.add(color('#ff1c0c').mul(box).mul(red).mul(this.lamps.brake.mul(4).add(this.lamps.head)));
      if (/transparent/.test(name)) light = light.add(color('#f2f6ff').mul(this.lamps.bulbs()));
    }
    m.emissiveNode = light;
    if (m instanceof MeshPhysicalNodeMaterial) m.clearcoatRoughness = 0.07 + GLOSS * 0.3;
    if (m instanceof MeshPhysicalNodeMaterial) m.clearcoatNode = worn.oneMinus().mul(mud.oneMinus()).mul(0.9);
    return m;
  }
}

/** Roughness and metalness by material name, for models that come without usable maps. */
function finishOf(name: string, roughness: number, metalness: number): [number, number] {
  if (/tire/.test(name)) return [0.92, 0];
  if (/rim|disc|exhaust|caliper|suspension/.test(name)) return [0.4, 0.6];
  if (/mirror/.test(name)) return [0.05, 1];
  if (name === 'chrome') return [0.12, 1];
  if (/engine|dynamic/.test(name)) return [0.55, 0.35];
  if (/cockpit|cabin|cube|stitches|steer|internal|int$|dials/.test(name)) return [0.82, 0.05];
  if (/carbon|grill|grid|^trim$|external/.test(name)) return [0.45, 0.15];
  return [roughness, metalness];
}
