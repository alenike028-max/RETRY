import { float, normalGeometry, positionGeometry, select, step, texture, uniform, vec2, vec4 } from 'three/tsl';
import { CanvasTexture, type Node, SRGBColorSpace } from 'three/webgpu';
import type { CarSetup, Graphic } from '../game/cars';

/** Metres of car shown along the texture, and across each of its strips: left side, right side, and top. */
const LENGTH = 4.3;
const SIDE = { low: -0.55, high: 1 } as const;
const TOP = 2;
const PIXELS = 340;
const WIDTH = Math.round(LENGTH * PIXELS);
const SIDE_PIXELS = Math.round((SIDE.high - SIDE.low) * PIXELS);
const HEIGHT = SIDE_PIXELS * 2 + TOP * PIXELS;
const FONT = '"Arial Black", "Segoe UI Black", Impact, sans-serif';

type Context = CanvasRenderingContext2D;
type Point = readonly [along: number, up: number];

/** Number, name, and graphics on the bodywork, projected from the sides and from above. */
export class Livery {
  private readonly canvas = document.createElement('canvas');
  private readonly map: CanvasTexture;
  private readonly shown = uniform(0);
  private drawn = '';

  constructor() {
    this.canvas.width = this.canvas.height = 4;
    this.map = new CanvasTexture(this.canvas);
    this.map.colorSpace = SRGBColorSpace;
    this.map.anisotropy = 8;
  }

  /** Colour, and how much of it covers the paint. */
  node(): Node<'vec4'> {
    const { x, y, z } = positionGeometry;
    const n = normalGeometry;
    const left = step(0.5, n.x);
    const right = step(0.5, n.x.negate());
    const top = step(0.45, n.y).mul(left.oneMinus()).mul(right.oneMinus());
    const along = z.div(LENGTH);
    const u = select(right.greaterThan(0.5), along.add(0.5), along.negate().add(0.5));
    const side = y.negate().add(SIDE.high).mul(PIXELS);
    const row = select(top.greaterThan(0.5), x.negate().add(TOP / 2).mul(PIXELS).add(SIDE_PIXELS * 2), select(right.greaterThan(0.5), side.add(SIDE_PIXELS), side));
    const seen = texture(this.map, vec2(u, float(1).sub(row.div(HEIGHT))));
    return vec4(seen.rgb, seen.a.mul(this.shown).mul(left.add(right).add(top).min(1)));
  }

  apply({ number, name, graphic, accent }: CarSetup): void {
    const key = JSON.stringify([number, name, graphic, accent]);
    if (key === this.drawn) return;
    this.drawn = key;
    const any = number !== null || name !== '' || graphic !== 'none';
    this.shown.value = any ? 1 : 0;
    if (!any) return;
    const { canvas } = this;
    const c = canvas.getContext('2d');
    if (!c) return;
    // The graphics card keeps the old size unless the texture is made again.
    if (canvas.width !== WIDTH) this.map.dispose();
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    // Metres: along towards the nose, and up or to the left.
    const strip = (from: number, height: number, zero: number, mirrored: boolean, draw: (c: Context) => void): void => {
      c.save();
      c.beginPath();
      c.rect(0, from, WIDTH, height);
      c.clip();
      c.translate(WIDTH / 2, from + zero * PIXELS);
      c.scale(mirrored ? PIXELS : -PIXELS, -PIXELS);
      c.fillStyle = accent;
      draw(c);
      c.restore();
    };
    for (const mirrored of [false, true]) {
      const from = mirrored ? SIDE_PIXELS : 0;
      strip(from, SIDE_PIXELS, SIDE.high, mirrored, (g) => SIDES[graphic](g));
      if (number !== null || name) doorPlate(c, WIDTH / 2 + (mirrored ? 1 : -1) * 0.2 * PIXELS, from + (SIDE.high - 0.13) * PIXELS, number, name, accent);
    }
    strip(SIDE_PIXELS * 2, TOP * PIXELS, TOP / 2, false, (g) => TOPS[graphic](g));
    this.map.needsUpdate = true;
  }

  dispose(): void {
    this.map.dispose();
  }
}

function shape(c: Context, points: readonly Point[]): void {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.fill();
}

const slant = (c: Context, from: number, width: number, low: number, high: number, lean: number): void =>
  shape(c, [[from, low], [from - width, low], [from - width - lean, high], [from - lean, high]]);

/** Squares that thin out towards the nose. */
function squares(c: Context, low: number, high: number): void {
  const size = 0.13;
  for (let i = 0; i < 13; i++) {
    for (let j = 0; low + j * size < high; j++) {
      if ((i + j) % 2) continue;
      const s = size * Math.max(0, 1 - i / 13);
      c.fillRect(-2.1 + i * size + (size - s) / 2, low + j * size + (size - s) / 2, s, s);
    }
  }
}

const SIDES: Readonly<Record<Graphic, (c: Context) => void>> = {
  none: () => undefined,
  stripes: (c) => {
    c.fillRect(-LENGTH / 2, -0.24, LENGTH, 0.11);
    c.fillRect(-LENGTH / 2, -0.3, LENGTH, 0.035);
  },
  slash: (c) => {
    slant(c, -0.45, 0.42, -0.6, 1.1, 0.75);
    slant(c, -1, 0.17, -0.6, 1.1, 0.75);
    slant(c, -1.28, 0.08, -0.6, 1.1, 0.75);
  },
  check: (c) => squares(c, -0.55, 0.75),
  wave: (c) => {
    c.beginPath();
    c.moveTo(2.2, -0.12);
    c.bezierCurveTo(1, -0.3, 0.2, -0.28, -0.5, 0.05);
    c.bezierCurveTo(-1.1, 0.35, -1.6, 0.5, -2.2, 0.55);
    c.lineTo(-2.2, -0.6);
    c.lineTo(-0.9, -0.6);
    c.bezierCurveTo(-0.4, -0.45, 0.8, -0.42, 2.2, -0.24);
    c.fill();
  },
};

const TOPS: Readonly<Record<Graphic, (c: Context) => void>> = {
  none: () => undefined,
  stripes: (c) => [0.09, -0.35].forEach((y) => c.fillRect(-LENGTH / 2, y, LENGTH, 0.26)),
  slash: (c) => {
    slant(c, 0.1, 0.42, -1, 1, 0.75);
    slant(c, -0.45, 0.17, -1, 1, 0.75);
  },
  check: (c) => squares(c, -1, 1),
  wave: (c) => {
    for (const s of [1, -1]) {
      c.beginPath();
      c.moveTo(2.2, s * 0.35);
      c.quadraticCurveTo(0.5, s * 0.5, -2.2, s * 0.1);
      c.lineTo(-2.2, s * 0.45);
      c.quadraticCurveTo(0.3, s * 0.8, 2.2, s * 0.55);
      c.fill();
    }
  },
};

/** The plate that rally cars wear on their front doors. */
function doorPlate(c: Context, x: number, y: number, number: number | null, name: string, accent: string): void {
  const [w, h] = [0.74 * PIXELS, 0.21 * PIXELS];
  const box = number === null ? 0 : name ? w * 0.4 : w * 0.46;
  const wide = name ? w : box;
  c.save();
  c.translate(x - wide / 2, y - h / 2);
  c.beginPath();
  c.roundRect(0, 0, wide, h, 7);
  c.fillStyle = '#f4f2ec';
  c.fill();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const write = (text: string, middle: number, line: number, size: number, room: number): void => {
    c.font = `900 ${size}px ${FONT}`;
    c.fillText(text, middle, line, room);
  };
  if (number !== null) {
    c.fillStyle = '#14171a';
    write(String(number), box / 2, h * 0.54, h * 0.88, box * 0.9);
  }
  if (name) {
    c.fillStyle = accent;
    c.fillRect(box, h * 0.64, wide - box, h * 0.36);
    c.fillStyle = '#14171a';
    write(name.toUpperCase(), box + (wide - box) / 2, h * 0.35, h * 0.42, (wide - box) * 0.92);
    c.fillStyle = isLight(accent) ? '#14171a' : '#f4f2ec';
    write('RETRY RALLY', box + (wide - box) / 2, h * 0.83, h * 0.23, (wide - box) * 0.9);
  }
  c.restore();
}

function isLight(css: string): boolean {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.59 + b * 0.11 > 140;
}
