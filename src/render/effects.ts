import { InstancedBufferGeometry, InstancedMesh, Mesh, type Node, type Object3D, SkinnedMesh } from 'three/webgpu';

/** Frees the pictures that a chain of effects draws into. The graphics card keeps them otherwise. */
export function releaseEffects(output: Node): void {
  // Only effects that draw something before the frame hold pictures. The rest is shared with other shaders.
  output.traverse((node) => {
    if (node.updateBeforeType !== 'none') node.dispose();
  });
}

/**
 * Draws once with everything in view, hidden things included, and puts all back.
 * The graphics card prepares each material when it is first drawn, which would otherwise stop the game on the road.
 */
export function revealed(scene: Object3D, draw: () => void): void {
  const undo: (() => void)[] = [];
  scene.traverse((o) => {
    const { visible, frustumCulled } = o;
    undo.push(() => {
      o.visible = visible;
      o.frustumCulled = frustumCulled;
    });
    o.visible = true;
    o.frustumCulled = false;
    if (o instanceof InstancedMesh && o.count === 0) {
      undo.push(() => (o.count = 0));
      o.count = 1;
    }
    const geometry: unknown = o instanceof Mesh ? o.geometry : null;
    if (geometry instanceof InstancedBufferGeometry && geometry.instanceCount === 0) {
      undo.push(() => (geometry.instanceCount = 0));
      geometry.instanceCount = 1;
    }
  });
  try {
    draw();
  } finally {
    for (const back of undo) back();
  }
}

/** Frees what the graphics card keeps for the bones of each figure. Copies of a model share all but these. */
export function freeSkeletons(root: Object3D): void {
  root.traverse((o) => {
    if (o instanceof SkinnedMesh) o.skeleton.dispose();
  });
}

/** Builds the first of each kind, to prepare the card for the others. */
export function oneOfEach<T extends { readonly kind: string }>(all: readonly T[], build: (first: T) => readonly Mesh[]): Mesh[] {
  const kinds = new Set<string>();
  return all.flatMap((item) => {
    if (kinds.has(item.kind)) return [];
    kinds.add(item.kind);
    return build(item);
  });
}
