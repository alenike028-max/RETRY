import { readFileSync } from 'node:fs';
import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';

interface Gltf {
  nodes: { name: string; rotation?: number[] }[];
  animations: { name: string; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { output: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number }[];
  bufferViews: { byteOffset?: number }[];
}

const file = readFileSync('public/models/driver.glb');
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength)) as Gltf;

/** How far a pose turns a bone from rest, in radians. */
function turned(pose: string, bone: string): number {
  const node = gltf.nodes.findIndex((n) => n.name === bone);
  const clip = gltf.animations.find((a) => a.name === pose);
  const channel = clip?.channels.find((c) => c.target.node === node && c.target.path === 'rotation');
  const accessor = gltf.accessors[clip?.samplers[channel?.sampler ?? -1]?.output ?? -1];
  if (!accessor) throw new Error(`No ${bone} in ${pose}`);
  const start = 28 + jsonLength + (gltf.bufferViews[accessor.bufferView]?.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const at = (i: number): number => file.readFloatLE(start + i * 4);
  return new Quaternion(at(0), at(1), at(2), at(3)).angleTo(new Quaternion().fromArray(gltf.nodes[node]?.rotation ?? []));
}

describe('driver poses', () => {
  it.each(['stop', 'raise', 'go'])('%s stands', (pose) => expect(turned(pose, 'thigh_L')).toBeLessThan(0.1));
  it.each(['drive', 'drive_left', 'drive_right', 'codrive'])('%s sits', (pose) => expect(turned(pose, 'thigh_L')).toBeGreaterThan(1));
  it('lifts the arm highest to raise the flag', () => {
    expect(turned('raise', 'upper_arm_R')).toBeGreaterThan(turned('go', 'upper_arm_R'));
    expect(turned('go', 'upper_arm_R')).toBeGreaterThan(turned('stop', 'upper_arm_R') * 0.8);
  });
});
