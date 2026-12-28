import { type BufferGeometry, Group, InstancedMesh, type Material, type Matrix4, type Sphere, type Vector3 } from 'three/webgpu';
import type { PropPart } from './props';

/** Layer of small or distant things, which the ambient occlusion pass skips to save time. */
export const DETAIL_LAYER = 1;
/** Contact shadows are centimetres wide, so further than this they are smaller than a pixel. */
const CONTACT_RANGE = 90;

/**
 * three.js sends smaller lists of copies to the graphics card again for every pass of every frame.
 * Larger ones, and those not marked as dynamic, are sent only when they change.
 */
const LEAST_CAPACITY = 1025;

/** Copies that seldom change. Call `upload` after changing them. */
export const createCopies = (geometry: BufferGeometry, material: Material, capacity: number): InstancedMesh =>
  new InstancedMesh(geometry, material, Math.max(capacity, LEAST_CAPACITY));

/** Shows the first `count` copies, and sends only those. */
export function upload(mesh: InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  const { instanceMatrix } = mesh;
  instanceMatrix.clearUpdateRanges();
  if (count === 0) return;
  instanceMatrix.addUpdateRange(0, count * 16);
  instanceMatrix.needsUpdate = true;
}

export const isDistant = ({ center, radius }: Sphere, eye: Vector3): boolean => center.distanceTo(eye) - radius > CONTACT_RANGE;

/** Copies of one object, grouped by the world chunk they belong to. */
export class InstancePool {
  readonly root = new Group();
  private readonly chunks = new Map<string, readonly Matrix4[]>();
  private meshes: InstancedMesh[] = [];
  private capacity = 0;
  private stale = false;
  private readonly casts: readonly boolean[];

  constructor(
    private readonly parts: readonly PropPart[],
    shadows = true,
    private readonly detail = false,
  ) {
    // Small parts cost a draw call and add nothing visible to the shadow.
    const sizes = parts.map((p) => p.geometry.getAttribute('position').count);
    const least = Math.max(...sizes) * 0.12;
    this.casts = sizes.map((n) => shadows && n >= least);
    // Ready from the start, so the graphics card can prepare them before the run.
    this.grow(8);
  }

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
      upload(mesh, count);
      // Copies behind the viewer are skipped, in the picture and in the shadows.
      if (count > 0) mesh.computeBoundingSphere();
    }
  }

  private grow(capacity: number): void {
    this.capacity = capacity;
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.meshes = this.parts.map(({ geometry, material }, i) => {
      const mesh = createCopies(geometry, material, capacity);
      mesh.castShadow = this.casts[i] ?? false;
      mesh.receiveShadow = true;
      if (this.detail) mesh.layers.set(DETAIL_LAYER);
      mesh.count = 0;
      mesh.visible = false;
      this.root.add(mesh);
      return mesh;
    });
  }
}
