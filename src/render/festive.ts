import { color, float, instanceIndex, select, sin, time } from 'three/tsl';
import { ConeGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial, SphereGeometry, TorusGeometry } from 'three/webgpu';

/** A Christmas hat that sits on a head bone, which points up. */
export function createHat(): Group {
  const hat = new Group();
  const red = new MeshStandardNodeMaterial({ color: '#b3121c', roughness: 0.9 });
  const fur = new MeshStandardNodeMaterial({ color: '#f2f0ea', roughness: 1 });
  const cone = new ConeGeometry(0.118, 0.3, 24, 6, true).translate(0, 0.15, 0);
  // The tip falls to one side.
  const p = cone.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const up = Math.max(0, p.getY(i) / 0.3);
    p.setXYZ(i, p.getX(i) - 0.15 * up * up, p.getY(i) - 0.09 * up ** 3, p.getZ(i) - 0.05 * up * up);
  }
  cone.computeVertexNormals();
  hat.add(new Mesh(cone, red));
  hat.add(new Mesh(new TorusGeometry(0.112, 0.03, 10, 28).rotateX(Math.PI / 2), fur));
  hat.add(new Mesh(new SphereGeometry(0.038, 14, 10).translate(-0.16, 0.2, -0.05), fur));
  hat.traverse((o) => (o.castShadow = true));
  return hat;
}

/** Coloured bulbs in arcs between two points `width` apart, at the origin's height. */
export function createLights(width: number): InstancedMesh {
  const arcs = 5;
  const each = 11;
  const bulb = new MeshStandardNodeMaterial({ roughness: 0.4 });
  const kind = instanceIndex.mod(4);
  const tint = select(kind.equal(0), color('#ff2a1a'), select(kind.equal(1), color('#23d04a'), select(kind.equal(2), color('#ffb020'), color('#2d7dff'))));
  bulb.colorNode = tint.mul(0.3);
  bulb.emissiveNode = tint.mul(sin(time.mul(2.4).add(float(kind).mul(1.57))).mul(0.5).add(0.9)).mul(1.5);
  const lights = new InstancedMesh(new SphereGeometry(0.055, 10, 8), bulb, arcs * each);
  const at = new Matrix4();
  for (let i = 0; i < arcs * each; i++) {
    const along = (Math.floor(i / each) + (i % each) / each) / arcs;
    const sag = Math.sin(((i % each) / each) * Math.PI) * 0.36;
    lights.setMatrixAt(i, at.makeTranslation((along - 0.5) * width, -sag, 0));
  }
  return lights;
}
