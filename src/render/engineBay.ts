import { BoxGeometry, type BufferGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, Group, Mesh, MeshStandardNodeMaterial, PlaneGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3 } from 'three/webgpu';

type Point = readonly [number, number, number];

/** A turbocharged four-cylinder, for models that have nothing under the bonnet. In the vehicle frame. */
export function buildEngine(): Group {
  const root = new Group();
  root.name = 'engine';
  const metal = new MeshStandardNodeMaterial({ color: '#8d9296', roughness: 0.42, metalness: 0.75 });
  const dark = new MeshStandardNodeMaterial({ color: '#1b1e21', roughness: 0.6, metalness: 0.2 });
  const red = new MeshStandardNodeMaterial({ color: '#b3231c', roughness: 0.4, metalness: 0.15 });
  const hot = new MeshStandardNodeMaterial({ color: '#7a5a42', roughness: 0.55, metalness: 0.7 });
  const add = (geometry: BufferGeometry, material: MeshStandardNodeMaterial, x = 0, y = 0, z = 0): void => {
    const mesh = new Mesh(geometry.translate(x, y, z), material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  };
  const pipe = (points: readonly Point[], radius: number, material: MeshStandardNodeMaterial): void =>
    add(new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 24, radius, 10), material);

  add(new BoxGeometry(0.62, 0.34, 0.36), metal, 0.02, -0.03, 1.27);
  add(new BoxGeometry(0.58, 0.1, 0.3), dark, 0.02, 0.18, 1.27);
  add(new BoxGeometry(0.54, 0.055, 0.24, 1, 1, 1), red, 0.02, 0.255, 1.27);
  for (let i = 0; i < 4; i++) add(new CylinderGeometry(0.018, 0.018, 0.05, 10), dark, -0.19 + i * 0.14, 0.3, 1.27);
  const label = new MeshStandardNodeMaterial({ map: lettering(), roughness: 0.45, transparent: true });
  add(new PlaneGeometry(0.4, 0.08).rotateX(-Math.PI / 2).rotateY(Math.PI), label, 0.02, 0.2835, 1.34);
  // Intake side: plenum, runners, and throttle.
  add(new CylinderGeometry(0.055, 0.055, 0.52, 18).rotateZ(Math.PI / 2), metal, 0.02, 0.2, 1.02);
  for (let i = 0; i < 4; i++) pipe([[-0.19 + i * 0.14, 0.2, 1.05], [-0.19 + i * 0.14, 0.24, 1.1], [-0.19 + i * 0.14, 0.17, 1.15]], 0.026, metal);
  // Exhaust side: manifold and turbo.
  for (let i = 0; i < 4; i++) pipe([[-0.19 + i * 0.14, 0.1, 1.45], [-0.12 + i * 0.09, 0.1, 1.52], [0, 0.04, 1.55]], 0.022, hot);
  add(new TorusGeometry(0.07, 0.042, 12, 24), metal, 0.2, 0.1, 1.57);
  add(new CylinderGeometry(0.05, 0.06, 0.1, 18).rotateX(Math.PI / 2), hot, 0.2, 0.1, 1.53);
  pipe([[0.27, 0.13, 1.58], [0.42, 0.2, 1.5], [0.46, 0.22, 1.25], [0.32, 0.21, 1.03]], 0.034, dark);
  // Battery, tanks, radiator, and a brace between the towers.
  add(new BoxGeometry(0.2, 0.18, 0.16), dark, -0.5, 0.08, 1.05);
  for (const x of [-0.56, -0.44]) add(new CylinderGeometry(0.012, 0.012, 0.02, 10), x < -0.5 ? red : metal, x, 0.18, 1.05);
  add(new CylinderGeometry(0.06, 0.06, 0.15, 18), new MeshStandardNodeMaterial({ color: '#d9d6c4', roughness: 0.5 }), 0.54, 0.12, 1.05);
  add(new CylinderGeometry(0.035, 0.035, 0.03, 14), dark, 0.54, 0.21, 1.05);
  add(new BoxGeometry(0.86, 0.34, 0.04), dark, 0, 0, 1.68);
  pipe([[-0.62, 0.3, 1.14], [-0.3, 0.35, 1.14], [0.3, 0.35, 1.14], [0.62, 0.3, 1.14]], 0.016, red);
  pipe([[-0.4, 0.17, 1.05], [-0.35, 0.3, 1.18], [-0.22, 0.3, 1.27]], 0.009, red);
  return root;
}

function lettering(): CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 102];
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = '#f1eee6';
    c.font = 'italic 900 88px "Arial Black", Impact, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('RETRY 16V', 256, 54, 490);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}
