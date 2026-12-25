import { cameraPosition, float, fract, hash, instanceIndex, mix, positionGeometry, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { DoubleSide, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { ENV } from './environment';

const BOX = vec3(34, 20, 34);

/** Rain streaks or snowflakes in a box that moves with the camera. The GPU animates them. */
class Drops {
  readonly mesh: Mesh;
  readonly amount = uniform(0);
  private readonly geometry = new InstancedBufferGeometry();
  private readonly viewer = uniform(new Vector3());

  constructor(
    private readonly count: number,
    snow: boolean,
  ) {
    const quad = new PlaneGeometry(1, 1);
    for (const name of ['position', 'uv', 'normal']) this.geometry.setAttribute(name, quad.getAttribute(name));
    this.geometry.setIndex(quad.getIndex());
    const id = float(instanceIndex);
    const seed = vec3(hash(id), hash(id.add(7919)), hash(id.add(15731)));
    const fall = snow ? float(1.6).add(seed.y) : float(16).add(seed.x.mul(5));
    const velocity = vec3(ENV.wind.x, fall.negate(), ENV.wind.y);
    const flutter = snow ? vec3(sin(ENV.clock.mul(1.3).add(seed.x.mul(20))), 0, sin(ENV.clock.mul(1.1).add(seed.z.mul(20)))).mul(0.5) : vec3(0);
    const free = seed.mul(BOX).add(velocity.mul(ENV.clock)).add(flutter);
    const corner = cameraPosition.sub(BOX.mul(0.5));
    const centre = fract(free.sub(corner).div(BOX)).mul(BOX).add(corner);
    const toEye = cameraPosition.sub(centre).normalize();
    // Drops streak along their motion relative to the camera.
    const motion = velocity.sub(this.viewer);
    const along = snow ? vec3(0, 1, 0).add(motion.mul(0.02)) : motion.normalize();
    const across = along.cross(toEye).normalize();
    // Flakes come in many sizes, a few of them large.
    const flake = seed.x.mul(seed.z).mul(0.075).add(0.03);
    const length = snow ? flake.add(motion.length().mul(0.004)) : motion.length().mul(0.021);
    const width = snow ? flake : float(0.011);
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    m.positionNode = centre.add(across.mul(positionGeometry.x).mul(width)).add(along.normalize().mul(positionGeometry.y).mul(length));
    m.colorNode = snow ? mix(ENV.fog, vec3(1), 0.7) : mix(ENV.fog, vec3(0.9, 0.95, 1), 0.45);
    const round = uv().sub(0.5).length();
    const distanceFade = smoothstep(ENV.shelter, ENV.shelter.mul(1.3).add(1), cameraPosition.distance(centre));
    m.opacityNode = (snow ? smoothstep(0.15, 0.5, round).oneMinus().mul(0.9) : float(0.32)).mul(distanceFade);
    this.mesh = new Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.geometry.instanceCount = 0;
  }

  update(amount: number, velocity: Vector3): void {
    this.geometry.instanceCount = Math.round(this.count * amount);
    this.mesh.visible = this.geometry.instanceCount > 0;
    this.viewer.value.copy(velocity);
  }
}

export class Precipitation {
  readonly rain = new Drops(9000, false);
  readonly snow = new Drops(13000, true);

  update(rain: number, snow: number, velocity: Vector3): void {
    this.rain.update(rain, velocity);
    this.snow.update(snow, velocity);
  }
}
