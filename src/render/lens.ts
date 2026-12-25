import { atan, color, cos, dot, float, floor, fract, hash, mix, mod, screenSize, screenUV, sin, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Node, PassNode, Texture } from 'three/webgpu';
import { ENV } from './environment';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/** What is on the glass between the player and the world. */
export const LENS = {
  /** Raindrops, 0..1. */
  water: uniform(0),
  /** Snowflakes that land on the glass and melt, 0..1. */
  flakes: uniform(0),
  mud: uniform(0),
  /** Moves the mud pattern, so new splashes land elsewhere. */
  mudSeed: uniform(0),
  /** 1 when wipers sweep the view, as inside the car. */
  swept: uniform(0),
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
function drops(uv: Vec2Node, scale: number, speed: number): Vec2Node {
  const column = floor(uv.x.mul(scale));
  const slide = LENS.time.mul(speed).mul(hash(column).mul(0.8).add(0.4));
  const grid = vec2(uv.x.mul(scale), uv.y.mul(scale * 0.6).add(slide));
  const cell = floor(grid);
  const inside = fract(grid).sub(0.5);
  const seed = hash(cell.x.add(cell.y.mul(157)).add(scale));
  const life = fract(seed.add(LENS.time.mul(0.13)));
  const centre = vec2(seed.sub(0.5).mul(0.5), fract(seed.mul(17)).sub(0.5).mul(0.4));
  const shown = smoothstep(0.75, 1, life).oneMinus().mul(smoothstep(0.35, 0.55, seed.add(LENS.water.mul(0.5)).sub(0.12)));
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

/** 0 right after a blade has passed, rising to 1 before the next pass. */
function sinceWiped(uv: Vec2Node): FloatNode {
  const aspect = screenSize.x.div(screenSize.y);
  const p = uv.sub(vec2(0.32, -0.12)).mul(vec2(aspect, 1));
  const angle = atan(p.y, p.x).div(Math.PI).oneMinus().clamp(0, 1);
  const up = mod(LENS.phase.sub(angle).add(2), 2);
  const down = mod(LENS.phase.sub(float(2).sub(angle)).add(4), 2);
  const inReach = smoothstep(1.25, 1.35, p.length()).oneMinus();
  return mix(float(1), smoothstep(0.02, 1.1, up.min(down)), inReach);
}

/** Final image: scene, wet or muddy glass, glow, and vignette. */
export function lensOutput(scene: PassNode, noise: Texture, glow: boolean) {
  const image = scene.getTextureNode();
  const uv = screenUV;
  const aspect = screenSize.x.div(screenSize.y);
  const flat = vec2(uv.x.mul(aspect), uv.y.oneMinus());
  // Inside the car, drops and mud are on the windows, not on the dashboard.
  const outside = smoothstep(0.9, 1.5, scene.getViewZNode().negate());
  const wet = mix(float(1), sinceWiped(vec2(uv.x, uv.y.oneMinus())).mul(outside), LENS.swept);
  const bend = drops(flat, 9, 0.5).add(drops(flat.add(3.7), 19, 0.22)).add(drops(flat.add(8.1), 34, 0.05)).mul(wet).mul(LENS.water.min(1));
  const seen = image.sample(uv.add(vec2(bend.x.div(aspect), bend.y.negate())));
  const glint = smoothstep(0.012, 0.06, bend.y).mul(0.12);

  const splash = texture(noise, flat.mul(0.55).add(LENS.mudSeed)).g.mul(0.62).add(texture(noise, flat.mul(0.16).add(LENS.mudSeed.mul(1.7))).r.mul(0.38));
  const cover = smoothstep(0.86, 0.92, splash.add(LENS.mud.mul(0.34)).add(uv.y.sub(0.5).mul(0.1))).mul(smoothstep(0, 0.08, LENS.mud)).mul(mix(float(1), wet, LENS.swept));
  const dirt = color('#38291a').mul(splash.mul(0.7).add(0.35)).mul(0.5);

  let shown = seen.rgb.add(glint.mul(LENS.water));
  if (glow) shown = shown.add(bloom(vec4(image.rgb.min(GLOW_LIMIT), 1), 0.1, 0.4, 2.2).rgb);
  // Deeper shadows and richer colour than the raw light gives.
  const contrast = shown.div(0.18).max(0).pow(1.2).mul(0.18);
  shown = mix(vec3(dot(contrast, vec3(0.2126, 0.7152, 0.0722))), contrast, 1.12).max(0);
  const cold = flakes(flat, 7).max(flakes(flat.add(5.3), 13)).max(flakes(flat.add(2.9), 22).mul(0.8)).mul(wet);
  shown = mix(shown, ENV.fog.mul(0.95).add(0.05), cold.mul(0.7));
  shown = mix(shown, dirt, cover.mul(0.93));
  const edge = dot(uv.sub(0.5), uv.sub(0.5));
  const vignette = float(1).sub(edge.mul(0.55)).sub(edge.mul(LENS.shock).mul(1.6)).max(0);
  const flutter = sin(LENS.time.mul(38)).mul(0.03).mul(LENS.shock);
  return vec4(shown.mul(vignette.add(flutter)).add(vec3(0.12, 0.01, 0).mul(edge).mul(LENS.shock)), 1);
}
