import { color, mix, positionWorld, screenUV, smoothstep, texture } from 'three/tsl';
import {
  CircleGeometry,
  DirectionalLight,
  type DataTexture,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  RingGeometry,
  Raycaster,
  Scene,
  SpotLight,
  Vector2,
  type WebGPURenderer,
} from 'three/webgpu';
import type { Opening } from '../game/cars';
import type { CarModel } from './carModel';

/** The garage: a car on a turntable under studio lights. */
export class Studio {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(33, 1, 0.1, 80);
  private readonly table = new Group();
  private car: CarModel | null = null;
  private angle = 0.6;
  /** Slides a newly chosen car in. */
  private entry = 1;
  lights = true;
  private readonly ray = new Raycaster();
  /** Share of the screen's width that the car stands left of the middle. */
  aside = 0.09;
  private offset = 0.09;

  constructor(renderer: WebGPURenderer, noise: DataTexture) {
    const lights = new Scene();
    const panel = (w: number, h: number, x: number, y: number, z: number, power: number, tint = '#ffffff'): void => {
      const m = new MeshBasicNodeMaterial();
      m.colorNode = color(tint).mul(power);
      const mesh = new Mesh(new PlaneGeometry(w, h), m);
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      lights.add(mesh);
    };
    panel(9, 2.4, 0, 7, 0, 7);
    panel(1.4, 5, 7, 3, 3, 5);
    panel(1.4, 5, -7, 3, -2, 5, '#cfe0ff');
    panel(7, 0.7, 0, 2.5, -8, 1.6, '#ffb59a');
    panel(40, 40, 0, -9, 0, 0.05);
    this.scene.environment = new PMREMGenerator(renderer).fromScene(lights, 0.02, 0.1, 60).texture;
    this.scene.environmentIntensity = 0.85;

    this.scene.backgroundNode = mix(color('#1a2025'), color('#050607'), smoothstep(0.1, 0.9, screenUV.y.oneMinus()));

    const floor = new MeshPhysicalNodeMaterial({ metalness: 0.1, clearcoat: 0.4, clearcoatRoughness: 0.25 });
    const reach = positionWorld.xz.length();
    const speck = texture(noise, positionWorld.xz.mul(0.35)).g;
    floor.colorNode = mix(color('#2b3136').mul(speck.mul(0.35).add(0.75)), color('#0a0c0e'), smoothstep(2.2, 9, reach));
    floor.roughnessNode = speck.mul(0.25).add(0.22);
    const ground = new Mesh(new CircleGeometry(40, 64).rotateX(-Math.PI / 2), floor);
    ground.receiveShadow = true;
    const glow = new MeshBasicNodeMaterial();
    glow.colorNode = color('#ff5a2b').mul(1.7);
    const ring = new Mesh(new RingGeometry(2.72, 2.75, 128).rotateX(-Math.PI / 2).translate(0, 0.004, 0), glow);

    const key = new SpotLight('#fff4e6', 320, 0, 0.62, 0.7, 2);
    key.position.set(3.5, 7.5, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.02;
    const rim = new DirectionalLight('#9fc0ff', 1.1);
    rim.position.set(-5, 4, -6);
    this.scene.add(ground, ring, key, key.target, rim, this.table);
    this.table.position.y = 0.46;
  }

  /** `slide` brings the car in from the side. */
  show(car: CarModel, slide = true): void {
    if (this.car) this.table.remove(this.car.root);
    this.car = car;
    car.root.position.set(0, 0, 0);
    car.root.quaternion.identity();
    this.table.add(car.root);
    if (slide) this.entry = 0;
  }

  /** The door or bonnet at a point of the screen, from -1 to 1. */
  pick(x: number, y: number): Opening | null {
    const { car } = this;
    if (!car) return null;
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    const [hit] = this.ray.intersectObject(car.root, true).filter((h) => h.object instanceof Mesh);
    return hit ? car.openingOf(hit.object) : null;
  }

  update(dt: number, drag: number): void {
    this.car?.stand(dt, this.lights);
    this.angle += dt * 0.32 + drag;
    this.offset += (this.aside - this.offset) * Math.min(1, dt * 5);
    this.entry = Math.min(1, this.entry + dt * 1.9);
    const ease = 1 - (1 - this.entry) ** 3;
    this.table.rotation.y = this.angle - (1 - ease) * 1.6;
    this.table.position.x = (1 - ease) * -5;
    // The specification panel covers the right side, so the car sits left of centre.
    this.camera.position.set(0, 1.75, 7.6);
    this.camera.lookAt(0, 0.42, 0);
    this.camera.setViewOffset(window.innerWidth, window.innerHeight, window.innerWidth * this.offset, 0, window.innerWidth, window.innerHeight);
  }
}
