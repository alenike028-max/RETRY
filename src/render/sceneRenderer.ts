import { color, densityFogFactor, fog } from 'three/tsl';
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { SurfaceId } from '../physics/surfaces';
import type { Vehicle } from '../physics/vehicle';
import type { TestTrack } from '../world/track';
import type { Tree } from '../world/trees';
import type { CameraRig, CameraTarget } from './cameraRig';
import { CarModel } from './carModel';
import { Dust } from './dust';
import { createForest } from './forest';
import { createGround } from './ground';
import { createNoiseTexture } from './noiseTexture';
import { SkidMarks } from './skidMarks';
import { createSnowPoles } from './snowPoles';

const SUN = new Vector3(0.62, 0.52, -0.42).normalize();
const SHADOW_HALF = 65;
const SHADOW_SIZE = 4096;
const MAX_PIXEL_RATIO = 1.5;

/** How readily each surface throws up dust or spray, and the slip where it starts. */
const DUST_RATE: Readonly<Record<SurfaceId, { base: number; slip: number; from: number }>> = {
  asphalt: { base: 0, slip: 26, from: 1.6 },
  gravel: { base: 22, slip: 30, from: 0.5 },
  mud: { base: 16, slip: 45, from: 0.5 },
  snow: { base: 16, slip: 34, from: 0.5 },
  grass: { base: 5, slip: 22, from: 0.8 },
};

function createSky(sunDisc: boolean): SkyMesh {
  const sky = new SkyMesh();
  sky.scale.setScalar(3500);
  sky.sunPosition.value.copy(SUN);
  sky.cloudCoverage.value = 0.42;
  sky.showSunDisc.value = sunDisc;
  return sky;
}

export class SceneRenderer {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 1, 0.15, 6000);
  private readonly renderer: WebGPURenderer;
  private readonly sun = new DirectionalLight('#fff0db', 4.2);
  private readonly car = new CarModel();
  private readonly dust: Dust;
  private readonly skids = new SkidMarks(4);
  private readonly dustDebt = [0, 0, 0, 0];
  private readonly left = new Vector3();
  private readonly forward = new Vector3();
  private readonly tmp = new Vector3();
  private readonly spawnAt = new Vector3();

  constructor(container: HTMLElement, track: TestTrack, trees: readonly Tree[], forceWebGL: boolean) {
    this.renderer = new WebGPURenderer({ antialias: true, forceWebGL, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.6;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    container.append(this.renderer.domElement);

    const noise = createNoiseTexture();
    this.dust = new Dust(noise);
    this.scene.fogNode = fog(color('#b4c4d2'), densityFogFactor(0.00085));
    this.scene.add(
      createSky(true),
      createGround(track, noise),
      createForest(trees),
      createSnowPoles(track),
      this.car.root,
      this.skids.root,
      this.dust.mesh,
      this.sun,
      this.sun.target,
    );
    this.setUpSun();
    const resize = (): void => {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
      this.camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);
  }

  /** Starts the GPU backend and bakes sky lighting. Returns the backend in use. */
  async init(): Promise<'WebGPU' | 'WebGL 2'> {
    await this.renderer.init();
    const skyScene = new Scene();
    skyScene.add(createSky(false));
    this.scene.environment = new PMREMGenerator(this.renderer).fromScene(skyScene, 0, 0.1, 6000).texture;
    this.scene.environmentIntensity = 0.42;
    return 'isWebGPUBackend' in this.renderer.backend ? 'WebGPU' : 'WebGL 2';
  }

  /** Compiles shaders up front, so the first metres do not stutter. */
  async warmUp(): Promise<void> {
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  loop(frame: (timeMs: number) => void): void {
    void this.renderer.setAnimationLoop(frame);
  }

  /** Clears effects tied to the old position after a teleport. */
  teleported(): void {
    this.skids.lift();
    this.dust.clear();
  }

  /** Call after each physics step. */
  recordMarks(vehicle: Vehicle, target: CameraTarget): void {
    this.left.set(1, 0, 0).applyQuaternion(target.rotation);
    this.skids.update(vehicle.wheels, this.left, vehicle.speed);
  }

  render(vehicle: Vehicle, target: CameraTarget, rig: CameraRig, dt: number, ahead: number, braking: boolean): void {
    this.car.root.position.copy(target.position);
    this.car.root.quaternion.copy(target.rotation);
    this.car.update(vehicle.wheels, braking, ahead);

    this.camera.position.copy(rig.position);
    this.camera.quaternion.copy(rig.rotation);
    if (Math.abs(this.camera.fov - rig.fov) > 0.01) {
      this.camera.fov = rig.fov;
      this.camera.updateProjectionMatrix();
    }
    if (dt > 0) {
      this.throwDust(vehicle, target, dt);
      this.dust.update(dt, this.camera);
    }
    this.followSun(target.position);
    this.renderer.render(this.scene, this.camera);
  }

  private setUpSun(): void {
    const { shadow } = this.sun;
    this.sun.castShadow = true;
    shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    shadow.camera.left = shadow.camera.bottom = -SHADOW_HALF;
    shadow.camera.right = shadow.camera.top = SHADOW_HALF;
    shadow.camera.near = 1;
    shadow.camera.far = 320;
    shadow.bias = -0.0004;
    shadow.normalBias = 0.03;
  }

  /** Keeps the shadow area ahead of the camera, moving in coarse steps so edges do not crawl. */
  private followSun(centre: Vector3): void {
    this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).setY(0).normalize();
    this.tmp.copy(centre).addScaledVector(this.forward, SHADOW_HALF * 0.6);
    const step = 4;
    this.tmp.set(Math.round(this.tmp.x / step) * step, Math.round(this.tmp.y / step) * step, Math.round(this.tmp.z / step) * step);
    this.sun.target.position.copy(this.tmp);
    this.sun.position.copy(this.tmp).addScaledVector(SUN, 170);
  }

  private throwDust(vehicle: Vehicle, target: CameraTarget, dt: number): void {
    const speed = target.velocity.length();
    this.forward.set(0, 0, 1).applyQuaternion(target.rotation);
    vehicle.wheels.forEach((wheel, i) => {
      const rate = DUST_RATE[wheel.surface];
      const slide = Math.min(Math.max(wheel.slip - rate.from, 0), 2);
      const moving = Math.min((speed + Math.abs(wheel.spin) * 0.1) / 12, 1);
      const amount = wheel.grounded ? (rate.base * Math.min(speed / 25, 1) + rate.slip * slide) * moving : 0;
      let debt = (this.dustDebt[i] ?? 0) + amount * dt;
      for (; debt >= 1; debt--) {
        this.spawnAt.copy(wheel.contact);
        this.spawnAt.y += 0.12;
        this.tmp.copy(target.velocity).multiplyScalar(0.45);
        this.tmp.addScaledVector(this.forward, -Math.sign(wheel.spin) * slide * 1.5);
        this.tmp.x += (Math.random() - 0.5) * 1.6;
        this.tmp.y += 0.5 + Math.random() * (wheel.surface === 'mud' ? 3 : 1.1);
        this.tmp.z += (Math.random() - 0.5) * 1.6;
        this.dust.spawn(wheel.surface, this.spawnAt, this.tmp);
      }
      this.dustDebt[i] = debt;
    });
  }
}
