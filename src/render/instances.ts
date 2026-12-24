import { DynamicDrawUsage, Group, InstancedMesh, type Matrix4 } from 'three/webgpu';
import type { PropPart } from './props';

/** Copies of one object, grouped by the world chunk they belong to. */
export class InstancePool {
  readonly root = new Group();
  private readonly chunks = new Map<string, readonly Matrix4[]>();
  private meshes: InstancedMesh[] = [];
  private capacity = 0;
  private stale = false;

  constructor(
    private readonly parts: readonly PropPart[],
    private readonly shadows = true,
  ) {}

  set(key: string, matrices: readonly Matrix4[]): void {
    if (matrices.length === 0) return;
    this.chunks.set(key, matrices);
    this.stale = true;
  }

  delete(key: string): void {
    if (this.chunks.delete(key)) this.stale = true;
  }

  /** Uploads changes. Call once per frame. */
  flush(): void {
    if (!this.stale) return;
    this.stale = false;
    let count = 0;
    for (const list of this.chunks.values()) count += list.length;
    if (count > this.capacity) this.grow(Math.ceil(count * 1.5));
    for (const mesh of this.meshes) {
      let i = 0;
      for (const list of this.chunks.values()) for (const m of list) mesh.setMatrixAt(i++, m);
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private grow(capacity: number): void {
    this.capacity = capacity;
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.meshes = this.parts.map(({ geometry, material }) => {
      const mesh = new InstancedMesh(geometry, material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    });
  }
}
