import { acos, atan, color, cos, dot, float, floor, fract, hash, mix, mod, screenSize, screenUV, sin, select, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { type Node, type PassNode, type Texture, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { MUD_LEFT, WIPER_PACE } from '../game/windscreen';
import { ENV } from './environment';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/** What is on the glass between the player and the world. */
export const LENS = {
  /** Raindrops, 0..1. */
  water: uniform(0),
  /** Snowflakes that land on the glass and melt, 0..1. */
  flakes: uniform(0),
  mud: uniform(0),
  /** Settled snow, 0..1, where no blade reaches. */
  snow: uniform(0),
  /** Mud in the reach of the blades, before the present stroke. */
  mudSwept: uniform(0),
  /** Seconds that the blades have been parked, and the same for what they find on their first way up. */
  idle: uniform(0),
  before: uniform(0),
  /** How far the drops have run down the glass, in metres. Falls when the wind pushes them up. */
  run: uniform(0),
  /** Moves the mud pattern, so new splashes land elsewhere. */
  mudSeed: uniform(0),
  /** Turn a screen point (x, y, 1), from -1 to 1, into a point of the windscreen times its depth. */
  glassX: uniform(new Vector3()),
  glassY: uniform(new Vector3()),
  glassW: uniform(new Vector3()),
  /** Depth of the windscreen from the eye, times `glassW`. */
  glassAhead: uniform(1),
  /** Turn a screen point into a direction in the car's frame. */
  rayX: uniform(new Vector3()),
  rayY: uniform(new Vector3()),
  rayZ: uniform(new Vector3()),
  eye: uniform(new Vector3()),
  /** For each blade: pivot on the glass, resting angle, and travel. */
  blades: [uniform(new Vector4()), uniform(new Vector4())],
  /** For each blade: nearest and farthest part of the rubber from the pivot. */
  reach: [uniform(new Vector2()), uniform(new Vector2())],
  /** 1 when the eye is inside the car, so everything lands on its windows. */
  inside: uniform(0),
  /** Position in the wiper cycle: 0..1 up, 1..2 down. */
  phase: uniform(0),
  /** Darkens and reddens the edges after a crash, 0..1. */
  shock: uniform(0),
  time: uniform(0),
};

/** Brightest light that may glow. The sun's disc is thousands of times brighter, and would veil half the screen. */
const GLOW_LIMIT = 6;

type Vec2Node = Node<'vec2'>;
type FloatNode = Node<'float'>;

/** Sliding drops in a grid. Returns how each pixel bends the view. */
function drops(uv: Vec2Node, scale: number, speed: number, amount: FloatNode): Vec2Node {
  const column = floor(uv.x.mul(scale));
  const slide = LENS.run.mul(speed).mul(hash(column).mul(0.8).add(0.4));
  const grid = vec2(uv.x.mul(scale), uv.y.mul(scale * 0.6).add(slide));
  const cell = floor(grid);
  const inside = fract(grid).sub(0.5);
  const seed = hash(cell.x.add(cell.y.mul(157)).add(scale));
  const life = fract(seed.add(LENS.time.mul(0.13)));
  const centre = vec2(seed.sub(0.5).mul(0.5), fract(seed.mul(17)).sub(0.5).mul(0.4));
  const shown = smoothstep(0.75, 1, life).oneMinus().mul(smoothstep(0.35, 0.55, seed.add(amount.mul(0.5)).sub(0.12)));
  const size = seed.mul(0.17).add(0.09).mul(shown).add(0.001);
  const offset = inside.sub(centre).mul(vec2(1, 0.6));
  const body = smoothstep(size.mul(0.35), size, offset.length()).oneMinus().mul(shown);
  return offset.mul(body).mul(-0.55);
}

/** Flakes that land in a grid, spread a little, and melt. Returns how much they cover. */
function flakes(uv: Vec2Node, scale: number): FloatNode {
  const grid = uv.mul(scale);
  const cell = floor(grid);
  const seed = hash(cell.x.add(cell.y.mul(131)).add(scale * 7));
  const age = LENS.time.mul(0.3).add(seed.mul(9));
  const life = fract(age);
  // Each landing picks another spot in the cell.
  const turn = hash(cell.x.add(cell.y.mul(131)).add(floor(age).mul(17)).add(scale));
  const from = fract(grid).sub(vec2(turn.mul(0.5).add(0.25), fract(turn.mul(23)).mul(0.5).add(0.25)));
  const landed = smoothstep(LENS.flakes.mul(0.55).sub(0.04), LENS.flakes.mul(0.55), fract(turn.mul(61))).oneMinus();
  const size = fract(turn.mul(37)).mul(0.13).add(0.08).mul(life.mul(-0.4).add(1));
  const arms = cos(atan(from.y, from.x).mul(6).add(turn.mul(20))).mul(0.05).add(sin(from.x.mul(31).add(turn.mul(50))).mul(0.12)).add(1);
  const body = smoothstep(size.mul(0.1), size, from.length().mul(arms)).oneMinus();
  return body.mul(smoothstep(0, 0.03, life)).mul(smoothstep(0.4, 0.85, life).oneMinus()).mul(landed);
}

/** The pane a pixel looks through: where on it, how long since a blade passed, and what lies behind the glass. */
function pane() {
  const p = vec3(vec2(screenUV.x, screenUV.y.oneMinus()).mul(2).sub(1), 1);
  const depth = dot(LENS.glassW, p);
  const front = vec2(dot(LENS.glassX, p), dot(LENS.glassY, p)).div(depth.max(0.001));
  const ahead = LENS.glassAhead.div(depth.max(0.001));
  const ray = vec3(dot(LENS.rayX, p), dot(LENS.rayY, p), dot(LENS.rayZ, p));
  // Side windows stand upright, a little inside the car's widest point.
  const facing = step(0, ray.x).mul(2).sub(1);
  const beside = facing.mul(0.76).sub(LENS.eye.x).div(ray.x.abs().max(0.001).mul(facing));
  const side = LENS.eye.zy.add(ray.zy.mul(beside));
  const onFront = step(0.001, depth).mul(step(ahead, beside));
  const at = mix(side, vec2(front.x.negate(), front.y), onFront);

  let since: FloatNode = float(60);
  let passed: FloatNode = float(0);
  let reached: FloatNode = float(0);
  LENS.blades.forEach((blade, i) => {
    const reach = LENS.reach[i];
    if (!reach) return;
    const from = front.sub(blade.xy);
    const fraction = atan(from.y, from.x.negate()).sub(blade.z).div(blade.w.max(0.01));
    // The moment of the upward stroke when the blade is here. The way down mirrors it.
    const moment = acos(fraction.clamp(0, 1).mul(-2).add(1)).div(Math.PI);
    const up = step(moment, LENS.phase);
    const down = step(float(2).sub(moment), LENS.phase);
    const cycle = mod(LENS.phase.sub(moment).add(2), 2).min(mod(LENS.phase.add(moment), 2)).div(WIPER_PACE);
    // On the first way up, what has gathered while parked is still there.
    const mine = cycle.add(LENS.idle).add(LENS.before.mul(up.oneMinus()));
    const far = from.length();
    const touched = smoothstep(reach.x.sub(0.012), reach.x, far)
      .mul(smoothstep(reach.y, reach.y.add(0.008), far).oneMinus())
      .mul(smoothstep(-0.02, 0, fraction))
      .mul(smoothstep(1, 1.012, fraction).oneMinus())
      .mul(onFront);
    since = mix(since, since.min(mine), touched);
    passed = passed.max(touched.mul(mix(up, down, step(1, LENS.phase))));
    reached = reached.max(touched);
  });
  return { at, since, passed, reached, distance: mix(beside, ahead, onFront) };
}

/** Final image: scene, wet or muddy glass, glow, and vignette. */
export function lensOutput(scene: PassNode, noise: Texture, glow: boolean) {
  const image = scene.getTextureNode();
  const uv = screenUV;
  const aspect = screenSize.x.div(screenSize.y);
  const flat = vec2(uv.x.mul(aspect), uv.y.oneMinus());
  const inside = LENS.inside;
  const glass = pane();
  // From inside, everything lies on the windows, in front of what is out there and behind the dashboard.
  // `select` and not `mix`: outside the car the pane is meaningless, and must not leak in.
  const within = inside.greaterThan(0.5);
  const on = select(within, glass.at.mul(1.25), flat);
  const seenDepth = scene.getViewZNode().negate();
  const outside = select(within, smoothstep(glass.distance.sub(0.03), glass.distance.add(0.05), seenDepth), float(1));
  // Rain covers wiped glass again within a second or two.
  const again = select(within, glass.since.mul(-1.1).exp().oneMinus(), float(1));
  const water = LENS.water.min(1).mul(again).mul(outside);
  const big = drops(on, 9, 1, water).add(drops(on.add(3.7), 19, 0.6, water));
  const small = drops(on.add(8.1), 34, 0.12, water).add(drops(on.add(1.3), 61, 0, water).mul(inside));
  // A thin film between the drops blurs the road until the blade comes back.
  const film = texture(noise, on.mul(0.9).add(vec2(0, LENS.run.mul(0.5)))).rg.sub(0.5).mul(0.03).mul(water).mul(inside);
  // Drops on a near window are small, and must not mirror the dark cabin.
  const bend = big.add(small).mul(water.mul(3).min(1)).mul(mix(float(1), float(0.4), inside)).add(film);
  const seen = image.sample(uv.add(vec2(bend.x.div(aspect), bend.y.negate())));
  const glint = smoothstep(0.004, 0.03, bend.y).mul(mix(float(0.12), float(0.2), inside));

  const splash = texture(noise, on.mul(0.55).add(LENS.mudSeed)).g.mul(0.62).add(texture(noise, on.mul(0.16).add(LENS.mudSeed.mul(1.7))).r.mul(0.38));
  const wiped = LENS.mudSwept.mul(mix(float(1), float(MUD_LEFT), glass.passed));
  const mud = select(within, mix(LENS.mud, wiped, glass.reached), LENS.mud);
  const cover = smoothstep(0.86, 0.92, splash.add(mud.mul(mix(float(0.34), float(0.56), inside))).add(uv.y.sub(0.5).mul(0.1).mul(inside.oneMinus()))).mul(smoothstep(0, 0.08, mud)).mul(outside);
  // The blade spreads a thin veil before the glass is clean.
  const smear = select(within, texture(noise, vec2(glass.at.length().mul(3), 0.3)).r.mul(mud).mul(glass.passed).mul(outside).mul(0.45), float(0));
  const dirt = color('#38291a').mul(splash.mul(0.7).add(0.35)).mul(0.5);

  let shown = seen.rgb.add(glint.mul(water));
  if (glow) shown = shown.add(bloom(vec4(image.rgb.min(GLOW_LIMIT), 1), 0.1, 0.4, 2.2).rgb);
  // Deeper shadows and richer colour than the raw light gives.
  const contrast = shown.div(0.18).max(0).pow(1.2).mul(0.18);
  shown = mix(vec3(dot(contrast, vec3(0.2126, 0.7152, 0.0722))), contrast, 1.12).max(0);
  const landed = flakes(on, 7).max(flakes(on.add(5.3), 13)).max(flakes(on.add(2.9), 22).mul(0.8)).mul(outside).mul(again.mul(0.6).add(0.4));
  // Settled snow: grains that close up into a layer, thickest along the lower edge.
  const grain = texture(noise, on.mul(1.9)).r.mul(0.55).add(texture(noise, on.mul(7.3)).g.mul(0.45));
  const layer = select(within, LENS.snow.min(glass.since.mul(0.16)).mul(outside), float(0));
  const settled = smoothstep(layer.mul(-0.75).add(0.78), layer.mul(-0.75).add(0.95), grain.add(select(within, glass.at.y.negate().max(0).mul(layer).mul(0.35), float(0)))).mul(smoothstep(0, 0.12, layer));
  const white = ENV.fog.mul(0.95).add(0.05);
  shown = mix(shown, white, landed.mul(0.7));
  shown = mix(shown, white.mul(grain.mul(0.35).add(0.75)), settled.mul(0.88));
  shown = mix(shown, dirt, cover.mul(0.93).max(smear));
  const edge = dot(uv.sub(0.5), uv.sub(0.5));
  const vignette = float(1).sub(edge.mul(0.55)).sub(edge.mul(LENS.shock).mul(1.6)).max(0);
  const flutter = sin(LENS.time.mul(38)).mul(0.03).mul(LENS.shock);
  return vec4(shown.mul(vignette.add(flutter)).add(vec3(0.12, 0.01, 0).mul(edge).mul(LENS.shock)), 1);
}
