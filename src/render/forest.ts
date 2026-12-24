import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { seededRandom } from '../world/noise';
import type { Tree } from '../world/trees';
import { WORLD_HALF } from '../world/track';

const CHUNK = 170;
const BARK = new Color('#4a3826');
const NEEDLES_LOW = new Color('#14281a');
const NEEDLES_HIGH = new Color('#3f5f34');

/** A stylised spruce, about 9 m tall at scale 1. Drooping, uneven skirts of branches around a trunk. */
function spruce(layers: number, sides: number): BufferGeometry {
  const random = seededRandom(layers * 100 + sides);
  const position: number[] = [];
  const colour: number[] = [];
  const tint = new Color();
  const triangle = (points: readonly (readonly [number, number, number, Color])[]): void => {
    for (const [x, y, z, c] of points) {
      position.push(x, y, z);
      colour.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const b = ((i + 1) / 5) * Math.PI * 2;
    triangle([
      [Math.cos(a) * 0.2, -0.6, Math.sin(a) * 0.2, BARK],
      [0, 5, 0, BARK],
      [Math.cos(b) * 0.2, -0.6, Math.sin(b) * 0.2, BARK],
    ]);
  }
  for (let layer = 0; layer < layers; layer++) {
    const t = layer / layers;
    const top = 2.9 + t * 6.3;
    const radius = 2 * (1 - t) ** 0.85 + 0.25;
    const drop = 2.4 - t * 1.1;
    const tip = NEEDLES_HIGH.clone().lerp(NEEDLES_LOW, 0.35 * (1 - t));
    const rim = Array.from({ length: sides }, (_, i) => {
      const angle = ((i + (layer % 2) * 0.5) / sides) * Math.PI * 2;
      // Alternate long and short branches for a ragged outline.
      const r = radius * (i % 2 ? 0.66 : 1) * (0.88 + random() * 0.24);
      return [Math.cos(angle) * r, top - drop * (i % 2 ? 0.72 : 1), Math.sin(angle) * r] as const;
    });
    rim.forEach((p, i) => {
      const q = rim[(i + 1) % sides];
      if (!q) return;
      const c = tint.copy(tip).multiplyScalar(0.85 + random() * 0.3).clone();
      triangle([
        [p[0], p[1], p[2], c],
        [0, top, 0, NEEDLES_LOW],
        [q[0], q[1], q[2], c],
      ]);
      triangle([
        [p[0], p[1], p[2], NEEDLES_LOW],
        [q[0], q[1], q[2], NEEDLES_LOW],
        [0, top - drop * 0.55, 0, NEEDLES_LOW],
      ]);
    });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  g.computeVertexNormals();
  return g;
}

/** Instanced trees, split into chunks so that those out of view are skipped. */
export function createForest(trees: readonly Tree[]): Group {
  const group = new Group();
  const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95 });
  const near = spruce(6, 10);
  const far = spruce(3, 6);
  const chunks = new Map<string, Tree[]>();
  for (const tree of trees) {
    const inside = Math.max(Math.abs(tree.x), Math.abs(tree.z)) < WORLD_HALF;
    const size = inside ? CHUNK / 2 : CHUNK * 2;
    const key = `${inside ? 'near' : 'far'}:${Math.floor(tree.x / size)}:${Math.floor(tree.z / size)}`;
    const chunk = chunks.get(key);
    if (chunk) chunk.push(tree);
    else chunks.set(key, [tree]);
  }
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const tint = new Color();
  for (const [key, chunk] of chunks) {
    const isNear = key.startsWith('near');
    const mesh = new InstancedMesh(isNear ? near : far, material, chunk.length);
    chunk.forEach((tree, i) => {
      rotation.setFromAxisAngle(up, tree.yaw);
      const width = tree.scale * (0.85 + tree.shade * 0.3);
      matrix.compose(new Vector3(tree.x, tree.y, tree.z), rotation, new Vector3(width, tree.scale, width));
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint.setRGB(0.8 + tree.shade * 0.6, 0.85 + tree.shade * 0.35, 0.8));
    });
    mesh.castShadow = isNear;
    mesh.receiveShadow = isNear;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
