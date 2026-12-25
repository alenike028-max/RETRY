import { readdirSync, readFileSync, statSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { pack } from '../tools/pack_models.mjs';

/** A 5 x 5 grid of points, as an uncompressed file. */
function grid(): { file: Buffer; points: number[][] } {
  const points = Array.from({ length: 25 }, (_, i) => [(i % 5) * 0.531 - 1.2, Math.sin(i) * 0.4, Math.floor(i / 5) * 0.713]);
  const index: number[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) index.push(r * 5 + c, r * 5 + c + 5, r * 5 + c + 1, r * 5 + c + 1, r * 5 + c + 5, r * 5 + c + 6);
  const position = Buffer.from(new Float32Array(points.flat()).buffer);
  const triangles = Buffer.from(new Uint16Array(index).buffer);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'grid' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_1: 0 }, indices: 1 }] }],
    accessors: [
      { type: 'VEC3', componentType: 5126, count: 25, bufferView: 0, min: [-1.2, -0.4, 0], max: [1, 0.4, 2.9] },
      { type: 'SCALAR', componentType: 5123, count: index.length, bufferView: 1 },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: position.length }, { buffer: 0, byteOffset: position.length, byteLength: triangles.length }],
    buffers: [{ byteLength: position.length + triangles.length }],
  };
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const words = (...n: number[]): Buffer => Buffer.from(new Uint32Array(n).buffer);
  const size = position.length + triangles.length;
  return { points, file: Buffer.concat([words(0x46546c67, 2, 28 + text.length + size, text.length, 0x4e4f534a), Buffer.from(text), words(size, 0x004e4942), position, triangles]) };
}

/** Which of the points each triangle uses, whatever the order. Fails for a point moved by more than a tenth of a millimetre. */
const triangles = (g: BufferGeometry, points: number[][]): string[] => {
  const p = g.getAttribute('position') as BufferAttribute;
  const names = Array.from(g.getIndex()?.array ?? [], (i) => points.findIndex(([x = 0, y = 0, z = 0]) => Math.hypot(p.getX(i) - x, p.getY(i) - y, p.getZ(i) - z) < 1e-4));
  expect(names).not.toContain(-1);
  return Array.from({ length: names.length / 3 }, (_, t) => names.slice(t * 3, t * 3 + 3).sort((a, b) => a - b).join()).sort();
};

describe('packed models', () => {
  it('come back with the same triangles', async () => {
    const { file, points } = grid();
    const packed = await pack(file);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const load = async (b: Buffer): Promise<BufferGeometry> => {
      const { scene } = await loader.parseAsync(new Uint8Array(b).buffer, '');
      let found: BufferGeometry | undefined;
      scene.traverse((o) => { if (o instanceof Mesh) found = o.geometry as BufferGeometry; });
      if (!found) throw new Error('No mesh');
      return found;
    };
    const [before, after] = [await load(file), await load(packed)];
    expect(after.getAttribute('position').count).toBe(points.length);
    expect(after.getAttribute('position').array).toBeInstanceOf(Float32Array);
    expect(after.getAttribute('uv1')).toBeUndefined();
    expect(triangles(after, points)).toEqual(triangles(before, points));
  });

  it('keep the download small', () => {
    const size = (f: string): number => statSync(`public/models/${f}`).size;
    for (const f of readdirSync('public/models').filter((name) => name.endsWith('.glb'))) {
      expect(readFileSync(`public/models/${f}`).includes('EXT_meshopt_compression'), f).toBe(true);
      expect(size(f), f).toBeLessThan(5e6);
    }
  });
});
