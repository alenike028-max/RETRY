import { attribute, max, min, mix, smoothstep, texture, uv, vec3 } from 'three/tsl';
import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshStandardNodeMaterial,
  type Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
  TorusGeometry,
} from 'three/webgpu';
import { BRANDS, type PropKind, STAND } from '../world/roadside';
import type { Model } from './assets';
import { ENV } from './environment';
import { merge, type PropPart } from './props';
import { snowCovered, whitened } from './snow';
import { villageParts } from './village';

/** Background and lettering of each invented sponsor. */
/** Main and second colour of each team in `BRANDS`. */
export const COLOURS = [['#1b4b86', '#f2f0ea'], ['#d99a08', '#16181a'], ['#a8231c', '#f2f0ea'], ['#0e6b62', '#f2f0ea'], ['#1a1e22', '#ff5a2b']] as const;

/** Gives a geometry one colour. Values above 1 glow. */
function tint(g: BufferGeometry, css: string, glow = 0): BufferGeometry {
  const c = new Color(css);
  const n = g.getAttribute('position').count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data.set([c.r + glow * c.r, c.g + glow * c.g, c.b + glow * c.b], i * 3);
  g.setAttribute('tint', new BufferAttribute(data, 3));
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry => new BoxGeometry(w, h, d).translate(x, y, z);

/** One material for everything that is a single colour, so each object is one draw call. */
function painted(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.75, side: DoubleSide });
  const own = attribute<'vec3'>('tint', 'vec3');
  m.colorNode = whitened(min(own, vec3(1)));
  m.emissiveNode = max(own.sub(1), vec3(0)).add(min(own, vec3(1)).mul(ENV.night).mul(vec3(0.3, 0.26, 0.2)));
  return m;
}

function lettering(text: string, background: string, ink: string): MeshStandardNodeMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = background;
    c.fillRect(0, 0, 1024, 192);
    c.fillStyle = ink;
    c.fillRect(0, 168, 1024, 8);
    c.font = 'italic bold 138px Bahnschrift, "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 512, 88, 960);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const m = new MeshStandardNodeMaterial({ map, roughness: 0.75, side: DoubleSide });
  m.emissiveNode = texture(map, uv()).rgb.mul(ENV.night).mul(0.55);
  return m;
}

const METAL = '#9aa1a6';
const RUBBER = '#161617';

/** Open team tent, 6 m wide and 5 m deep, facing +Z. */
function tent(brand: string): [BufferGeometry[], BufferGeometry[]] {
  const roof = new CylinderGeometry(0.1, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).scale(6.3, 1.15, 5.3).translate(0, 3.55, 0);
  const plain = [
    tint(roof, brand),
    tint(box(6, 0.6, 5, 0, -0.26, 0), '#4c5053'),
    tint(box(5.9, 2.7, 0.04, 0, 1.4, -2.48), brand),
    tint(box(0.9, 1.05, 0.5, -2.3, 0.56, -2.1), '#9d1f18'),
    tint(box(1.9, 0.06, 0.65, 1.7, 0.92, -2.05), '#c9ccce'),
    tint(box(1.8, 0.85, 0.05, 1.7, 0.47, -2.3), '#33383c'),
    tint(box(4.6, 0.05, 0.1, 0, 2.86, 0.8), '#fff4dc', 2.2),
    tint(box(4.6, 0.05, 0.1, 0, 2.86, -1), '#fff4dc', 2.2),
  ];
  for (const x of [2.95, -2.95]) {
    for (const z of [2.42, -2.42]) plain.push(tint(box(0.09, 3, 0.09, x, 1.5, z), METAL));
    plain.push(tint(box(0.03, 1.1, 4.9, x, 0.62, 0), brand), tint(box(0.03, 0.42, 4.9, x * 1.02, 2.83, 0), brand));
  }
  return [plain, [
    new PlaneGeometry(6.1, 0.62).translate(0, 2.8, 2.56),
    new PlaneGeometry(4.6, 0.86).translate(0, 2, -2.43),
  ]];
}

/** Team truck along Z, cab toward +Z. */
function truck(brand: string): [BufferGeometry[], BufferGeometry[]] {
  const plain = [
    tint(box(2.5, 2.9, 8.6, 0, 2.55, -1.2), brand),
    tint(box(2.2, 0.35, 11, 0, 0.92, 0), '#1c1f21'),
    tint(box(2.4, 1.5, 2, 0, 1.75, 4.5), '#e2e3e1'),
    tint(box(2.3, 1.05, 1.5, 0, 2.95, 4.25), '#e2e3e1'),
    tint(box(2.14, 0.8, 0.05, 0, 2.95, 5.02), '#0b0f12'),
    tint(box(2.32, 0.6, 0.8, 0, 2.95, 4.45), '#0b0f12'),
    tint(box(2.42, 0.3, 0.06, 0, 1.2, 5.52), '#2a2e31'),
  ];
  for (const z of [4.4, -2.4, -3.6, -4.8]) {
    for (const x of [1, -1]) plain.push(tint(new CylinderGeometry(0.5, 0.5, 0.34, 18).rotateZ(Math.PI / 2).translate(x, 0.5, z), RUBBER));
  }
  return [plain, [
    new PlaneGeometry(7.6, 1.43).rotateY(Math.PI / 2).translate(1.27, 2.7, -1.2),
    new PlaneGeometry(7.6, 1.43).rotateY(-Math.PI / 2).translate(-1.27, 2.7, -1.2),
  ]];
}

/** Tall feather flag with lettering that reads upward. */
function flag(): [BufferGeometry[], BufferGeometry[]] {
  return [
    [tint(new CylinderGeometry(0.02, 0.035, 4.6, 7).translate(0, 2.3, 0), METAL), tint(new CylinderGeometry(0.34, 0.38, 0.1, 14).translate(0, 0.05, 0), '#26292b')],
    [new PlaneGeometry(3.5, 0.72, 8, 1).rotateZ(Math.PI / 2).translate(0.38, 2.75, 0)],
  ];
}

function tape(): BufferGeometry[] {
  const parts = [tint(new CylinderGeometry(0.025, 0.03, 1.15, 6).translate(-1, 0.55, 0), '#d8d5cc')];
  for (let i = 0; i < 6; i++) parts.push(tint(box(1 / 3, 0.075, 0.008, -0.833 + i / 3, 1, 0), i % 2 ? '#e9e7e0' : '#c01f18'));
  return parts;
}

function tyres(): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  for (const [x, z, n] of [[0, 0, 4], [0.7, 0.1, 3], [0.2, 0.68, 2]] as const) {
    for (let i = 0; i < n; i++) parts.push(tint(new TorusGeometry(0.22, 0.105, 8, 18).rotateX(Math.PI / 2).translate(x, 0.11 + i * 0.215, z), RUBBER));
  }
  return parts;
}

function cone(): BufferGeometry[] {
  return [
    tint(new CylinderGeometry(0.03, 0.15, 0.62, 14).translate(0, 0.33, 0), '#e2521a'),
    tint(new CylinderGeometry(0.078, 0.105, 0.14, 14).translate(0, 0.36, 0), '#ecebe6'),
    tint(box(0.38, 0.04, 0.38, 0, 0.02, 0), '#e2521a'),
  ];
}

/** Reflective triangle, facing +Z. */
function triangle(): BufferGeometry[] {
  const ring = new TorusGeometry(0.4, 0.05, 4, 3).rotateZ(Math.PI / 2).translate(0, 0.42, 0);
  return [tint(ring, '#ff2a12', 0.9), tint(box(0.5, 0.03, 0.2, 0, 0.16, 0), '#26292b')];
}

/** Inflatable arch that marks a checkpoint. */
function gate(): [BufferGeometry[], BufferGeometry[]] {
  const yellow = '#e3a90c';
  const plain: BufferGeometry[] = [tint(new CylinderGeometry(0.48, 0.48, 12.9, 16).rotateZ(Math.PI / 2).translate(0, 5.2, 0), yellow)];
  for (const x of [6.2, -6.2]) {
    plain.push(tint(new CylinderGeometry(0.46, 0.56, 5.7, 16).translate(x, 2.45, 0), yellow));
    for (const y of [0.9, 2.2, 3.5]) plain.push(tint(new CylinderGeometry(0.535, 0.55, 0.3, 16).translate(x, y, 0), '#16191b'));
  }
  return [plain, [
    new PlaneGeometry(5.2, 0.94).translate(0, 5.2, 0.5),
    new PlaneGeometry(5.2, 0.94).rotateY(Math.PI).translate(0, 5.2, -0.5),
  ]];
}

/** Winners' podium in front of a sponsor wall, facing +Z. */
function podium(): [BufferGeometry[], BufferGeometry[]] {
  const plain = [
    tint(box(8.4, 1, 4, 0, -0.1, -0.6), '#2a2f33'),
    tint(box(8.4, 3.6, 0.12, 0, 2.1, -2.5), '#1a1e22'),
    tint(box(1.6, 0.75, 1.3, 0, 0.75, -1), '#d8a520'),
    tint(box(1.6, 0.5, 1.3, 1.65, 0.62, -1), '#b9bec2'),
    tint(box(1.6, 0.34, 1.3, -1.65, 0.55, -1), '#9a6336'),
    tint(box(7.6, 0.08, 0.14, 0, 3.98, -2.3), '#fff4dc', 2.2),
  ];
  return [plain, [new PlaneGeometry(6.6, 1.24).translate(0, 2.7, -2.42), new PlaneGeometry(8.4, 0.4).translate(0, 0.18, 1.41)]];
}

/** What to draw for one kind of object: a set of parts for each sponsor, and parts that all copies share. */
export interface KindParts {
  readonly variants: readonly PropPart[][];
  readonly shared: readonly PropPart[];
}

/** Paint or canvas in a team's colour. The canvas texture is blue where the colour goes. */
function branded(css: string, map: Texture | null): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: map ? 0.85 : 0.4, side: DoubleSide });
  const { r, g, b } = new Color(css);
  const team = vec3(r, g, b);
  if (!map) {
    m.colorNode = whitened(team);
    m.emissiveNode = team.mul(ENV.night).mul(0.12);
    return m;
  }
  const own = texture(map, uv()).rgb;
  const dyed = mix(own, team.mul(own.b.div(0.27)), smoothstep(0.25, 0.6, own.b.sub(own.r).div(own.b.max(0.02))));
  m.colorNode = whitened(dyed);
  // Lamps under the canvas shine through it.
  m.emissiveNode = dyed.mul(ENV.night).mul(0.3);
  return m;
}

function textured(source: MeshStandardNodeMaterial): MeshStandardNodeMaterial {
  const m = snowCovered(new MeshStandardNodeMaterial({ map: source.map, roughness: 0.75, metalness: 0.1, side: DoubleSide, alphaTest: source.alphaTest }));
  if (source.map) m.emissiveNode = texture(source.map, uv()).rgb.mul(ENV.night).mul(0.12);
  return m;
}

/** Splits a downloaded prop into its team-coloured part and the rest. */
function modelParts(root: Object3D, solid: MeshStandardNodeMaterial): KindParts {
  root.updateMatrixWorld(true);
  const plain: BufferGeometry[] = [];
  const shared: PropPart[] = [];
  const variants: PropPart[][] = BRANDS.map(() => []);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const source = o.material as MeshStandardNodeMaterial;
    const g = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (source.name.startsWith('brand')) {
      variants.forEach((parts, i) => parts.push({ geometry: g, material: branded(COLOURS[i]?.[0] ?? '#222222', source.map) }));
    } else if (source.map) {
      shared.push({ geometry: g, material: textured(source) });
    } else {
      if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
      plain.push(tint(g, `#${source.color.getHexString()}`));
    }
  });
  if (plain.length > 0) shared.push({ geometry: merge(plain), material: solid });
  return variants.some((v) => v.length > 0) ? { variants, shared } : { variants: [], shared };
}

/** Covered steps for the public of an arena. The road is towards +Z. */
function stand(brand: string): [BufferGeometry[], BufferGeometry[]] {
  const { width, rows, depth, rise } = STAND;
  const back = -rows * depth;
  const steps = Array.from({ length: rows }, (_, r) => tint(box(width, (r + 1) * rise, depth, 0, ((r + 1) * rise) / 2, -(r + 0.5) * depth), r % 2 === 0 ? '#6d7276' : '#7d8286'));
  const posts = [-1, 1].flatMap((side) => [0.1, back + 0.1].map((z) => tint(box(0.12, 5, 0.12, side * (width / 2 - 0.1), 2.5, z), '#2c3134')));
  return [
    [...steps, ...posts, tint(box(width, 3, 0.08, 0, 3.4, back), brand), tint(box(width + 0.5, 0.1, rows * depth + 0.9, 0, 5.05, back / 2 + 0.1), '#e8e6e0'), tint(box(width + 0.5, 0.85, 0.1, 0, 4.75, 0.5), brand)],
    [-1, 1].map((side) => new PlaneGeometry(4.2, 0.79).translate(side * 2.7, 4.75, 0.56)),
  ];
}

/** A tall pole with floodlights that look down on the road. */
const mast = (): BufferGeometry[] => [
  tint(new CylinderGeometry(0.1, 0.2, 11.5, 8).translate(0, 5.75, 0), '#8f9599'),
  tint(box(2.7, 1.1, 0.22, 0, 11.6, 0.1), '#24282b'),
  ...[-0.85, 0, 0.85].flatMap((x) => [11.35, 11.88].map((y) => tint(box(0.62, 0.36, 0.06, x, y, 0.24), '#fff6e0', 3.2))),
];

/** Lettering for the downloaded props. */
const FACES: Readonly<Partial<Record<PropKind, () => BufferGeometry[]>>> = {
  tent: () => [new PlaneGeometry(2.3, 0.36).translate(0, 2.1, 2.34), new PlaneGeometry(4.4, 0.825).translate(0, 1.5, -2.2)],
  truck: () => [1, -1].map((side) => new PlaneGeometry(3.4, 0.64).rotateY((Math.PI / 2) * side).translate(1.07 * side, 1.95, -0.95)),
  trailer: () => [1, -1].map((side) => new PlaneGeometry(9.6, 1.8).rotateY((Math.PI / 2) * side).translate(1.28 * side, 2.55, 0)),
};

/** Things in the tent that the downloaded one does not have. */
const furnishing = (): BufferGeometry[] => [
  tint(box(6, 0.6, 4.5, 0, -0.26, 0), '#4c5053'),
  tint(box(1.7, 0.05, 0.6, -1.6, 0.9, -1.75), '#c9ccce'),
  ...[-2.35, -0.85].map((x) => tint(box(0.05, 0.9, 0.5, x, 0.45, -1.75), '#33383c')),
  ...[0.9, -0.9].map((z) => tint(box(4.6, 0.05, 0.1, 0, 2.3, z), '#fff4dc', 2.2)),
];

/** Parts for each kind of object. Kinds from the downloaded pack have simple stand-ins, or nothing, when it is missing. */
export function campParts(pack: Model | null, scenery: Model | null = null): Record<Exclude<PropKind, 'post'>, KindParts> {
  const solid = painted();
  const labels = BRANDS.map((name, i) => lettering(name, COLOURS[i]?.[0] ?? '#222222', COLOURS[i]?.[1] ?? '#ffffff'));
  const checkpoint = lettering('CHECKPOINT', '#16191b', '#e3a90c');
  const nothing: KindParts = { variants: [], shared: [] };
  const plain = (list: BufferGeometry[]): KindParts => ({ variants: [], shared: [{ geometry: merge(list), material: solid }] });
  const lettered = ([list, faces]: [BufferGeometry[], BufferGeometry[]], label = labels[4]): KindParts => ({
    variants: [],
    shared: [...plain(list).shared, ...(label ? [{ geometry: merge(faces), material: label }] : [])],
  });
  const everyTeam = (make: (brand: string) => [BufferGeometry[], BufferGeometry[]]): KindParts => ({
    variants: BRANDS.map((_, i) => [...lettered(make(COLOURS[i]?.[0] ?? '#222222'), labels[i]).shared]),
    shared: [],
  });
  const fromPack = (kind: PropKind, standIn: () => KindParts): KindParts => {
    const root = pack?.scene.getObjectByName(kind);
    if (!root) return standIn();
    const { variants, shared } = modelParts(root, solid);
    const faces = FACES[kind]?.();
    return {
      variants: faces ? variants.map((parts, i) => [...parts, { geometry: merge(faces), material: labels[i] ?? solid }]) : variants,
      shared: kind === 'tent' ? [...shared, ...plain(furnishing()).shared] : shared,
    };
  };
  const straw = [tint(box(0.71, 1, 1.47, 0, 0.5, 0), '#b9974e')];
  const fromLand = (name: string, shape?: (g: BufferGeometry) => BufferGeometry): KindParts => {
    const root = scenery?.scene.getObjectByName(name);
    if (!root) return nothing;
    const { shared } = modelParts(root, solid);
    return { variants: [], shared: shape ? shared.map(({ geometry, material }) => ({ geometry: shape(geometry), material })) : shared };
  };
  /** The scanned straw is grey. This makes it golden. */
  const golden = (kind: KindParts): KindParts => {
    for (const { material } of kind.shared) if (material instanceof MeshStandardNodeMaterial) material.color.setRGB(1.75, 1.35, 0.72);
    return kind;
  };
  const bales = fromLand('hay_small', (g) => merge([g, g.clone().translate(0.03, 0.5, 0.04)]));
  return {
    house: { variants: villageParts(), shared: [] },
    stand: everyTeam(stand),
    mast: plain(mast()),
    cabin: fromLand('cabin'),
    izba: fromLand('izba'),
    barn: fromLand('barn'),
    hay: golden(fromLand('hay_round')),
    goat: fromLand('goat'),
    bighorn: fromLand('bighorn'),
    moose: fromLand('moose'),
    fox: fromLand('fox'),
    tent: fromPack('tent', () => everyTeam(tent)),
    truck: fromPack('truck', () => nothing),
    trailer: fromPack('trailer', () => everyTeam(truck)),
    flag: everyTeam(flag),
    chest: fromPack('chest', () => nothing),
    generator: fromPack('generator', () => nothing),
    crate: fromPack('crate', () => nothing),
    tyres: fromPack('tyres', () => plain(tyres())),
    bale: bales.shared.length > 0 ? golden(bales) : plain(straw),
    block: fromPack('block', () => plain([tint(box(1.24, 1, 0.5, 0, 0.5, 0), '#a8231c')])),
    barrel: fromPack('barrel', () => nothing),
    barrier: fromPack('barrier', () => plain(tape())),
    tape: plain(tape()),
    cone: fromPack('cone', () => plain(cone())),
    triangle: plain(triangle()),
    sign: fromPack('sign', () => nothing),
    gate: lettered(gate(), checkpoint),
    podium: lettered(podium()),
  };
}
