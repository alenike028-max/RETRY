import { readFileSync } from 'node:fs';
import { type Object3D, PerspectiveCamera, Vector3 } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/game/cars';
import { stroke, strokeTime, WiperRig } from '../src/render/wipers';

/** The shapes of a car model, without its pictures, which need a browser. */
async function shapes(model: string): Promise<Object3D> {
  const file = readFileSync(`public/models/${model}`);
  const size = file.readUInt32LE(12);
  const json = JSON.parse(file.toString('utf8', 20, 20 + size)) as Record<string, unknown> & { meshes: { primitives: { material?: number }[] }[] };
  Object.assign(json, { images: undefined, textures: undefined, materials: undefined, samplers: undefined });
  for (const mesh of json.meshes) for (const p of mesh.primitives) delete p.material;
  json.extensionsUsed = json.extensionsRequired = ['EXT_meshopt_compression'];
  const text = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const head = Buffer.from(file.subarray(0, 20));
  const rest = file.subarray(20 + size);
  head.writeUInt32LE(20 + padded.length + rest.length, 8);
  head.writeUInt32LE(padded.length, 12);
  const all = Uint8Array.from(Buffer.concat([head, padded, rest]));
  await MeshoptDecoder.ready;
  return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(all.buffer, '')).scene;
}

describe('wiper stroke', () => {
  it('goes up, comes back, and slows down at both ends', () => {
    expect([0, 0.5, 1, 1.5, 2].map((p) => +stroke(p).toFixed(6))).toEqual([0, 0.5, 1, 0.5, 0]);
    expect(stroke(0.05)).toBeLessThan(0.02);
    for (const f of [0.1, 0.4, 0.9]) expect(stroke(strokeTime(f))).toBeCloseTo(f);
  });
});

describe.each(CARS.flatMap((c) => (c.model ? [{ name: c.name, model: c.model, eye: c.eye }] : [])))('wipers of the $name', ({ model, eye }) => {
  it('sweep up across the glass, resting on it, from a pivot that stays still', async () => {
    const scene = await shapes(model);
    const part = (name: string): Object3D => scene.getObjectByName(name) ?? expect.fail(name);
    const rig = new WiperRig(part('glass'), [part('wiper_a'), part('wiper_b')]);
    expect(rig.blades).toHaveLength(2);
    for (const blade of rig.blades) {
      const at = (sweep: number) => {
        rig.pose(sweep);
        return rig.onGlass(blade.tip());
      };
      const pivot = rig.onGlass(blade.root.position);
      const [rest, middle, top] = [at(0), at(0.5), at(1)];
      expect(rest.x).toBeLessThan(pivot.x - 0.3);
      expect(middle.y).toBeGreaterThan(rest.y + 0.2);
      expect(top.y).toBeGreaterThan(pivot.y + 0.4);
      expect(Math.abs(top.x - pivot.x)).toBeLessThan(0.2);
      for (const sweep of [0.2, 0.4, 0.6, 0.8, 1]) {
        rig.pose(sweep);
        const { least, most } = rig.clearance(blade);
        expect(least).toBeGreaterThan(-0.012);
        expect(most).toBeLessThan(0.09);
      }
    }
  });

  it('are found by the lens where the driver sees them', async () => {
    const scene = await shapes(model);
    const part = (name: string): Object3D => scene.getObjectByName(name) ?? expect.fail(name);
    const rig = new WiperRig(part('glass'), [part('wiper_a'), part('wiper_b')]);
    const camera = new PerspectiveCamera(70, 1.6, 0.1, 100);
    camera.position.set(...eye);
    camera.lookAt(new Vector3(...eye).add(new Vector3(0, -0.02, 1)));
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    const { rows } = rig.screenToGlass(camera, scene.matrixWorld);
    rig.pose(0.6);
    const [blade] = rig.blades;
    if (!blade) throw new Error();
    // A point of the glass plane, seen on the screen, must come back to where it was.
    const { x, y } = rig.onGlass(blade.tip());
    const ndc = rig.fromGlass(x, y).project(camera);
    const seen = new Vector3(ndc.x, ndc.y, 1);
    const [px, py, w] = rows.map((r) => r.dot(seen)) as [number, number, number];
    expect(w).toBeGreaterThan(0);
    expect(px / w).toBeCloseTo(x, 4);
    expect(py / w).toBeCloseTo(y, 4);
    const f = blade.fraction(px / w, py / w);
    expect(f).toBeGreaterThan(0.5);
    expect(f).toBeLessThan(0.7);
  });
});
