import type { SurfaceId } from '../physics/surfaces';
import { fbm, seededRandom } from './noise';
import type { FeatureKind, StageSpec } from './stages';

export type NoteKind = 'left' | 'right' | 'hairpin' | 'accident' | FeatureKind;

export interface PaceNote {
  /** Route point where it starts. Points are one metre apart. */
  readonly index: number;
  readonly kind: NoteKind;
  /** 1 (tight) to 6 (fast) for bends. Hairpins use the sign: 1 left, -1 right. */
  readonly grade: number;
  readonly long: boolean;
  readonly length: number;
}

/** Rivers run along the X axis, because every route advances along +Z. */
export interface River {
  readonly x: number;
  readonly z: number;
  readonly level: number;
  readonly halfWidth: number;
  /** Distance over which the banks rise to the surrounding land. */
  readonly bank: number;
}

export interface Feature {
  readonly kind: FeatureKind;
  readonly from: number;
  readonly to: number;
  readonly river?: River;
}

export type BarrierKind = 'rail' | 'concrete' | 'wood' | 'bridge' | 'tunnel';

export interface Barrier {
  readonly from: number;
  readonly to: number;
  /** 1 on the left of the road, -1 on the right. */
  readonly side: 1 | -1;
  /** Metres from the middle of the road, or from its edge when `follows` is set. */
  readonly offset: number;
  readonly kind: BarrierKind;
  /** Stays beside the road where it narrows. */
  readonly follows?: boolean;
}

export interface Nearest {
  index: number;
  distance: number;
  /** Signed distance to the left of the centre line. */
  across: number;
  height: number;
}

/** Radius of each bend grade, in metres. Index 0 is the hairpin. */
const RADII = [13, 20, 29, 43, 66, 105, 170] as const;
/** The road never turns back past this angle from +Z, so it cannot cross itself. */
const MAX_HEADING = 1.47;
const MAX_SLOPE = 0.11;
const RIVER_REACH = 45;
const SURFACE_CHOICES: readonly SurfaceId[] = ['asphalt', 'gravel', 'mud', 'snow', 'sand'];

export function riverCentre(river: River, x: number): number {
  const d = Math.abs(x - river.x);
  const free = Math.min(1, Math.max(0, (d - 25) / 60));
  return river.z + Math.sin((x - river.x) * 0.021) * 9 * free;
}

/** Metres from the road edge to a tunnel's walls, and the height of the hill over it. */
export const TUNNEL = { wall: 1, hill: 8.5 } as const;

/** Metres from the middle of an arena's road to the middle of each lane. */
export const LANE = 3.7;
/** Half the width of its narrow parts: two cars fit, with little to spare. */
const ARENA_PINCH = 3.1;
/** How much wider the gates of an arena are. */
export const ARENA_GATE = 1.3;

/** Low, broad landforms the road follows. */
export function landAt(x: number, z: number, hills: number): number {
  return hills * (60 * fbm(x * 0.0021 + 3.7, z * 0.0021 + 9.1, 3) + 9 * fbm(x * 0.009, z * 0.009 + 4.2, 2));
}

/** Seeded rally road, as points one metre apart. Endless routes grow through `extend`. */
export class Route {
  readonly notes: PaceNote[] = [];
  readonly features: Feature[] = [];
  readonly barriers: Barrier[] = [];
  readonly surfaces: SurfaceId[] = [];
  private readonly px: number[] = [];
  private readonly py: number[] = [];
  private readonly pz: number[] = [];
  private readonly headings: number[] = [];
  private readonly bends: number[] = [];
  private readonly halves: number[] = [];
  private readonly decks: boolean[] = [];
  private readonly random: () => number;
  private heading = 0;
  private slope = 0;
  /** Road height before crests, jumps, and dips are added. */
  private baseY: number;
  private nextFeature = 0;
  private featureAt: number;
  private surface: SurfaceId;
  private surfaceEnds: number;
  private readonly found: Nearest = { index: 0, distance: Infinity, across: 0, height: 0 };

  constructor(readonly spec: StageSpec) {
    this.random = seededRandom(spec.seed * 7919 + 13);
    this.baseY = landAt(0, 0, spec.hills);
    this.surface = spec.surfaces[0]?.[1] ?? this.pickSurface();
    this.surfaceEnds = spec.endless ? this.between(500, 1100) : Infinity;
    this.featureAt = spec.endless ? 320 : this.featureStart(0);
    this.straight(140);
    if (!spec.endless) {
      const finish = START_INDEX + spec.length;
      while (this.count < finish) this.addSection(this.count < finish - 70);
      // The service park past the line stands beside a straight.
      this.straight(RUN_OUT + 30);
      if (spec.arena) this.wallIn(finish);
    }
  }

  get count(): number {
    return this.px.length;
  }

  /** Grows an endless route to at least `wanted` points. */
  extend(wanted: number): void {
    while (this.count < wanted) this.addSection(true);
  }

  x(i: number): number {
    return this.px[this.clamp(i)] ?? 0;
  }
  y(i: number): number {
    return this.py[this.clamp(i)] ?? 0;
  }
  z(i: number): number {
    return this.pz[this.clamp(i)] ?? 0;
  }
  /** Yaw around +Y. */
  headingAt(i: number): number {
    return this.headings[this.clamp(i)] ?? 0;
  }
  /** Signed curvature in 1/m, positive to the left. */
  curvature(i: number): number {
    return this.bends[this.clamp(i)] ?? 0;
  }
  half(i: number): number {
    return this.halves[this.clamp(i)] ?? this.spec.halfWidth;
  }
  surfaceOf(i: number): SurfaceId {
    return this.surfaces[this.clamp(i)] ?? 'gravel';
  }
  /** True where the road is carried by a bridge deck. */
  deck(i: number): boolean {
    return this.decks[this.clamp(i)] ?? false;
  }

  /** First point whose Z is at least `z`. Works because Z never decreases along the route. */
  indexAtZ(z: number): number {
    let lo = 0;
    let hi = this.count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.pz[mid] ?? 0) < z) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Closest road position within `reach` metres; `distance` is Infinity when there is none.
   * The returned object is reused between calls.
   */
  nearest(x: number, z: number, reach = 45, skipDecks = false): Nearest {
    const out = this.found;
    const from = this.indexAtZ(z - reach);
    const to = Math.min(this.count - 1, this.indexAtZ(z + reach));
    let best = -1;
    let bestD = reach * reach;
    const visit = (i: number): void => {
      if (skipDecks && this.decks[i]) return;
      const d = ((this.px[i] ?? 0) - x) ** 2 + ((this.pz[i] ?? 0) - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    for (let i = from; i <= to; i += 4) visit(i);
    visit(to);
    if (best < 0) {
      out.distance = Infinity;
      out.index = Math.min(from, this.count - 1);
      out.height = this.y(out.index);
      out.across = Infinity;
      return out;
    }
    const middle = best;
    for (let i = Math.max(0, middle - 4); i <= Math.min(this.count - 1, middle + 4); i++) visit(i);
    const h = this.headings[best] ?? 0;
    const dx = x - (this.px[best] ?? 0);
    const dz = z - (this.pz[best] ?? 0);
    const along = Math.min(0.5, Math.max(-0.5, dx * Math.sin(h) + dz * Math.cos(h)));
    const across = dx * Math.cos(h) - dz * Math.sin(h);
    const other = this.clamp(best + (along < 0 ? -1 : 1));
    const y = this.py[best] ?? 0;
    out.index = best;
    out.across = across;
    out.distance = Math.sqrt(bestD) < 1 ? Math.abs(across) : Math.max(Math.abs(across), Math.sqrt(Math.max(0, bestD - along * along)));
    out.height = y + ((this.py[other] ?? y) - y) * Math.abs(along);
    return out;
  }

  /** Closest point however far away it is. Slower than `nearest`. */
  closestIndex(x: number, z: number): number {
    const near = this.nearest(x, z);
    if (near.distance < Infinity) return near.index;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.count; i += 5) {
      const d = (this.x(i) - x) ** 2 + (this.z(i) - z) ** 2;
      if (d < bestD) [best, bestD] = [i, d];
    }
    return best;
  }

  private clamp(i: number): number {
    return Math.min(this.count - 1, Math.max(0, Math.round(i)));
  }

  private between(a: number, b: number): number {
    return a + (b - a) * this.random();
  }

  private pickSurface(): SurfaceId {
    const options = SURFACE_CHOICES.filter((s) => s !== this.surface);
    return options[Math.floor(this.random() * options.length)] ?? 'gravel';
  }

  /** Route index where the n-th feature of a stage goes. */
  private featureStart(n: number): number {
    const { features, length } = this.spec;
    return n < features.length ? START_INDEX + 160 + ((length - 420) * (n + 0.35)) / features.length : Infinity;
  }

  private addSection(allowFeature: boolean): void {
    if (allowFeature && this.count >= this.featureAt) {
      const { features, endless } = this.spec;
      const kind = features[this.nextFeature % features.length];
      this.nextFeature++;
      this.featureAt = endless ? this.count + this.between(280, 480) : this.featureStart(this.nextFeature);
      if (kind) this.addFeature(kind);
      return;
    }
    const { twist } = this.spec;
    if (this.random() < 0.62 + twist * 0.3) this.addBend();
    else this.straight(this.between(35, 150 - 90 * twist));
  }

  private addBend(): void {
    const { twist } = this.spec;
    // Twisty stages draw tighter bends.
    const roll = this.random() ** (0.55 + twist * 0.9);
    let grade = Math.min(6, 1 + Math.floor(roll * 6));
    const away = Math.abs(this.heading) > 0.9;
    let side: 1 | -1 = this.random() < 0.5 ? 1 : -1;
    if (Math.abs(this.heading) > 0.45 && this.random() < 0.75) side = this.heading > 0 ? -1 : 1;
    if (away && !this.spec.arena && this.random() < 0.25 + twist * 0.45) {
      this.hairpin(this.heading > 0 ? -1 : 1);
      return;
    }
    const room = MAX_HEADING - side * this.heading;
    let angle = Math.min(room, this.between(0.3, grade <= 2 ? 1.5 : grade <= 4 ? 1.15 : 0.7));
    if (angle < 0.22) {
      side = side === 1 ? -1 : 1;
      angle = this.between(0.4, 1.2);
      grade = Math.max(grade, 2);
    }
    if (this.spec.arena) grade = Math.max(grade, 2);
    this.bend(side, grade, angle);
    if (this.random() < 0.6) this.straight(this.between(12, 60));
  }

  private hairpin(side: 1 | -1): void {
    const angle = MAX_HEADING - side * this.heading - 0.04;
    this.bend(side, 0, angle);
    this.straight(this.between(45, 95));
  }

  /** `grade` 0 is a hairpin. */
  private bend(side: 1 | -1, grade: number, angle: number): void {
    const radius = RADII[grade] ?? 66;
    const ease = Math.min(5 + radius * 0.12, angle * radius * 0.45);
    const length = Math.round(angle * radius + ease);
    const from = this.count;
    for (let s = 0; s < length; s++) {
      const ramp = Math.min(1, (s + 0.5) / ease, (length - s - 0.5) / ease);
      this.push((side * ramp) / radius);
    }
    this.notes.push(
      grade === 0
        ? { index: from, kind: 'hairpin', grade: side, long: false, length }
        : { index: from, kind: side > 0 ? 'left' : 'right', grade, long: length > 85, length },
    );
    const exposed = grade <= 2 || (grade <= 4 && this.random() < 0.55);
    if (exposed) this.barrier(from + 3, this.count + 8, side > 0 ? -1 : 1, this.barrierKind(grade));
  }

  private barrierKind(grade: number): BarrierKind {
    if (this.surface === 'asphalt') return grade <= 1 ? 'concrete' : 'rail';
    return this.random() < 0.5 ? 'wood' : 'rail';
  }

  /** A wall along each edge of an arena. */
  private wallIn(finish: number): void {
    for (const side of [1, -1] as const) this.barriers.push({ from: START_INDEX + 14, to: finish + 8, side, offset: 0.55, kind: 'concrete', follows: true });
  }

  private barrier(from: number, to: number, side: 1 | -1, kind: BarrierKind): void {
    if (this.spec.arena) return;
    let widest = this.spec.halfWidth;
    for (let i = from; i < Math.min(to, this.count); i++) widest = Math.max(widest, this.half(i));
    this.barriers.push({ from: Math.max(0, from), to, side, offset: widest + (kind === 'bridge' ? 0.55 : 1), kind });
  }

  private straight(length: number, height?: (s: number) => number, half?: (s: number) => number, level = false): void {
    const n = Math.round(length);
    for (let s = 0; s < n; s++) this.push(0, height?.(s) ?? 0, half?.(s), level);
  }

  /** Turns the road roughly along +Z, so it meets a river square on. */
  private straighten(): void {
    if (Math.abs(this.heading) < 0.12) return;
    const side = this.heading > 0 ? -1 : 1;
    this.bend(side, Math.abs(this.heading) > 0.8 ? 3 : 4, Math.abs(this.heading));
  }

  private addFeature(kind: FeatureKind): void {
    const note = (index: number, length: number): void => {
      this.notes.push({ index, kind, grade: 0, long: false, length });
    };
    switch (kind) {
      case 'bridge':
      case 'torrent':
      case 'ford': {
        this.straighten();
        this.straight(RIVER_REACH, undefined, undefined, true);
        const from = this.count;
        const size = kind === 'bridge' ? 52 : kind === 'ford' ? 56 : 72;
        const dip = (s: number): number => (kind === 'bridge' ? 0 : -(kind === 'ford' ? 0.8 : 1.05) * (1 - Math.cos((2 * Math.PI * s) / size)));
        this.straight(size, dip, undefined, true);
        const middle = from + size / 2;
        const y = this.y(middle);
        const river: River =
          kind === 'bridge'
            ? { x: this.x(middle), z: this.z(middle), level: y - 5, halfWidth: 9, bank: 20 }
            : { x: this.x(middle), z: this.z(middle), level: y + (kind === 'ford' ? 0.45 : 0.78), halfWidth: kind === 'ford' ? 6 : 9, bank: 20 };
        this.features.push({ kind, from, to: this.count, river });
        note(from, size);
        if (kind === 'bridge') {
          for (let i = from; i < this.count; i++) this.decks[i] = true;
          for (const side of [1, -1] as const) this.barrier(from - 6, this.count + 6, side, 'bridge');
        }
        this.straight(RIVER_REACH, undefined, undefined, true);
        return;
      }
      case 'leap':
      case 'jump':
      case 'crest': {
        this.straight(kind === 'leap' ? 55 : 30);
        const from = this.count;
        const [rise, up, down] = kind === 'jump' ? [1.5, 18, 26] : kind === 'leap' ? [2.3, 24, 38] : [1.3, 34, 34];
        const shape = (s: number): number => {
          const t = s < up ? s / up : 1 - (s - up) / down;
          // A jump keeps climbing to its lip; a crest rounds off.
          return rise * (kind !== 'crest' && s < up ? t ** 1.35 : t * t * (3 - 2 * t));
        };
        this.straight(up + down, shape);
        this.features.push({ kind, from, to: this.count });
        note(from, up + down);
        this.straight(kind === 'leap' ? 90 : kind === 'jump' ? 60 : 30);
        return;
      }
      case 'tunnel': {
        this.straight(24);
        const from = this.count;
        const size = 110 + Math.round(this.random() * 50);
        this.straight(size);
        this.features.push({ kind, from, to: this.count });
        note(from, size);
        this.straight(24);
        for (const side of [1, -1] as const) this.barriers.push({ from: from - 1, to: from + size + 1, side, offset: this.spec.halfWidth + TUNNEL.wall, kind: 'tunnel' });
        return;
      }
      case 'village': {
        const { halfWidth } = this.spec;
        this.straight(26, undefined, undefined, true);
        const from = this.count;
        // Straight, a gentle bend between the houses, and straight again.
        const side = this.heading > 0 ? -1 : 1;
        const [lead, turn] = [46, 38];
        const size = lead * 2 + turn;
        for (let s = 0; s < size; s++) {
          const t = Math.min(1, (s + 1) / 16, (size - s) / 16);
          const ramp = Math.max(0, Math.min(1, (s - lead) / 8, (lead + turn - s) / 8));
          this.push((side * ramp) / 125, 0, halfWidth - (halfWidth - 3.3) * t * t * (3 - 2 * t), true);
        }
        this.features.push({ kind, from, to: this.count });
        note(from, size);
        this.straight(20, undefined, undefined, true);
        return;
      }
      case 'narrow': {
        const from = this.count;
        const { halfWidth, arena } = this.spec;
        const size = arena ? 104 : 80;
        const [least, ease] = arena ? [ARENA_PINCH, 30] : [2.7, 18];
        const pinch = (s: number): number => {
          const t = Math.min(1, s / ease, (size - s) / ease);
          return halfWidth - (halfWidth - least) * t * t * (3 - 2 * t);
        };
        this.straight(size, undefined, pinch);
        this.features.push({ kind, from, to: this.count });
        note(from, size);
        if (arena) return;
        for (const side of [1, -1] as const) {
          this.barriers.push({ from: from + 20, to: this.count - 20, side, offset: 3.5, kind: 'concrete' });
        }
        return;
      }
      case 'animals': {
        const from = this.count;
        this.straight(90);
        this.features.push({ kind, from, to: this.count });
        note(from, 90);
      }
    }
  }

  /** Adds one metre of road. */
  private push(bend: number, lift = 0, half = this.spec.halfWidth, level = false): void {
    const i = this.count;
    const x = i === 0 ? 0 : this.x(i - 1) + Math.sin(this.heading);
    const z = i === 0 ? 0 : this.z(i - 1) + Math.cos(this.heading);
    const { hills, surfaces, length, endless } = this.spec;
    const limit = MAX_SLOPE * Math.min(1, hills);
    const climb = level ? 0 : (landAt(x, z, hills) - this.baseY) / 55;
    const wanted = Math.min(limit, Math.max(-limit, climb));
    const change = level ? 0.004 : 0.0028;
    this.slope += Math.min(change, Math.max(-change, wanted - this.slope));
    this.baseY += this.slope;
    if (endless) {
      if (i >= this.surfaceEnds) {
        this.surface = this.pickSurface();
        this.surfaceEnds = i + this.between(500, 1100);
      }
    } else {
      const done = (i - START_INDEX) / length;
      for (const [from, surface] of surfaces) if (done >= from) this.surface = surface;
    }
    this.px.push(x);
    this.py.push(this.baseY + lift);
    this.pz.push(z);
    this.headings.push(this.heading);
    this.bends.push(bend);
    this.halves.push(half);
    this.decks.push(false);
    this.surfaces.push(this.surface);
    this.heading = Math.min(MAX_HEADING, Math.max(-MAX_HEADING, this.heading + bend));
  }
}

/** The start line. Road behind it gives the camera something to look at. */
export const START_INDEX = 45;
const RUN_OUT = 150;
