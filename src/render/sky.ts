import { color, float, mix, positionLocal, positionWorld, smoothstep, texture, uniform, vec2, vec4 } from 'three/tsl';
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  type DataTexture,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Points,
  PointsNodeMaterial,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { fbm, seededRandom } from '../world/noise';
import type { Weather } from '../world/weather';
import { ENV } from './environment';

const RIDGE_RADIUS = 2700;

/** Sun direction for a weather, as a unit vector. */
export function sunDirection(w: Weather, out: Vector3): Vector3 {
  const flat = Math.cos(w.sunHeight);
  return out.set(Math.sin(w.sunAngle) * flat, Math.sin(w.sunHeight), Math.cos(w.sunAngle) * flat);
}

/** Sky, overcast, stars, and a ring of distant mountains. Follows the camera. */
export class Sky {
  readonly root = new Group();
  private readonly sky = new SkyMesh();
  private readonly overcast = uniform(0);
  private readonly night = uniform(0);
  private readonly ridgeLight = uniform(1);
  private readonly stars: Points;
  private readonly sun = new Vector3();

  constructor(noise: DataTexture, withRidge = true) {
    this.sky.scale.setScalar(4500);
    this.sky.cloudScale.value = 0.00026;
    this.sky.cloudElevation.value = 0.42;
    // Clean mountain air: haze would turn a third of the sky white around the sun.
    this.sky.mieCoefficient.value = 0.0012;
    this.sky.mieDirectionalG.value = 0.86;
    this.root.add(this.sky);

    // A veil in front of the clear sky: grey for rain, black for night.
    const veil = new MeshBasicNodeMaterial({ side: BackSide, transparent: true, depthWrite: false, fog: false });
    const dir = positionLocal.normalize();
    const drift = ENV.clock.mul(0.0016);
    const flat = dir.xz.div(dir.y.max(0.02).add(0.16));
    const clouds = texture(noise, flat.mul(0.16).add(drift)).r.mul(0.6).add(texture(noise, flat.mul(0.43).add(vec2(drift.mul(2), 0))).r.mul(0.4));
    const horizon = smoothstep(-0.02, 0.32, dir.y).oneMinus();
    const grey = mix(ENV.fog.mul(clouds.mul(0.75).add(0.52)), ENV.fog, horizon);
    const dark = mix(color('#050914'), color('#0d1626'), horizon).mul(clouds.mul(0.4).add(0.8));
    veil.colorNode = vec4(mix(grey, dark, this.night), this.overcast.max(this.night).max(horizon.mul(0.35)));
    const dome = new Mesh(new SphereGeometry(4000, 48, 24), veil);
    dome.renderOrder = -2;
    this.sky.renderOrder = -3;
    this.root.add(dome);

    this.stars = this.createStars();
    this.root.add(this.stars);
    if (withRidge) this.root.add(this.createRidge(noise));
  }

  apply(w: Weather, night: number): void {
    this.sky.sunPosition.value.copy(sunDirection(w, this.sun));
    this.sky.cloudCoverage.value = Math.min(0.75, w.cloud);
    this.sky.cloudDensity.value = 0.35 + w.cloud * 0.4;
    this.overcast.value = Math.min(1, Math.max(0, (w.cloud - 0.62) / 0.25));
    this.night.value = night;
    this.stars.visible = night > 0.2 && w.cloud < 0.8;
    this.ridgeLight.value = 1 - night * 0.93;
  }

  follow(eye: Vector3): void {
    this.root.position.set(eye.x, 0, eye.z);
  }

  private createStars(): Points {
    const random = seededRandom(12);
    const position: number[] = [];
    for (let i = 0; i < 1400; i++) {
      const y = 0.06 + 0.94 * random();
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      position.push(Math.cos(a) * r * 3800, y * 3800, Math.sin(a) * r * 3800);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    const points = new Points(g, new PointsNodeMaterial({ color: '#dfe8ff', transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
    points.frustumCulled = false;
    points.renderOrder = -1;
    return points;
  }

  private createRidge(noise: DataTexture): Mesh {
    const n = 360;
    const position: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const h = 190 + 330 * Math.max(-0.35, fbm(c * 3.1 + 8, s * 3.1 + 8, 5));
      position.push(c * RIDGE_RADIUS, -400, s * RIDGE_RADIUS, c * RIDGE_RADIUS, h, s * RIDGE_RADIUS);
      if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setIndex(index);
    // Drawn as transparent to stay out of the ambient occlusion pass, which turns it black at this distance.
    const m = new MeshBasicNodeMaterial({ side: BackSide, fog: false, transparent: true, depthWrite: false });
    const rough = texture(noise, vec2(positionLocal.x.add(positionLocal.z), positionLocal.y.mul(2.2)).mul(1 / 1500)).r;
    const snow = smoothstep(210, 330, positionLocal.y.add(rough.mul(130))).mul(0.75).max(ENV.snow.mul(0.8));
    const rockTone = mix(ENV.rock.mul(rough.mul(0.35).add(0.28)), color('#dfe7ee'), snow).mul(this.ridgeLight);
    const haze = mix(float(0.97), float(0.66), smoothstep(-20, 380, positionWorld.y));
    m.colorNode = mix(rockTone, ENV.fog, haze.max(this.overcast.mul(0.93)));
    const mesh = new Mesh(g, m);
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    return mesh;
  }
}
