import { convertToTexture, dot, float, mix, screenSize, screenUV, vec2, vec3, vec4 } from 'three/tsl';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import type { Node } from 'three/webgpu';

/** Widens small reflections on the bodywork, 0..1, so they do not break up into white dots. */
export const GLOSS = 0.25;
/** How much of its neighbours each pixel takes on, 0..1. */
const BLEND = 0.12;
/** How far lone bright pixels are brought down to their neighbours, 0..1. */
const CALM = 0.5;

/** Smooths edges, lone bright pixels, and fine grain. Takes display colours, after tone mapping. */
export function softened(shown: Node<'vec4'>): Node<'vec4'> {
  const image = convertToTexture(fxaa(shown));
  const luma = (c: Node<'vec3'>): Node<'float'> => dot(c, vec3(0.299, 0.587, 0.114));
  const own = image.sample(screenUV).rgb;
  let sum: Node<'vec3'> = own.mul(4);
  let brightest: Node<'float'> = float(0);
  for (const [x, y, weight] of [[-1, 0, 2], [1, 0, 2], [0, -1, 2], [0, 1, 2], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]] as const) {
    const near = image.sample(screenUV.add(vec2(x, y).div(screenSize))).rgb;
    sum = sum.add(near.mul(weight));
    brightest = brightest.max(luma(near));
  }
  const calmed = own.mul(mix(1, brightest.div(luma(own).max(0.001)).min(1), CALM));
  return vec4(mix(calmed, sum.div(16), BLEND), 1);
}
