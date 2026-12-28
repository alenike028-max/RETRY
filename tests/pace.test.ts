import { BoxGeometry, Frustum, Matrix4, type InstancedMesh, MeshBasicMaterial, PerspectiveCamera, StaticDrawUsage } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { InstancePool } from '../src/render/instances';
import { Pace } from '../src/render/pace';

const run = (pace: Pace, fps: number, seconds: number): void => {
  for (let i = 0; i < fps * seconds; i++) pace.frame(1 / fps);
};

describe('pace', () => {
  it('leaves a computer that keeps up alone', () => {
    const pace = new Pace();
    run(pace, 60, 60);
    expect(pace.level).toBe(0);
  });

  it('draws less when the frames stay slow, one step at a time', () => {
    const pace = new Pace();
    run(pace, 30, 4);
    expect(pace.level).toBe(1);
    run(pace, 30, 60);
    expect(pace.level).toBe(Pace.STEPS.length - 1);
  });

  it('ignores a single hitch', () => {
    const pace = new Pace();
    run(pace, 60, 3);
    pace.frame(1.2);
    run(pace, 60, 3);
    expect(pace.level).toBe(0);
  });

  it('starts again from full detail when the player picks a quality', () => {
    const pace = new Pace();
    run(pace, 30, 10);
    pace.reset();
    expect(pace.level).toBe(0);
  });
});

describe('copies of an object', () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 500);
  camera.updateMatrixWorld();
  const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const seen = (pool: InstancePool): boolean => {
    const mesh = pool.root.children[0] as InstancedMesh;
    mesh.updateMatrixWorld();
    return !mesh.frustumCulled || view.intersectsObject(mesh);
  };

  it('are skipped behind the viewer and drawn again once some are ahead', () => {
    const pool = new InstancePool([{ geometry: new BoxGeometry(), material: new MeshBasicMaterial() }]);
    pool.set('a', [new Matrix4().makeTranslation(0, 0, 60)]);
    pool.flush();
    expect(seen(pool)).toBe(false);
    pool.set('b', [new Matrix4().makeTranslation(0, 0, -60)]);
    pool.flush();
    expect(seen(pool)).toBe(true);
  });
});

describe('uploads to the graphics card', () => {
  const pool = (count: number): InstancedMesh => {
    const p = new InstancePool([{ geometry: new BoxGeometry(), material: new MeshBasicMaterial() }]);
    p.set('a', Array.from({ length: count }, () => new Matrix4()));
    p.flush();
    return p.root.children[0] as InstancedMesh;
  };

  it('happen only when copies change, not on every frame', () => {
    const { instanceMatrix } = pool(3);
    // three.js sends dynamic attributes on every frame, and small ones on every pass.
    expect(instanceMatrix.usage).toBe(StaticDrawUsage);
    expect(instanceMatrix.array.byteLength).toBeGreaterThan(65536);
  });

  it('carry only the copies in use', () => {
    expect(pool(3).instanceMatrix.updateRanges).toEqual([{ start: 0, count: 48 }]);
  });
});
