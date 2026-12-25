import { attribute, cameraViewMatrix, color, cos, float, fract, max, mix, normalGeometry, positionGeometry, sin, smoothstep, step, texture, uv, vec3, vec4 } from 'three/tsl';
import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MathUtils,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
  Quaternion,
  MeshStandardMaterial,
  SphereGeometry,
  type Texture,
  TorusGeometry,
  Vector3,
} from 'three/webgpu';
import type { Mood, Spectator } from '../world/roadside';
import type { Model } from './assets';
import { COLOURS } from './campProps';
import { ENV } from './environment';
import { DETAIL_LAYER } from './instances';
import { merge } from './props';

/** What a vertex belongs to. Decides its colour. */
const SKIN = 0;
const TOP = 1;
const LEGS = 2;
const HAIR = 3;
const DARK = 4;
const FLAG = 5;
const VEST = 6;
/** Parts of the downloaded people, who bring a texture. Only the crowd's clothes change colour. */
export const CROWD = 7;
export const STAFF = 8;

type Point = readonly [x: number, y: number, z: number];

/** Marks a geometry with its body part, and how much it moves when the person cheers. */
function mark(g: BufferGeometry, part: number, swing = 0): BufferGeometry {
  const n = g.getAttribute('position').count;
  const data = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) data.set([part, swing], i * 2);
  g.setAttribute('body', new BufferAttribute(data, 2));
  return g;
}

function limb(a: Point, b: Point, r0: number, r1: number): BufferGeometry {
  const from = new Vector3(...a);
  const to = new Vector3(...b);
  const along = to.clone().sub(from);
  const g = new CylinderGeometry(r1, r0, along.length(), 7, 1);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize()));
  const mid = from.add(to).multiplyScalar(0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

/** Elbow and hand of each arm. The person faces +Z, with the left arm at +X. */
const ARMS: Readonly<Record<Mood, readonly [left: readonly [Point, Point], right: readonly [Point, Point]]>> = {
  // One arm at rest, the other filming with a phone.
  watch: [[[0.27, 1.12, 0.02], [0.24, 0.9, 0.12]], [[-0.27, 1.16, 0.12], [-0.12, 1.42, 0.3]]],
  cheer: [[[0.34, 1.6, 0.05], [0.26, 1.92, 0.08]], [[-0.34, 1.6, 0.05], [-0.26, 1.92, 0.08]]],
  wave: [[[0.27, 1.12, 0.02], [0.24, 0.9, 0.12]], [[-0.34, 1.56, 0.06], [-0.32, 1.86, 0.1]]],
  warn: [[[0.42, 1.44, 0.08], [0.6, 1.68, 0.12]], [[-0.42, 1.44, 0.08], [-0.6, 1.68, 0.12]]],
  work: [[[0.27, 1.12, 0.02], [0.24, 0.9, 0.12]], [[-0.27, 1.12, 0.02], [-0.24, 0.9, 0.12]]],
  mend: [[[0.27, 1.14, 0.08], [0.16, 1.12, 0.38]], [[-0.27, 1.14, 0.08], [-0.16, 1.12, 0.38]]],
  carry: [[[0.27, 1.14, 0.08], [0.16, 1.12, 0.38]], [[-0.27, 1.14, 0.08], [-0.16, 1.12, 0.38]]],
};

/** Metres that a mechanic walks each way with a tyre, and seconds for there and back. */
const WALK = 2;
const ROUND = 9;
/** Where the mechanics' clothes are in the shared texture: left of the first number, below the second. */
const CLOTHES = [0.25, 0.875] as const;

/** A flag on a stick, held in a fist. */
function banner([x, y, z]: Point, swing: number): BufferGeometry[] {
  return [
    mark(limb([x, y - 0.1, z], [x - 0.04, y + 0.64, z + 0.02], 0.012, 0.012), DARK, swing),
    mark(new BoxGeometry(0.62, 0.4, 0.008, 5, 1, 1).translate(x - 0.36, y + 0.42, z + 0.02), FLAG, swing),
  ];
}

/** A tyre held upright in front of the chest. */
const tyre = (): BufferGeometry => mark(new TorusGeometry(0.235, 0.095, 8, 20).scale(1, 1, 1.15).rotateY(Math.PI / 2).translate(0, 1.13, 0.52), DARK);

/** Stand-in for the downloaded people. */
function figure(mood: Mood): BufferGeometry {
  const top = mood === 'warn' ? VEST : TOP;
  const parts = [
    mark(new CapsuleGeometry(0.165, 0.36, 4, 10).scale(1.12, 1, 0.74).translate(0, 1.19, 0), top),
    mark(new CapsuleGeometry(0.15, 0.08, 3, 10).scale(1.08, 1, 0.8).translate(0, 0.92, 0), LEGS),
    mark(new CylinderGeometry(0.052, 0.06, 0.12, 8).translate(0, 1.5, 0), SKIN),
    mark(new SphereGeometry(0.107, 12, 9).scale(0.9, 1.14, 1).translate(0, 1.63, 0.01), SKIN),
    mark(new SphereGeometry(0.119, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.94, 1.1, 1.04).rotateX(-0.32).translate(0, 1.64, -0.005), HAIR),
  ];
  for (const s of [1, -1]) {
    parts.push(
      mark(limb([s * 0.09, 0.92, 0], [s * 0.1, 0.5, 0.02], 0.088, 0.066), LEGS),
      mark(limb([s * 0.1, 0.5, 0.02], [s * 0.11, 0.08, 0], 0.066, 0.05), LEGS),
      mark(new BoxGeometry(0.1, 0.09, 0.26).translate(s * 0.115, 0.045, 0.05), DARK),
      mark(new SphereGeometry(0.075, 8, 6).translate(s * 0.19, 1.4, 0), top),
    );
  }
  const swings = mood === 'watch' || mood === 'work' || mood === 'mend' || mood === 'carry' ? [0, 0] : mood === 'wave' ? [0, 1] : [1, 1];
  ARMS[mood].forEach(([elbow, hand], i) => {
    const swing = swings[i] ?? 0;
    parts.push(
      mark(limb([i === 0 ? 0.2 : -0.2, 1.4, 0], elbow, 0.058, 0.046), top, swing * 0.4),
      mark(limb(elbow, hand, 0.045, 0.034), top === VEST ? DARK : TOP, swing),
      mark(new SphereGeometry(0.047, 7, 5).translate(...hand), SKIN, swing),
    );
  });
  if (mood === 'watch') parts.push(mark(new BoxGeometry(0.15, 0.08, 0.012).translate(-0.06, 1.47, 0.32), DARK));
  if (mood === 'carry') parts.push(tyre());
  if (mood === 'wave') parts.push(...banner([-0.32, 1.86, 0.1], 1));
  return merge(parts);
}

/** The movements of someone at work, as a change to a point or a direction of the body. */
function atWork(mood: Mood, look: Node<'float'>, v: Node<'vec3'>, isPoint: boolean): Node<'vec3'> {
  const { x, y } = positionGeometry;
  const clock = ENV.clock.add(look.mul(57));
  const pivot = (height: number): Node<'vec3'> => vec3(0, isPoint ? height : 0, 0);
  const pitch = (p: Node<'vec3'>, angle: Node<'float'>, height: number): Node<'vec3'> => {
    const q = p.sub(pivot(height));
    return vec3(q.x, q.y.mul(cos(angle)).sub(q.z.mul(sin(angle))), q.y.mul(sin(angle)).add(q.z.mul(cos(angle)))).add(pivot(height));
  };
  const turn = (p: Node<'vec3'>, angle: Node<'float'>): Node<'vec3'> => vec3(p.x.mul(cos(angle)).add(p.z.mul(sin(angle))), p.y, p.z.mul(cos(angle)).sub(p.x.mul(sin(angle))));
  if (mood === 'mend') {
    // Leans over the car, with quick hands and slow looks around.
    const hands = smoothstep(0.2, 0.42, positionGeometry.z).mul(smoothstep(1, 1.1, y));
    const busy = sin(clock.mul(6.5)).mul(sin(clock.mul(1.1)).mul(0.5).add(0.5)).mul(hands).mul(0.09);
    const lean = smoothstep(0.86, 1.14, y).mul(sin(clock.mul(0.6)).mul(0.14).add(0.55));
    return pitch(isPoint ? v.add(vec3(busy.mul(0.6), busy, 0)) : v, lean, 0.95);
  }
  if (mood === 'carry') {
    const phase = fract(clock.div(ROUND));
    const side = x.mul(14).clamp(-1, 1);
    const stride = smoothstep(0.62, 0.95, y).oneMinus().mul(sin(clock.mul(5.2))).mul(side).mul(0.42);
    const about = smoothstep(0.46, 0.54, phase).add(smoothstep(0.94, 1, phase)).mul(Math.PI);
    const there = phase.sub(0.5).abs().mul(-4).add(1).mul(WALK);
    const walking = turn(pitch(v, stride, 0.95), about);
    return isPoint ? walking.add(vec3(0, sin(clock.mul(10.4)).mul(0.012), there)) : walking;
  }
  return turn(v, smoothstep(1.46, 1.6, y).mul(sin(clock.mul(0.8)).mul(0.5)).add(smoothstep(0.95, 1.4, y).mul(sin(clock.mul(0.37)).mul(0.12))));
}

/** Clothes in the colours of the team: its own for the cloth, its second one for the trim. */
function uniformOf(texel: Node<'vec3'>, team: Node<'float'>): Node<'vec3'> {
  const pick = (which: 0 | 1): Node<'vec3'> =>
    COLOURS.reduce<Node<'vec3'>>((sum, pair, i) => {
      const { r, g, b } = new Color(pair[which]);
      return sum.add(vec3(r, g, b).mul(step(team.sub(i).abs(), 0.5)));
    }, vec3(0));
  // The cloth is dark blue. Trim, badges, and lettering are red or white, and all become plain trim.
  const trim = smoothstep(0.1, 0.22, texel.r.sub(texel.b.mul(0.35)));
  const folds = texel.b.div(0.1).clamp(0.35, 1.5);
  return mix(pick(0).mul(folds).mul(0.8), pick(1).mul(0.75), trim);
}

/** Colours, movement, and a leap out of the way when the car comes close. */
function crowdMaterial(map: Texture | null, crew: Mood | null = null): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const place = attribute<'vec4'>('place', 'vec4');
  const look = attribute<'vec2'>('look', 'vec2').x;
  const yaw = attribute<'vec2'>('look', 'vec2').y;
  const body = attribute<'vec2'>('body', 'vec2');
  const is = (part: number) => step(part - 0.5, body.x).mul(step(body.x, part + 0.5));
  const varied = (k: number) => fract(look.mul(k));

  const beat = ENV.clock.mul(varied(17).mul(2).add(5)).add(look.mul(40));
  const height = varied(23).mul(0.16).add(0.92);
  const swing = body.y;
  const local = (crew ? atWork(crew, look, positionGeometry, true) : positionGeometry)
    .add(vec3(sin(beat).mul(swing).mul(0.09), max(sin(beat.mul(1.0)), 0).mul(swing.mul(0.05)), 0))
    // People shift their weight.
    .add(vec3(sin(ENV.clock.mul(0.7).add(look.mul(30))).mul(0.018).mul(positionGeometry.y), 0, 0))
    .mul(height);
  const turned = (v: typeof local) => vec3(v.x.mul(cos(yaw)).add(v.z.mul(sin(yaw))), v.y, v.z.mul(cos(yaw)).sub(v.x.mul(sin(yaw))));
  const away = place.xz.sub(ENV.car.xz);
  const gap = max(away.length(), 0.05);
  const leap = smoothstep(1.4, 5.2, gap).oneMinus();
  const shove = away.div(gap).mul(leap.mul(4));
  const hop = leap.mul(leap.oneMinus()).mul(1.6);
  m.positionNode = place.xyz.add(turned(local)).add(vec3(shove.x, hop, shove.y));
  m.normalNode = cameraViewMatrix.mul(vec4(turned(crew ? atWork(crew, look, normalGeometry, false) : normalGeometry), 0)).xyz;

  const hue = (k: number) => vec3(0, 0.33, 0.67).add(varied(k)).mul(Math.PI * 2);
  const jacket = mix(vec3(varied(11).mul(0.22).add(0.03)), mix(vec3(0.2), cos(hue(7)).mul(0.17).add(0.19), 0.62).mul(varied(43).mul(0.7).add(0.45)), step(0.45, varied(19)));
  const trousers = mix(vec3(0.02, 0.028, 0.045), vec3(0.17, 0.13, 0.085), step(0.68, varied(13)));
  const skin = mix(color('#dba888'), color('#5b3826'), varied(5).mul(varied(5)));
  const hair = mix(mix(color('#17110d'), color('#5a3b22'), varied(29)), mix(vec3(0.3), cos(hue(31)).mul(0.2).add(0.24), 0.6), step(0.7, varied(37)));
  const flag = mix(vec3(0.75), cos(hue(41)).mul(0.3).add(0.32), step(0.12, positionGeometry.y.sub(2.2).abs()));
  let own: Node<'vec3'> = skin
    .mul(is(SKIN))
    .add(jacket.mul(is(TOP)))
    .add(trousers.mul(is(LEGS)))
    .add(hair.mul(is(HAIR)))
    .add(vec3(0.018).mul(is(DARK)))
    .add(flag.mul(is(FLAG)))
    .add(mix(color('#e8691c'), vec3(0.8), step(positionGeometry.y.sub(1.2).abs(), 0.035)).mul(is(VEST)));
  if (crew) own = mix(own, uniformOf(vec3(0, 0, 0.1), place.w), is(TOP));
  if (map) {
    const texel = texture(map, uv()).rgb;
    const dye = mix(vec3(0.75), cos(hue(7)).mul(0.4).add(0.8), 0.7).mul(varied(43).mul(0.5).add(0.6));
    const flesh = smoothstep(1.06, 1.22, texel.r.div(texel.g.max(0.004)));
    const cloth = step(uv().x, CLOTHES[0]).mul(step(CLOTHES[1], uv().y));
    const worn = crew ? mix(texel, uniformOf(texel, place.w), cloth) : texel;
    own = own.add(texel.mul(mix(dye, vec3(1), flesh)).mul(is(CROWD))).add(worn.mul(is(STAFF)));
  }
  // Snow settles on heads and shoulders.
  own = mix(own, color('#dfe6ee'), ENV.snow.mul(smoothstep(0.6, 0.95, normalGeometry.y)).mul(0.7));
  m.colorNode = vec4(own, 1);
  m.emissiveNode = own.mul(is(VEST)).mul(float(0.12));
  return m;
}

const MOODS: readonly Mood[] = ['watch', 'cheer', 'wave', 'warn', 'work', 'mend', 'carry'];
const CREW: readonly Mood[] = ['work', 'mend', 'carry'];
/** The mechanic whose hands are in front of him. */
const HANDY = 1;
const CAPACITY = 420;
/** Metres within which people are drawn in full detail. */
const NEAR = 20;

/** Copies of one figure. */
class Troop {
  readonly meshes: readonly Mesh[];
  private readonly geometries: readonly InstancedBufferGeometry[];
  private readonly place = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly look = new InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2);

  constructor(sources: readonly BufferGeometry[], material: MeshStandardNodeMaterial, shadows = true) {
    for (const a of [this.place, this.look]) a.setUsage(DynamicDrawUsage);
    this.geometries = sources.map((source) => {
      const geometry = new InstancedBufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'body']) geometry.setAttribute(name, source.getAttribute(name));
      geometry.setIndex(source.getIndex());
      geometry.setAttribute('place', this.place);
      geometry.setAttribute('look', this.look);
      geometry.instanceCount = 0;
      return geometry;
    });
    this.meshes = this.geometries.map((geometry) => {
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      mesh.layers.set(DETAIL_LAYER);
      mesh.receiveShadow = true;
      return mesh;
    });
  }

  show(people: readonly Spectator[]): void {
    const count = Math.min(people.length, CAPACITY);
    for (let i = 0; i < count; i++) {
      const p = people[i];
      if (!p) break;
      this.place.setXYZW(i, p.x, p.y, p.z, p.team ?? 0);
      this.look.setXY(i, p.look, p.yaw);
    }
    for (const g of this.geometries) g.instanceCount = count;
    for (const m of this.meshes) m.visible = count > 0;
    this.place.needsUpdate = this.look.needsUpdate = true;
  }
}

/** Marks a downloaded person: raised hands move most. Returns the highest point too, where a flag fits. */
export function prepare(source: BufferGeometry, part: number, lively: boolean): { geometry: BufferGeometry; top: Point; swing: number } {
  const geometry = source.clone();
  const p = geometry.getAttribute('position');
  const body = new Float32Array(p.count * 2);
  let top: Point = [0, 0, 0];
  let swing = 0;
  let crown = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.1) crown = Math.max(crown, p.getY(i));
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const raised = lively ? MathUtils.smoothstep(y, 1.35, 1.9) * MathUtils.smoothstep(Math.abs(x), 0.14, 0.3) : 0;
    // Heads are never dyed: colour alone does not tell every skin from cloth.
    const head = y > crown - 0.29 && Math.abs(x) < 0.17;
    body.set([part === CROWD && head ? STAFF : part, raised], i * 2);
    if (y > top[1]) [top, swing] = [[x, y, z], raised];
  }
  geometry.setAttribute('body', new BufferAttribute(body, 2));
  return { geometry, top, swing };
}

/** Draws the people closest to the viewer. */
export class Spectators {
  readonly root = new Group();
  /** Figures to choose from for each mood, each with a detailed and a simple version. */
  private readonly casts = new Map<Mood, readonly (readonly [near: Troop, far: Troop])[]>();

  constructor(model: Model | null) {
    const meshes = new Map<string, Mesh>();
    model?.scene.updateMatrixWorld(true);
    model?.scene.traverse((o) => {
      if (o instanceof Mesh) meshes.set(o.name, o);
    });
    const [first] = meshes.values();
    const map = first?.material instanceof MeshStandardMaterial ? first.material.map : null;
    const crowd = crowdMaterial(map);
    for (const mood of MOODS) {
      const crew = CREW.includes(mood);
      const material = crew ? crowdMaterial(map, mood) : crowd;
      const role = mood === 'wave' ? 'cheer' : crew ? 'work' : mood;
      const cast: [Troop, Troop][] = [];
      for (let i = 0; ; i++) {
        const [near, far] = [meshes.get(`${role}_${i}_near`), meshes.get(`${role}_${i}_far`)];
        if (!near || !far) break;
        if (crew && mood !== 'work' && i !== HANDY) continue;
        const part = role === 'cheer' || role === 'watch' ? CROWD : STAFF;
        const [close, distant] = [near, far].map((mesh) => prepare(mesh.geometry, part, role === 'cheer'));
        if (!close || !distant) break;
        // Flags go to those with a hand above their head.
        const flag = mood === 'wave' ? merge(banner(close.top, close.swing)) : mood === 'carry' ? tyre() : null;
        if (mood === 'wave' && (close.top[1] < 1.9 || close.swing < 0.5)) continue;
        cast.push([new Troop([close.geometry, ...(flag ? [flag] : [])], material), new Troop([distant.geometry, ...(flag ? [flag] : [])], material, false)]);
      }
      if (cast.length === 0) {
        const troop = new Troop([figure(mood)], material);
        cast.push([troop, troop]);
      }
      for (const troop of new Set(cast.flat())) this.root.add(...troop.meshes);
      this.casts.set(mood, cast);
    }
  }

  show(people: readonly Spectator[], eye: Vector3): void {
    const close = (p: Spectator): boolean => (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 < NEAR * NEAR;
    for (const [mood, cast] of this.casts) {
      const mine = people.filter((p) => p.mood === mood);
      cast.forEach(([near, far], i) => {
        const these = mine.filter((p) => Math.floor(p.look * 997) % cast.length === i);
        if (near === far) near.show(these);
        else {
          near.show(these.filter(close));
          far.show(these.filter((p) => !close(p)));
        }
      });
    }
  }
}
