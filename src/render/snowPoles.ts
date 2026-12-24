import { BoxGeometry, InstancedMesh, Matrix4, MeshStandardNodeMaterial } from 'three/webgpu';
import { ROAD_HALF_WIDTH, type TestTrack } from '../world/track';

const SPACING = 14;
const OFFSET = ROAD_HALF_WIDTH + 1.2;
const HEIGHT = 1.7;

/** Marker poles beside the snow sector, where the road edge is hard to read. Visual only. */
export function createSnowPoles(track: TestTrack): InstancedMesh {
  const matrices: Matrix4[] = [];
  for (let i = 0; i < track.points.length; i += SPACING) {
    if (track.sectorAt(i) !== 'snow') continue;
    const p = track.point(i);
    for (const side of [OFFSET, -OFFSET]) {
      const x = p.x + p.tz * side;
      const z = p.z - p.tx * side;
      matrices.push(new Matrix4().makeTranslation(x, track.heightAt(x, z) + HEIGHT / 2, z));
    }
  }
  const material = new MeshStandardNodeMaterial({ color: '#e0500f', roughness: 0.6 });
  const mesh = new InstancedMesh(new BoxGeometry(0.09, HEIGHT, 0.09), material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
