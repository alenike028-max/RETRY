import { color, mix, normalWorld, smoothstep, texture, uniform, uv, vec4 } from 'three/tsl';
import type { MeshStandardNodeMaterial, Node } from 'three/webgpu';
import { ENV } from './environment';

/** Covers what faces up in snow, as much as the weather has left. */
export const whitened = (tone: Node<'vec3'>): Node<'vec3'> => mix(tone, color('#dfe6ee'), ENV.snow.mul(smoothstep(0.35, 0.8, normalWorld.y)).mul(0.85));

/** Lets snow settle on a material with a plain colour or a colour map. */
export function snowCovered<T extends MeshStandardNodeMaterial>(m: T): T {
  const paint = vec4(uniform(m.color), 1);
  const own = m.map ? texture(m.map, uv()).mul(paint) : paint;
  m.colorNode = vec4(whitened(own.rgb), own.a);
  return m;
}
