import { texture, uv, vec3 } from 'three/tsl';
import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, MeshStandardNodeMaterial, PlaneGeometry, SRGBColorSpace } from 'three/webgpu';
import { HOUSES } from '../world/roadside';
import { ENV } from './environment';
import { merge, type PropPart } from './props';
import { snowCovered } from './snow';

/** Plaster, shutters, and how many storeys each house has. The last one is the church. */
const LOOKS = [
  { plaster: '#b07f49', shutter: '#2f5a45', floors: 2 },
  { plaster: '#a9674f', shutter: '#38604c', floors: 3 },
  { plaster: '#bba983', shutter: '#5d4632', floors: 2 },
  { plaster: '#b59156', shutter: '#2d4f63', floors: 3 },
  { plaster: '#a05843', shutter: '#e0d8c5', floors: 2 },
  { plaster: '#bfb298', shutter: '#4a3526', floors: 1 },
] as const;
const CHURCH = LOOKS.length - 1;
const PIXELS = 64;
/** The base of the walls goes this far into the ground. */
const FOOT = 0.8;
const ROOF = { rise: 0.32, eaves: 0.45 } as const;

type Context = CanvasRenderingContext2D;

/** The front in the left half of the picture, and a side wall in the right half. Windows also go on `glow`. */
function facade(number: number): MeshStandardNodeMaterial {
  const look = LOOKS[number] ?? LOOKS[0];
  const size = HOUSES[number] ?? HOUSES[0];
  const [w, d, h] = [size.width * PIXELS, size.depth * PIXELS, (size.height + FOOT) * PIXELS];
  const sheet = (): [HTMLCanvasElement, Context | null] => {
    const canvas = document.createElement('canvas');
    canvas.width = w + d;
    canvas.height = h;
    return [canvas, canvas.getContext('2d')];
  };
  const [walls, c] = sheet();
  const [lamps, g] = sheet();
  if (c && g) {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w + d, h);
    plaster(c, look.plaster, w + d, h, number);
    // Bare stone along the bottom.
    c.fillStyle = 'rgb(82 74 64 / 55%)';
    c.fillRect(0, h - (FOOT + 0.7) * PIXELS, w + d, (FOOT + 0.7) * PIXELS);
    if (number === CHURCH) churchFront(c, g, w, h);
    else {
      const storey = (size.height * PIXELS) / look.floors;
      for (const [from, width, front] of [[0, w, true], [w, d, false]] as const) {
        const columns = Math.max(2, Math.round(width / PIXELS / 2.5));
        for (let f = 0; f < look.floors; f++) {
          for (let n = 0; n < columns; n++) {
            const x = from + ((n + 0.5) * width) / columns;
            const top = f * storey + storey * 0.24;
            const ground = f === look.floors - 1;
            if (ground && front && n === (number % columns)) door(c, x, h - FOOT * PIXELS, look.shutter);
            else if (front || (n + f + number) % 3 !== 0) windowAt(c, g, x, top, look.shutter, (n * 7 + f * 5 + number * 3) % 5 < 3);
          }
        }
      }
    }
  }
  const [map, glow] = [walls, lamps].map((canvas) => {
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  });
  const m = snowCovered(new MeshStandardNodeMaterial({ ...(map && { map }), roughness: 0.92 }));
  if (glow) m.emissiveNode = texture(glow, uv()).rgb.mul(ENV.night).mul(vec3(1.5, 1.15, 0.7));
  return m;
}

/** Old plaster: stains and paler patches. */
function plaster(c: Context, colour: string, w: number, h: number, seed: number): void {
  c.fillStyle = colour;
  c.fillRect(0, 0, w, h);
  let n = seed * 97 + 13;
  const random = (): number => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const r = 12 + random() * 70;
    const [x, y] = [random() * w, random() * h];
    const spot = c.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, random() < 0.5 ? 'rgb(60 44 30 / 10%)' : 'rgb(255 244 220 / 12%)');
    spot.addColorStop(1, 'rgb(0 0 0 / 0%)');
    c.fillStyle = spot;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Rain has run down from the eaves.
  for (let i = 0; i < 34; i++) {
    const x = random() * w;
    const streak = c.createLinearGradient(0, 0, 0, h * (0.2 + random() * 0.4));
    streak.addColorStop(0, 'rgb(48 40 32 / 22%)');
    streak.addColorStop(1, 'rgb(48 40 32 / 0%)');
    c.fillStyle = streak;
    c.fillRect(x, 0, 2 + random() * 5, h);
  }
}

function windowAt(c: Context, g: Context, x: number, top: number, shutter: string, lit: boolean): void {
  const [w, h] = [0.95 * PIXELS, 1.35 * PIXELS];
  c.fillStyle = '#ddd3bf';
  c.fillRect(x - w / 2 - 5, top - 5, w + 10, h + 12);
  c.fillStyle = '#1c2429';
  c.fillRect(x - w / 2, top, w, h);
  c.fillStyle = 'rgb(150 175 190 / 30%)';
  c.fillRect(x - w / 2, top, w, h * 0.4);
  c.fillStyle = '#e6decd';
  c.fillRect(x - 2, top, 4, h);
  c.fillRect(x - w / 2, top + h * 0.38, w, 4);
  for (const side of [-1, 1]) {
    const left = side < 0 ? x - w / 2 - 5 - w * 0.52 : x + w / 2 + 5;
    c.fillStyle = shutter;
    c.fillRect(left, top - 3, w * 0.52, h + 6);
    c.fillStyle = 'rgb(0 0 0 / 22%)';
    for (let y = top + 3; y < top + h; y += 7) c.fillRect(left + 4, y, w * 0.52 - 8, 3);
  }
  if (!lit) return;
  g.fillStyle = '#ffd89a';
  g.fillRect(x - w / 2, top, w, h);
  g.fillStyle = '#000';
  g.fillRect(x - 2, top, 4, h);
}

function door(c: Context, x: number, bottom: number, colour: string): void {
  const [w, h] = [1.2 * PIXELS, 2.25 * PIXELS];
  c.fillStyle = '#b9ae99';
  c.fillRect(x - w / 2 - 9, bottom - h - 9, w + 18, h + 9);
  c.fillStyle = colour;
  c.fillRect(x - w / 2, bottom - h, w, h);
  c.fillStyle = 'rgb(0 0 0 / 28%)';
  c.fillRect(x - 1, bottom - h, 3, h);
  for (const side of [-1, 1]) for (const y of [0.12, 0.55]) c.strokeRect(x + side * w * 0.25 - w * 0.17, bottom - h + h * y, w * 0.34, h * 0.32);
}

function churchFront(c: Context, g: Context, w: number, h: number): void {
  const bottom = h - FOOT * PIXELS;
  c.fillStyle = '#e4dbc6';
  for (const x of [0.03, 0.22, 0.74, 0.93]) c.fillRect(w * x, 0, w * 0.045, bottom);
  c.fillRect(0, h * 0.42, w, 12);
  c.fillStyle = '#4a3526';
  const r = 0.95 * PIXELS;
  c.beginPath();
  c.arc(w / 2, bottom - 2.1 * PIXELS, r, Math.PI, 0);
  c.lineTo(w / 2 + r, bottom);
  c.lineTo(w / 2 - r, bottom);
  c.fill();
  c.lineWidth = 9;
  c.strokeStyle = '#e4dbc6';
  c.stroke();
  for (const [context, colour] of [[c, '#27343b'], [g, '#ffd08a']] as const) {
    context.fillStyle = colour;
    context.beginPath();
    context.arc(w / 2, h * 0.24, 0.72 * PIXELS, 0, Math.PI * 2);
    context.fill();
  }
  c.beginPath();
  c.arc(w / 2, h * 0.24, 0.72 * PIXELS, 0, Math.PI * 2);
  c.stroke();
}

/** Moves a wall's picture to its half of the sheet. */
function cut(g: BufferGeometry, from: number, to: number): BufferGeometry {
  const at = g.getAttribute('uv');
  for (let i = 0; i < at.count; i++) at.setX(i, from + at.getX(i) * (to - from));
  return g.toNonIndexed();
}

/** Triangles from corner lists. Pictures use the corner of the sheet, which is plain plaster. */
function faces(corners: readonly (readonly [number, number, number])[], shade = 0.01): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(corners.flat()), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(corners.length * 2).fill(shade), 2));
  g.computeVertexNormals();
  return g;
}

/** A house whose front stands at Z = 0 and faces +Z. */
function house(number: number, tiles: MeshStandardNodeMaterial): PropPart[] {
  const { width: w, height: h, depth: d } = HOUSES[number] ?? HOUSES[0];
  const tall = h + FOOT;
  const y = tall / 2 - FOOT;
  const split = w / (w + d);
  const wall = (length: number): BufferGeometry => new PlaneGeometry(length, tall);
  const top = h + (d / 2) * ROOF.rise * 1.6;
  const walls = [
    cut(wall(w), 0, split).translate(0, y, 0),
    cut(wall(w), 0, split).rotateY(Math.PI).translate(0, y, -d),
    cut(wall(d), split, 1).rotateY(Math.PI / 2).translate(w / 2, y, -d / 2),
    cut(wall(d), split, 1).rotateY(-Math.PI / 2).translate(-w / 2, y, -d / 2),
    faces([[w / 2, h, 0], [w / 2, h, -d], [w / 2, top, -d / 2], [-w / 2, h, -d], [-w / 2, h, 0], [-w / 2, top, -d / 2]], 0.995),
  ];
  const slope = Math.atan2(top - h, d / 2);
  const long = Math.hypot(top - h, d / 2) + ROOF.eaves;
  const roof = [1, -1].map((s) =>
    new BoxGeometry(w + 0.5, 0.16, long).translate(0, 0.1, long / 2).rotateX(slope).translate(0, top, 0).rotateY(s > 0 ? 0 : Math.PI).translate(0, 0, -d / 2).toNonIndexed(),
  );
  if (number !== CHURCH) {
    roof.push(new BoxGeometry(0.6, 1.3, 0.6).translate(w * 0.27, top - 0.2, -d * 0.62).toNonIndexed());
    return [{ geometry: merge(walls), material: facade(number) }, { geometry: merge(roof), material: tiles }];
  }
  // The bell tower stands at the back corner.
  const [tx, tz] = [w / 2 - 1.6, -d + 1.4];
  const bare = (g: BufferGeometry): BufferGeometry => cut(g, 0.002, 0.006);
  walls.push(bare(new BoxGeometry(3, 13, 3)).translate(tx, 6.5, tz));
  for (const x of [1, -1]) for (const z of [1, -1]) walls.push(bare(new BoxGeometry(0.6, 2.4, 0.6)).translate(tx + x * 1.2, 14.2, tz + z * 1.2));
  walls.push(bare(new BoxGeometry(3.3, 0.3, 3.3)).translate(tx, 15.5, tz));
  roof.push(new ConeGeometry(2.4, 2.8, 4, 1).rotateY(Math.PI / 4).translate(tx, 17, tz).toNonIndexed());
  roof.push(new CylinderGeometry(0.25, 0.62, 0.95, 14).translate(tx, 14.4, tz).toNonIndexed());
  return [{ geometry: merge(walls), material: facade(number) }, { geometry: merge(roof), material: tiles }];
}

/** Rows of rounded clay tiles. */
function clay(): MeshStandardNodeMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d');
  if (c) {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 16; x++) {
        const shade = ((x * 37 + y * 91) % 23) / 23;
        const left = x * 16;
        const tile = c.createLinearGradient(left, 0, left + 16, 0);
        const tone = (k: number): string => `rgb(${Math.round((138 + shade * 48) * k)} ${Math.round((72 + shade * 26) * k)} ${Math.round((48 + shade * 16) * k)})`;
        tile.addColorStop(0, tone(0.55));
        tile.addColorStop(0.5, tone(1));
        tile.addColorStop(1, tone(0.55));
        c.fillStyle = tile;
        c.fillRect(left, y * 32, 16, 32);
        c.fillStyle = 'rgb(30 16 10 / 45%)';
        c.fillRect(left, y * 32 + 28, 16, 4);
      }
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return snowCovered(new MeshStandardNodeMaterial({ map, roughness: 0.9 }));
}

/** One list of parts for each kind of house. */
export function villageParts(): PropPart[][] {
  const tiles = clay();
  return HOUSES.map((_, i) => house(i, tiles));
}
