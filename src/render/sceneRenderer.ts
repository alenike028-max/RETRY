import { builtinAOContext, densityFogFactor, fog, mrt, normalView, pass, renderOutput, screenUV } from 'three/tsl';
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  RenderPipeline,
  type CubeRenderTarget,
  type RenderTarget,
  type Node,
  Color,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGPURenderer,
  Layers,
} from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import type { SurfaceId } from '../physics/surfaces';
import type { Vehicle } from '../physics/vehicle';
import type { Quality } from '../state/profile';
import type { Weather } from '../world/weather';
import type { Stage } from '../world/stage';
import { loadModel, loadTreeAtlas } from './assets';
import type { CameraRig, CameraTarget } from './cameraRig';
import type { CarFrame, CarModel } from './carModel';
import { Dust } from './dust';
import { freeSkeletons, releaseEffects, revealed } from './effects';
import { ENV, setBiome } from './environment';
import { Headlights } from './headlights';
import { DETAIL_LAYER } from './instances';
import { Landscape } from './landscape';
import { LENS, lensOutput } from './lens';
import { createNoiseTexture, createRoadTexture } from './noiseTexture';
import { Precipitation } from './precipitation';
import { Pace } from './pace';
import { SkidMarks } from './skidMarks';
import { Sky, sunDirection } from './sky';
import { softened } from './smooth';
import { Studio } from './studio';

const SHADOW_HALF = 58;

const QUALITY: Readonly<Record<Quality, { pixels: number; shadow: number; ao: boolean; glow: boolean; trees: number; grass: number }>> = {
  low: { pixels: 0.85, shadow: 1024, ao: false, glow: false, trees: 40, grass: 0 },
  medium: { pixels: 1.1, shadow: 2048, ao: false, glow: true, trees: 65, grass: 34 },
  high: { pixels: 1.5, shadow: 4096, ao: true, glow: true, trees: 90, grass: 50 },
};

/** How readily each surface throws up dust or spray, and the slip where it starts. */
const DUST_RATE: Readonly<Record<SurfaceId, { base: number; slip: number; from: number }>> = {
  asphalt: { base: 0, slip: 26, from: 1.6 },
  gravel: { base: 22, slip: 30, from: 0.5 },
  mud: { base: 16, slip: 45, from: 0.5 },
  snow: { base: 16, slip: 34, from: 0.5 },
  grass: { base: 5, slip: 22, from: 0.8 },
  sand: { base: 26, slip: 34, from: 0.5 },
  water: { base: 70, slip: 10, from: 0.5 },
};

/** Raises the vertical angle in narrow windows, so the sides of the view are not cut off. */
function widen(fov: number, aspect: number): number {
  const half = Math.tan((fov * Math.PI) / 360) * Math.max(1, 1.45 / aspect);
  return Math.min(100, (Math.atan(half) * 360) / Math.PI);
}

export interface WorldFrame {
  readonly vehicle: Vehicle;
  readonly target: CameraTarget;
  readonly rig: CameraRig;
  readonly car: Omit<CarFrame, 'dt'>;
  readonly dt: number;
  /** Brightness multiplier. The title screen is darker, so its text stays easy to read. */
  readonly dim: number;
  /** 0 in the open, 1 inside a tunnel. */
  readonly shade: number;
}

const FLOODLIGHT = new Color('#fff1dc');

export class SceneRenderer {
  private floodlit = false;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 1, 0.12, 6000);
  readonly noise = createNoiseTexture();
  readonly dust = new Dust(this.noise);
  landscape!: Landscape;
  studio!: Studio;
  private readonly renderer: WebGPURenderer;
  private readonly sun = new DirectionalLight('#ffffff', 1);
  private readonly sky = new Sky(this.noise);
  private readonly bakedSky = new Sky(this.noise, false);
  private readonly rain = new Precipitation();
  private readonly skids = new SkidMarks(4);
  private worldPipeline: RenderPipeline | null = null;
  private studioPipeline: RenderPipeline | null = null;
  private baker!: PMREMGenerator;
  private environment: RenderTarget | null = null;
  private bakeIn = 0;
  private car: CarModel | null = null;
  private weather: Weather | null = null;
  private readonly sunAt = new Vector3(0, 1, 0);
  private readonly dustDebt = [0, 0, 0, 0];
  private readonly left = new Vector3();
  private readonly forward = new Vector3();
  private readonly tmp = new Vector3();
  private readonly spawnAt = new Vector3();
  private quality: Quality | null = null;
  private readonly pace = new Pace();
  private readonly headlights = new Headlights();
  /** Output of each pipeline in use. */
  private effects: Node[] = [];

  constructor(
    private readonly container: HTMLElement,
    forceWebGL: boolean,
  ) {
    this.renderer = new WebGPURenderer({ antialias: true, forceWebGL, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    container.append(this.renderer.domElement);
    this.scene.fogNode = fog(ENV.fog, densityFogFactor(ENV.fogDensity));
  }

  /** Starts the GPU backend and loads shared assets. Returns the backend in use. */
  async init(quality: Quality): Promise<'WebGPU' | 'WebGL 2'> {
    const parked = Promise.all(['yaris_parked.glb', 'i20_parked.glb', 'lancia_parked.glb', 'audi_parked.glb', 'visitors.glb', 'camp.glb', 'people.glb', 'scenery.glb'].map(loadModel));
    const [, plants, atlas] = await Promise.all([this.renderer.init(), loadModel('plants.glb'), loadTreeAtlas()]);
    const [yaris = null, i20 = null, lancia = null, audi = null, visitors = null, camp = null, people = null, scenery = null] = await parked;
    this.baker = new PMREMGenerator(this.renderer);
    this.landscape = new Landscape(this.noise, createRoadTexture(), plants, atlas, { rally: [yaris, i20, null, lancia, audi], visitors, camp, people, scenery });
    this.studio = new Studio(this.renderer, this.noise);
    this.scene.add(this.sky.root, this.landscape.root, this.skids.root, this.dust.mesh, this.rain.rain.mesh, this.rain.snow.mesh, this.sun, this.sun.target);
    this.setQuality(quality);
    window.addEventListener('resize', () => this.resize());
    return 'isWebGPUBackend' in this.renderer.backend ? 'WebGPU' : 'WebGL 2';
  }

  setQuality(quality: Quality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.pace.reset();
    for (const pipeline of [this.worldPipeline, this.studioPipeline]) pipeline?.dispose();
    for (const output of this.effects) releaseEffects(output);
    this.effects = [];
    const q = QUALITY[quality];
    this.setRanges();
    const { shadow } = this.sun;
    this.sun.castShadow = true;
    shadow.mapSize.set(q.shadow, q.shadow);
    shadow.map?.dispose();
    shadow.map = null;
    shadow.camera.left = shadow.camera.bottom = -SHADOW_HALF;
    shadow.camera.right = shadow.camera.top = SHADOW_HALF;
    shadow.camera.near = 1;
    shadow.camera.far = 340;
    shadow.bias = -0.0004;
    shadow.normalBias = 0.035;

    const everything = new Layers();
    everything.enable(DETAIL_LAYER);
    shadow.camera.layers.enable(DETAIL_LAYER);
    const world = pass(this.scene, this.camera);
    world.setLayers(everything);
    if (q.ao) {
      const before = pass(this.scene, this.camera, { samples: 1 });
      before.transparent = false;
      before.setLayers(new Layers());
      before.setMRT(mrt({ output: normalView }));
      const shade = ao(before.getTextureNode('depth'), before.getTextureNode(), this.camera);
      shade.resolutionScale = 0.5;
      shade.radius.value = 0.7;
      // Without the filter, the shading between objects is grainy.
      const clean = denoise(shade.getTextureNode(), { depth: before.getTextureNode('depth'), normal: before.getTextureNode(), camera: this.camera });
      world.contextNode = builtinAOContext(clean.getTextureNode().sample(screenUV).r);
    }
    this.worldPipeline = this.finish(lensOutput(world, this.noise, q.glow));
    const studio = pass(this.studio.scene, this.studio.camera).getTextureNode();
    this.studioPipeline = this.finish(q.glow ? studio.add(bloom(studio, 0.14, 0.5, 1.2)) : studio);
    this.resize();
  }

  private setRanges(): void {
    const q = QUALITY[this.quality ?? 'high'];
    const { range } = this.pace.step;
    this.landscape.plants.treeRange = q.trees * range;
    this.landscape.plants.grassRange = q.grass * range;
    this.landscape.range = range;
  }

  /** Lightens the picture when the computer cannot keep up. Call for each frame of a run. */
  keepPace(seconds: number): void {
    if (!this.pace.frame(seconds)) return;
    this.setRanges();
    this.resize();
  }

  /** Smooths the finished picture, which has to happen in display colours. */
  private finish(output: Node<'vec4'>): RenderPipeline {
    const shown = softened(renderOutput(output, ACESFilmicToneMapping, SRGBColorSpace));
    this.effects.push(shown);
    const pipeline = new RenderPipeline(this.renderer, shown);
    pipeline.outputColorTransform = false;
    return pipeline;
  }

  /** Calls back when the graphics card stops working, after which nothing can be drawn. */
  onLost(report: (cause: string) => void): void {
    this.renderer.onDeviceLost = ({ message }: { message?: string }) => report(message ?? 'Graphics device lost');
  }

  loop(frame: (timeMs: number) => void): void {
    void this.renderer.setAnimationLoop(frame);
  }

  setStage(stage: Stage): void {
    setBiome(stage.spec.biome);
    this.landscape.setStage(stage);
    this.floodlit = stage.spec.arena === true;
  }

  setCar(car: CarModel): void {
    if (this.car) this.scene.remove(this.car.root);
    this.car = car;
    car.beams = this.headlights;
    car.root.add(this.headlights.root);
    this.scene.add(car.root);
  }

  add(object: Object3D): void {
    this.scene.add(object);
  }

  remove(object: Object3D): void {
    this.scene.remove(object);
  }

  /** Sets light, fog, and surfaces. `lyingSnow` is how much of the land is white. */
  applyWeather(w: Weather, lyingSnow: number, now: boolean): void {
    this.weather = w;
    const night = Math.min(1, Math.max(0, (0.32 - w.ambient) / 0.16));
    ENV.night.value = night;
    ENV.wet.value = w.wet;
    ENV.snow.value = lyingSnow;
    ENV.fog.value.set(...w.fogColor);
    ENV.fogDensity.value = w.fog;
    this.sun.color.setRGB(...w.sunColor);
    this.sun.intensity = w.sunPower;
    if (this.floodlit) {
      // The masts of an arena light it from above when it gets dark.
      this.sun.color.lerp(FLOODLIGHT, night);
      this.sun.intensity += (1.5 - w.sunPower) * night;
    }
    // Light from many masts leaves no black shadows.
    this.sun.shadow.intensity = this.floodlit ? 1 - 0.45 * night : 1;
    sunDirection(w, this.sunAt);
    this.scene.environmentIntensity = w.ambient;
    this.sky.apply(w, night);
    if (now) this.bake();
  }

  /** Prepares all that the run may show, behind the loading screen. `guests` are things that arrive later. */
  warmUp(at: Vector3, guests: readonly Object3D[]): void {
    for (const guest of guests) guest.position.copy(at);
    const samples = this.landscape.samples();
    this.scene.add(...guests, ...samples);
    this.camera.position.copy(at);
    this.landscape.update(at);
    this.followSun(at);
    try {
      revealed(this.scene, () => this.worldPipeline?.render());
    } finally {
      this.scene.remove(...guests, ...samples);
      for (const { geometry } of samples) geometry.dispose();
      for (const guest of guests) freeSkeletons(guest);
    }
  }

  /** Clears effects tied to the old position after a teleport. */
  teleported(): void {
    this.skids.lift();
    this.dust.clear();
  }

  clearMarks(): void {
    this.skids.clear();
    this.dust.clear();
  }

  /** Call after each physics step. */
  recordMarks(vehicle: Vehicle, target: CameraTarget): void {
    this.left.set(1, 0, 0).applyQuaternion(target.rotation);
    this.skids.update(vehicle.wheels, this.left, vehicle.speed);
  }

  renderWorld({ vehicle, target, rig, car, dt, dim, shade }: WorldFrame, blending: boolean): void {
    if (this.car) {
      this.car.root.position.copy(target.position);
      this.car.root.quaternion.copy(target.rotation);
      this.car.update({ ...car, dt });
    }
    this.camera.position.copy(rig.position);
    this.camera.quaternion.copy(rig.rotation);
    const fov = widen(rig.fov, this.camera.aspect);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (rig.seated) this.seeThroughGlass();
    ENV.car.value.copy(target.position);
    // The rain stays outside a tunnel.
    ENV.shelter.value = shade > 0 ? 3 + 30 * shade : rig.seated ? 2.1 : 0.4;
    this.sky.follow(this.camera.position);
    this.landscape.update(this.camera.position);
    const w = this.weather;
    if (w) {
      this.renderer.toneMappingExposure = w.exposure * dim;
      const fill = this.floodlit ? 1 + 5 * ENV.night.value : 1;
      this.scene.environmentIntensity = w.ambient * fill + (Math.min(w.ambient, Math.max(0.3, w.ambient * 0.25)) - w.ambient) * shade;
    }
    if (w) this.rain.update(w.rain, w.snow, target.velocity);
    if (dt > 0) {
      ENV.clock.value += dt;
      LENS.time.value += dt;
      this.throwDust(vehicle, target, dt);
      this.landscape.lightCrowd(dt, ENV.night.value, this.camera.position, this.dust);
      this.dust.update(dt, this.camera);
      this.bakeIn -= dt;
      if (blending && this.bakeIn <= 0) this.bake();
    }
    this.followSun(target.position);
    this.worldPipeline?.render();
  }

  /** Tells the wet-glass effect where the car's windows are on the screen. */
  private seeThroughGlass(): void {
    const { car, camera } = this;
    if (!car?.wipers) return;
    car.root.updateMatrixWorld();
    camera.updateMatrixWorld();
    const { rows, ray, eye, ahead } = car.wipers.screenToGlass(camera, car.root.matrixWorld);
    [LENS.glassX, LENS.glassY, LENS.glassW, LENS.rayX, LENS.rayY, LENS.rayZ].forEach((u, i) => u.value.copy([...rows, ...ray][i] ?? eye));
    LENS.eye.value.copy(eye);
    LENS.glassAhead.value = ahead;
    car.wipers.blades.forEach(({ pivot, rest, travel, reach }, i) => {
      LENS.blades[i]?.value.set(pivot.x, pivot.y, rest, travel);
      LENS.reach[i]?.value.set(...reach);
    });
  }

  /** Saves the picture just drawn as an image. Call right after `renderWorld`. */
  savePhoto(name: string): void {
    this.renderer.domElement.toBlob((picture) => {
      if (!picture) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(picture);
      link.download = name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }, 'image/png');
  }

  renderStudio(dt: number, drag: number): void {
    this.renderer.toneMappingExposure = 0.78;
    this.studio.update(dt, drag);
    this.studioPipeline?.render();
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.container;
    const [w, h] = [clientWidth || window.innerWidth, Math.max(1, clientHeight || window.innerHeight)];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[this.quality ?? 'high'].pixels) * this.pace.step.pixels);
    this.renderer.setSize(w, h);
    this.studio.camera.fov = widen(33, w / h);
    for (const camera of [this.camera, this.studio.camera]) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  /** Reflections come from a picture of the sky, refreshed as the weather changes. */
  private bake(): void {
    const w = this.weather;
    if (!w) return;
    this.bakeIn = 1.5;
    const scene = new Scene();
    this.bakedSky.apply(w, Math.min(1, Math.max(0, (0.32 - w.ambient) / 0.16)));
    scene.add(this.bakedSky.root);
    // Always the same target: a new one would rebuild every material, and stop the game for a second.
    this.environment = this.baker.fromScene(scene, 0, 0.1, 6000, { renderTarget: this.environment as CubeRenderTarget | null });
    this.scene.environment = this.environment.texture;
  }

  /** Keeps the shadow area ahead of the camera, moving in coarse steps so edges do not crawl. */
  private followSun(centre: Vector3): void {
    this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).setY(0).normalize();
    this.tmp.copy(centre).addScaledVector(this.forward, SHADOW_HALF * 0.6);
    const step = 4;
    this.tmp.set(Math.round(this.tmp.x / step) * step, Math.round(this.tmp.y / step) * step, Math.round(this.tmp.z / step) * step);
    this.sun.target.position.copy(this.tmp);
    this.sun.position.copy(this.tmp).addScaledVector(this.sunAt, 180);
  }

  private throwDust(vehicle: Vehicle, target: CameraTarget, dt: number): void {
    const speed = target.velocity.length();
    const wet = ENV.wet.value;
    this.forward.set(0, 0, 1).applyQuaternion(target.rotation);
    vehicle.wheels.forEach((wheel, i) => {
      // Rain lays the dust and turns it into spray.
      const dusty = wheel.surface === 'gravel' || wheel.surface === 'sand' || wheel.surface === 'asphalt';
      const kind = dusty && wet > 0.4 ? 'water' : wheel.surface;
      const rate = DUST_RATE[wheel.surface];
      const slide = Math.min(Math.max(wheel.slip - rate.from, 0), 2);
      const moving = Math.min((speed + Math.abs(wheel.spin) * 0.1) / 12, 1);
      const spray = dusty ? wet * 16 : 0;
      let amount = wheel.grounded ? ((rate.base + spray) * Math.min(speed / 25, 1) + rate.slip * slide) * moving : 0;
      if (!wheel.attached) amount = wheel.grounded && speed > 2 ? 60 : 0;
      let debt = (this.dustDebt[i] ?? 0) + amount * dt;
      for (; debt >= 1; debt--) {
        this.spawnAt.copy(wheel.contact);
        this.spawnAt.y += 0.12;
        this.tmp.copy(target.velocity).multiplyScalar(0.45);
        this.tmp.addScaledVector(this.forward, -Math.sign(wheel.spin) * slide * 1.5);
        const wide = wheel.surface === 'water' ? 6 : 1.6;
        this.tmp.x += (Math.random() - 0.5) * wide;
        this.tmp.y += 0.5 + Math.random() * (wheel.surface === 'mud' ? 3 : wheel.surface === 'water' ? 4.5 : 1.1);
        this.tmp.z += (Math.random() - 0.5) * wide;
        this.dust.spawn(!wheel.attached && wheel.surface === 'asphalt' ? 'spark' : kind, this.spawnAt, this.tmp);
      }
      this.dustDebt[i] = debt;
    });
  }
}
