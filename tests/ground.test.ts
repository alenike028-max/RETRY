import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { ribbon, terrain } from '../src/render/ground';
import { TestTrack } from '../src/world/track';

const track = new TestTrack();

/** Share of triangles that face the sky, and so are drawn from above. */
function facingUp(g: BufferGeometry): number {
  const p = g.getAttribute('position');
  const index = g.getIndex();
  if (!index) throw new Error('Geometry has no index');
  let up = 0;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const ux = p.getX(b) - p.getX(a);
    const uz = p.getZ(b) - p.getZ(a);
    const vx = p.getX(c) - p.getX(a);
    const vz = p.getZ(c) - p.getZ(a);
    if (uz * vx - ux * vz > 0) up++;
  }
  return up / (index.count / 3);
}

describe('ground meshes', () => {
  it('terrain faces up', () => {
    expect(facingUp(terrain(track, 100, 5, 0))).toBe(1);
  });

  // The verge may fold over itself inside tight bends.
  it('road faces up', () => {
    expect(facingUp(ribbon(track))).toBeGreaterThan(0.98);
  });
});
