import { Bone, BoxGeometry, Group, InstancedMesh, Light, Mesh, MeshStandardNodeMaterial, type Object3D, PerspectiveCamera, Scene, Skeleton, SkinnedMesh, Vector3 } from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { describe, expect, it, vi } from 'vitest';
import { Watchdog } from '../src/game/watchdog';
import type { Dust } from '../src/render/dust';
import { freeSkeletons, oneOfEach, releaseEffects, revealed } from '../src/render/effects';
import { Headlights } from '../src/render/headlights';
import { InstancePool } from '../src/render/instances';
import { NightCrowd } from '../src/render/nightCrowd';
import { softened } from '../src/render/smooth';

/** The lights three.js would build into every material. A change here stops the game for about a second. */
function lit(root: Object3D): number[] {
  const ids: number[] = [];
  root.traverseVisible((o) => {
    if (o instanceof Light) ids.push(o.id);
  });
  return ids;
}

describe('lights in the scene', () => {
  it('keeps the same lights when headlights go on, off, or break', () => {
    const scene = new Group();
    const lamps = new Headlights();
    scene.add(lamps.root);
    const before = lit(scene);
    expect(before).toHaveLength(2);
    lamps.set(260, [true, true]);
    expect(lit(scene)).toEqual(before);
    expect(lamps.power).toEqual([260, 260]);
    lamps.set(260, [true, false]);
    expect(lit(scene)).toEqual(before);
    expect(lamps.power).toEqual([260, 0]);
    lamps.set(0, [true, true]);
    expect(lit(scene)).toEqual(before);
    expect(lamps.power).toEqual([0, 0]);
  });

  it('keeps the same lights when night falls on the crowd', () => {
    const crowd = new NightCrowd();
    const dust = { spawn: () => undefined } as unknown as Dust;
    crowd.update(0.016, 0, new Vector3(), dust);
    const day = lit(crowd.root);
    crowd.update(0.016, 1, new Vector3(), dust);
    expect(day.length).toBeGreaterThan(0);
    expect(lit(crowd.root)).toEqual(day);
  });
});

describe('picture effects', () => {
  it('frees every picture they draw into', () => {
    const world = pass(new Scene(), new PerspectiveCamera());
    const output = softened(world.getTextureNode().add(bloom(world.getTextureNode(), 0.1)));
    let held = 0;
    let freed = 0;
    output.traverse((node) => {
      const target = (node as { renderTarget?: { addEventListener(type: string, f: () => void): void } | null }).renderTarget;
      if (!target) return;
      held++;
      target.addEventListener('dispose', () => freed++);
    });
    expect(held).toBeGreaterThan(1);
    releaseEffects(output);
    expect(freed).toBe(held);
  });
});

describe('Watchdog', () => {
  const bad = (): void => {
    throw new Error('broken');
  };

  it('lets a single bad frame pass', () => {
    const failures: unknown[] = [];
    const dog = new Watchdog((e) => failures.push(e));
    for (let i = 0; i < 200; i++) dog.run(i % 2 ? bad : () => undefined);
    expect(failures).toHaveLength(0);
  });

  it('reports once when no frame works any more', () => {
    const failures: unknown[] = [];
    const dog = new Watchdog((e) => failures.push(e));
    for (let i = 0; i < 200; i++) dog.run(bad);
    expect(failures).toHaveLength(1);
  });
});

describe('revealed', () => {
  it('shows everything for one picture and then puts it back', () => {
    const scene = new Group();
    const hidden = new Mesh(new BoxGeometry(), new MeshStandardNodeMaterial());
    hidden.visible = false;
    const none = new InstancedMesh(new BoxGeometry(), new MeshStandardNodeMaterial(), 4);
    none.count = 0;
    const parent = new Group();
    parent.visible = false;
    parent.add(none);
    scene.add(hidden, parent);
    let drawn = 0;
    revealed(scene, () => {
      drawn++;
      expect([hidden.visible, hidden.frustumCulled, parent.visible, none.count]).toEqual([true, false, true, 1]);
    });
    expect(drawn).toBe(1);
    expect([hidden.visible, hidden.frustumCulled, parent.visible, none.count]).toEqual([false, true, false, 0]);
  });

  it('puts everything back when drawing fails', () => {
    const hidden = new Mesh(new BoxGeometry(), new MeshStandardNodeMaterial());
    hidden.visible = false;
    expect(() => revealed(hidden, () => {
      throw new Error('no');
    })).toThrow('no');
    expect(hidden.visible).toBe(false);
  });
});

describe('InstancePool', () => {
  it('has something to prepare before the first copy is placed', () => {
    const pool = new InstancePool([{ geometry: new BoxGeometry(), material: new MeshStandardNodeMaterial() }]);
    expect(pool.root.children).toHaveLength(1);
    expect(pool.root.children[0]?.visible).toBe(false);
  });
});

describe('freeSkeletons', () => {
  it('frees the bones of every figure below', () => {
    const root = new Group();
    const figure = new SkinnedMesh(new BoxGeometry(), new MeshStandardNodeMaterial());
    figure.bind(new Skeleton([new Bone()]));
    figure.skeleton.computeBoneTexture();
    root.add(new Group().add(figure));
    expect(figure.skeleton.boneTexture).not.toBeNull();
    freeSkeletons(root);
    expect(figure.skeleton.boneTexture).toBeNull();
  });
});

describe('samples of the landscape', () => {
  it('cover the tunnels and rivers further along the road', () => {
    const plain = new Mesh();
    const build = vi.fn(() => [plain]);
    const kinds = ['tunnel', 'village', 'ford', 'tunnel', 'bridge'].map((kind) => ({ kind }));
    expect(oneOfEach(kinds, build)).toHaveLength(4);
    expect(build).toHaveBeenCalledTimes(4);
  });
});
