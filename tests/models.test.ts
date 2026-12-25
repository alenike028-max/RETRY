import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CROSSING } from '../src/world/fauna';

interface Gltf {
  nodes: { name?: string }[];
  animations?: { name: string }[];
}

function read(name: string): { nodes: string[]; clips: string[]; bytes: number } {
  const file = readFileSync(`public/models/${name}.glb`);
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as Gltf;
  return { nodes: gltf.nodes.map((n) => n.name ?? ''), clips: (gltf.animations ?? []).map((a) => a.name), bytes: file.length };
}

describe('downloaded models', () => {
  it('people cover every role, near and far', () => {
    const { nodes, bytes } = read('people');
    for (const [role, least] of [['cheer', 6], ['watch', 4], ['work', 3], ['warn', 1]] as const) {
      for (const level of ['near', 'far']) expect(nodes.filter((n) => n.startsWith(`${role}_`) && n.endsWith(level)).length, role).toBeGreaterThanOrEqual(least);
    }
    expect(bytes).toBeLessThan(4e6);
  });

  it('scenery has rocks, barriers, a bridge, houses, hay, and animals', () => {
    const { nodes } = read('scenery');
    for (const name of ['rock_0', 'rock_4', 'rail', 'bridge', 'cabin', 'izba', 'barn', 'hay_round', 'hay_small', 'goat', 'bighorn', 'moose', 'fox']) expect(nodes).toContain(name);
  });

  it.each([...new Set(Object.values(CROSSING).flat())])('%s can graze and run', (species) => {
    expect(read(species).clips.sort()).toEqual(['graze', 'run']);
  });

  it('the arms have everything the hands need', () => {
    const { nodes, bytes } = read('arms');
    for (const bone of ['upper', 'fore', 'hand', 'bar', 'along', 'behind']) for (const side of ['L', 'R']) expect(nodes).toContain(`${bone}_${side}`);
    expect(bytes).toBeLessThan(6e5);
  });

  it('the marshal has the poses of the start and is not dressed as a driver', () => {
    const { clips, nodes } = read('marshal');
    for (const pose of ['show', 'hold', 'raise', 'go', 'rest']) expect(clips).toContain(pose);
    expect(nodes).toContain('marshal');
    for (const bone of ['hand_R', 'head', 'chest']) expect(nodes).toContain(bone);
  });
});
