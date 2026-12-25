import { COUNTRYSIDE, STILL } from './fauna';
import { seededRandom } from './noise';
import { ARENA_GATE } from './route';
import type { Stage } from './stage';

/** Invented sponsors. Never put real brands here. */
export const BRANDS = ['NORVEK', 'KALMO', 'FRENARO', 'DUNAVO', 'RETRY'] as const;

interface Item {
  /** Route point it belongs to. Decides which road section carries it. */
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/** What a spectator does. */
export type Mood = 'watch' | 'cheer' | 'wave' | 'warn' | 'work' | 'mend' | 'carry';

export interface Spectator extends Item {
  readonly mood: Mood;
  /** 0..1, decides clothes and timing. */
  readonly look: number;
  /** Team of a mechanic, as an index into `BRANDS`. */
  readonly team?: number;
}

/** Which car it is. Rally cars come first, then the ordinary cars of the public. */
export type CarLook = number;
export const RALLY_LOOKS = 5;
const VISITOR_LOOKS = 4;

export interface StandingCar extends Item {
  readonly pitch: number;
  readonly roll: number;
  readonly model: CarLook;
  readonly wreck: boolean;
}

export type PropKind =
  | 'tent' | 'truck' | 'trailer' | 'flag' | 'chest' | 'generator' | 'crate' | 'tyres' | 'bale' | 'block' | 'barrel'
  | 'cabin' | 'izba' | 'barn' | 'hay' | 'goat' | 'bighorn' | 'moose' | 'fox'
  | 'house' | 'stand' | 'mast' | 'barrier' | 'tape' | 'cone' | 'triangle' | 'sign' | 'gate' | 'podium' | 'post';

export interface Prop extends Item {
  readonly kind: PropKind;
  /** Index into `BRANDS`. */
  readonly brand: number;
}

export interface RoadsideItems {
  readonly people: Spectator[];
  readonly cars: StandingCar[];
  readonly props: Prop[];
}

interface Zone {
  readonly from: number;
  readonly to: number;
  readonly side: 1 | -1;
  readonly depth: number;
}

interface Block {
  readonly zones: readonly Zone[];
  readonly items: RoadsideItems;
}

/** Spectator spots are planned per block of route, so endless stages can grow. */
const BLOCK = 240;
const ACCIDENT_BLOCK = 900;
const rallyCar = (random: () => number): CarLook => Math.floor(random() * RALLY_LOOKS);
const visitorCar = (random: () => number): CarLook => RALLY_LOOKS + Math.floor(random() * VISITOR_LOOKS);
const empty = (): RoadsideItems => ({ people: [], cars: [], props: [] });

/** Everything that people brought to the stage: crowds, parked cars, accidents, and service parks. */
/** Each kind of house: metres along the road, up to the eaves, and away from the road. A `Prop` names one by its brand. */
export const HOUSES = [
  { width: 8, height: 6.2, depth: 7.5 },
  { width: 6.4, height: 8.6, depth: 7 },
  { width: 9.6, height: 5.8, depth: 8 },
  { width: 7.2, height: 7.4, depth: 7.5 },
  { width: 5.6, height: 6.8, depth: 6.5 },
  // The church, with its bell tower.
  { width: 9, height: 7.5, depth: 9 },
] as const;
const CHURCH = 5;

/** A stand: metres along the road, rows, and the depth and rise of each row. */
export const STAND = { width: 11, rows: 4, depth: 0.95, rise: 0.5 } as const;

/** Metres from the finish line to the podium. */
const PODIUM = 46;

export class Roadside {
  private readonly blocks = new Map<number, Block>();
  private readonly accidents: { at: number; side: 1 | -1; block: number }[] = [];
  private accidentBlocks = 0;
  private camps: RoadsideItems | null = null;
  private stands: RoadsideItems | null = null;

  constructor(
    private readonly stage: Stage,
    /** Changes where accidents happen from one run to the next. */
    private readonly luck: number,
  ) {}

  /** Adds accidents, with their pace notes, on route that has been generated since the last call. */
  plan(): void {
    const { route, finish } = this.stage;
    if (this.stage.spec.calm) return;
    const { notes } = route;
    const end = Math.min(route.count, finish);
    while ((this.accidentBlocks + 1) * ACCIDENT_BLOCK + 100 < end) {
      const block = this.accidentBlocks++;
      const random = seededRandom(this.stage.spec.seed * 31 + block * 1777 + this.luck * 104729);
      const from = block * ACCIDENT_BLOCK + (block === 0 ? 260 : 60);
      const spots: number[] = [];
      for (let i = from; i < (block + 1) * ACCIDENT_BLOCK - 60; i += 10) if (this.isCalm(i, 45, 0.016)) spots.push(i);
      const at = spots[Math.floor(random() * spots.length)];
      if (at === undefined) continue;
      this.accidents.push({ at, side: random() < 0.5 ? 1 : -1, block });
      const index = at - 12;
      let place = notes.length;
      while (place > 0 && (notes[place - 1]?.index ?? 0) > index) place--;
      notes.splice(place, 0, { index, kind: 'accident', grade: 0, long: false, length: 24 });
    }
  }

  /** Items on route points `from` (included) to `to` (excluded). */
  between(from: number, to: number): RoadsideItems {
    const out = empty();
    const add = (items: RoadsideItems): void => {
      const here = (i: Item): boolean => i.at >= from && i.at < to;
      out.people.push(...items.people.filter(here));
      out.cars.push(...items.cars.filter(here));
      out.props.push(...items.props.filter(here));
    };
    for (let b = Math.floor(from / BLOCK); b * BLOCK < to; b++) add(this.block(b).items);
    add((this.camps ??= this.pitchCamps()));
    if (this.stage.spec.arena) add((this.stands ??= this.buildStands()));
    for (const f of this.stage.route.features) {
      if (f.to < from - 20 || f.from > to + 20) continue;
      if (f.kind === 'village') add(this.village(f.from, f.to));
      if (f.kind === 'leap') add(this.fans(f.from, f.to));
    }
    for (const a of this.accidents) if (a.at > from - 80 && a.at < to + 80) add(this.accident(a.at, a.side, a.block));
    for (let n = 0, at = this.stage.checkpoint(0); at < Math.min(to, this.stage.finish); at = this.stage.checkpoint(++n)) {
      if (at >= from) add(this.gate(at, n));
    }
    return out;
  }

  /** True where a plant would stand among the people. */
  occupied(index: number, across: number, gap: number): boolean {
    const flat = this.stage.flatAt(index);
    if (flat > 0 && gap < flat + 2) return true;
    if (this.stage.tunnelNear(index, 3) && gap < 9) return true;
    if (gap < 9 && this.stage.route.features.some((f) => f.kind === 'leap' && index > f.from - 12 && index < f.to + 22)) return true;
    const side = across > 0 ? 1 : -1;
    return this.block(Math.floor(index / BLOCK)).zones.some((z) => z.side === side && index >= z.from - 2 && index <= z.to + 2 && gap < z.depth);
  }

  /** The accident closest to a route point, if it is within `reach` metres. */
  accidentNear(index: number, reach: number): number | undefined {
    return this.accidents.find((a) => Math.abs(a.at - index) < reach)?.at;
  }

  /** No feature, sharp bend, or checkpoint around this point. */
  private isCalm(i: number, room: number, bend: number): boolean {
    const { stage } = this;
    const { route } = stage;
    if (route.features.some((f) => i > f.from - room && i < f.to + room)) return false;
    for (let k = i - room; k <= i + 20; k += 5) if (Math.abs(route.curvature(k)) > bend) return false;
    for (let n = 0, at = stage.checkpoint(0); at < i + room; at = stage.checkpoint(++n)) if (at > i - room) return false;
    return stage.flatAt(i) === 0;
  }

  /** Position `gap` metres outside the road edge, facing the road unless turned. */
  /** The podium in the finish camp, facing the road. Null in the open world. */
  podium(): Prop | null {
    const { finish } = this.stage;
    return Number.isFinite(finish) ? { ...this.spot(finish + PODIUM, 1, 6), kind: 'podium', brand: 4 } : null;
  }

  private spot(at: number, side: 1 | -1, gap: number, turn = 0): Item {
    const { route } = this.stage;
    const h = route.headingAt(at);
    const out = side * (route.half(at) + gap);
    const x = route.x(at) + Math.cos(h) * out;
    const z = route.z(at) - Math.sin(h) * out;
    return { at: Math.round(at), x, y: this.stage.terrainAt(x, z), z, yaw: Math.atan2(-side * Math.cos(h), side * Math.sin(h)) + turn };
  }

  /** Dry, not too steep, and clear of the other leg of a hairpin. */
  private usable({ x, y, z }: Item, room: number, steep = 0.5): boolean {
    const { stage } = this;
    const near = stage.route.nearest(x, z);
    if (near.distance - stage.route.half(near.index) < room) return false;
    const river = stage.riverAt(x, z);
    if (river && y < river.level + 0.5) return false;
    return Math.hypot(stage.terrainAt(x + 1, z) - y, stage.terrainAt(x, z + 1) - y) < steep;
  }

  private person(spot: Item, mood: Mood, look: number, team?: number): Spectator {
    return { ...spot, mood, look, ...(team !== undefined && { team }) };
  }

  /** A car resting on the ground, tilted with it. */
  private car(spot: Item, model: CarLook, wreck = false, roll = 0, lift = 0): StandingCar {
    const { stage } = this;
    const [s, c] = [Math.sin(spot.yaw), Math.cos(spot.yaw)];
    const h = (along: number, across: number): number => stage.terrainAt(spot.x + s * along + c * across, spot.z + c * along - s * across);
    const [front, rear, left, right] = [h(1.27, 0), h(-1.27, 0), h(0, 0.78), h(0, -0.78)];
    return {
      ...spot,
      y: (front + rear) / 2 + 0.46 + lift,
      pitch: -Math.atan2(front - rear, 2.54),
      roll: Math.atan2(left - right, 1.56) + roll,
      model,
      wreck,
    };
  }

  private block(number: number): Block {
    let block = this.blocks.get(number);
    if (!block) this.blocks.set(number, (block = this.gather(number)));
    return block;
  }

  /** One or two groups of spectators. */
  private gather(number: number): Block {
    const { stage } = this;
    const { route, spec } = stage;
    const items = empty();
    const zones: Zone[] = [];
    const random = seededRandom(spec.seed * 613 + number * 9973 + 5);
    const start = number * BLOCK;
    const last = Math.min(route.count - 1, stage.finish - 40);
    for (let tries = 0; tries < 14 && zones.length < 2; tries++) {
      const length = 9 + Math.floor(random() * 14);
      const from = start + 4 + Math.floor(random() * (BLOCK - length - 8));
      let side: 1 | -1 = random() < 0.5 ? 1 : -1;
      const middle = from + length / 2;
      // The inside of a bend is where nobody lands.
      const bend = route.curvature(middle);
      if (Math.abs(bend) > 0.008) side = bend > 0 ? 1 : -1;
      if (middle > last || stage.flatAt(from) > 0 || stage.flatAt(from + length) > 0) continue;
      if (route.features.some((f) => (f.river ?? ['tunnel', 'leap'].includes(f.kind)) && middle > f.from - 25 && middle < f.to + 25)) continue;
      if (zones.some((z) => Math.abs((z.from + z.to) / 2 - middle) < 60)) continue;
      if (!this.usable(this.spot(middle, side, 4.5), 3)) continue;
      const people: Spectator[] = [];
      const wanted = Math.round(length * (0.6 + random() * 0.5));
      for (let p = 0; p < wanted; p++) {
        const spot = this.spot(from + random() * length, side, 3 + random() * random() * 4.5, (random() - 0.5) * 0.7);
        const pick = random();
        const look = random();
        if (people.some((o) => Math.hypot(o.x - spot.x, o.z - spot.z) < 0.6) || !this.usable(spot, 2.4)) continue;
        people.push(this.person(spot, pick < 0.45 ? 'watch' : pick < 0.8 ? 'cheer' : 'wave', look));
      }
      if (people.length < 4) continue;
      items.people.push(...people);
      for (let i = from; i < from + length; i += 2) {
        const spot = this.spot(i, side, 2.4);
        if (this.usable(spot, 2)) items.props.push({ ...spot, kind: 'tape', brand: 4 });
      }
      let depth = 8;
      const park = this.spot(middle, side, 10.5, (random() - 0.5) * 0.9 + Math.PI / 2);
      const model = random() < 0.75 ? visitorCar(random) : rallyCar(random);
      if (this.usable(park, 7.5, 0.3)) {
        items.cars.push(this.car(park, model));
        depth = 14;
      }
      const flag = this.spot(from - 1, side, 3.2);
      if (this.usable(flag, 2.4)) items.props.push({ ...flag, kind: 'flag', brand: Math.floor(random() * BRANDS.length) });
      zones.push({ from, to: from + length, side, depth });
    }
    this.settle(number, items, zones);
    return { zones, items };
  }

  /** Houses, hay, and animals in the land beside the road. */
  private settle(number: number, items: RoadsideItems, zones: Zone[]): void {
    const { stage } = this;
    const { route, spec } = stage;
    const random = seededRandom(spec.seed * 389 + number * 6571 + 11);
    const last = Math.min(route.count - 1, stage.finish - 40);
    /** A free place whose corners, `reach` metres out, are level and off the road. */
    const place = (gap: number, reach: number, turn: number): Item | undefined => {
      const at = number * BLOCK + 14 + Math.floor(random() * (BLOCK - 28));
      const side = random() < 0.5 ? 1 : -1;
      if (at > last || stage.flatAt(at) > 0) return undefined;
      if (route.features.some((f) => (f.river ?? ['tunnel', 'leap', 'village'].includes(f.kind)) && at > f.from - 30 && at < f.to + 30)) return undefined;
      if (zones.some((z) => z.side === side && at > z.from - 12 - reach && at < z.to + 12 + reach)) return undefined;
      const spot = this.spot(at, side, gap, turn);
      if (!this.usable(spot, gap * 0.8)) return undefined;
      let low = spot.y;
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        const [x, z] = [spot.x + dx * reach, spot.z + dz * reach];
        const y = stage.terrainAt(x, z);
        if (Math.abs(y - spot.y) > 0.8 || !this.usable({ ...spot, x, y, z }, 3.5, 0.8)) return undefined;
        low = Math.min(low, y);
      }
      zones.push({ from: at - reach - 3, to: at + reach + 3, side, depth: gap + reach + 4 });
      return { ...spot, y: low };
    };
    const buildings = COUNTRYSIDE[spec.biome];
    const kind = buildings[Math.floor(random() * buildings.length)];
    if (kind) {
      for (let tries = 0; tries < 8; tries++) {
        const hay = kind === 'hay';
        const spot = place(hay ? 7 + random() * 5 : 13 + random() * 6, hay ? 2.5 : 6, (random() - 0.5) * 0.5);
        if (!spot) continue;
        items.props.push({ ...spot, kind, brand: 0 });
        if (hay) for (const [dx, dz] of [[2.4, 0.5], [0.4, -2.3]] as const) {
          const [x, z] = [spot.x + dx, spot.z + dz];
          items.props.push({ ...spot, x, y: stage.terrainAt(x, z), z, yaw: spot.yaw + dx, kind, brand: 0 });
        }
        break;
      }
    }
    const animals = STILL[spec.biome];
    const animal = animals[Math.floor(random() * animals.length)];
    if (!animal || random() < 0.4) return;
    const herd = animal === 'fox' || animal === 'moose' ? 1 : 2 + Math.floor(random() * 2);
    for (let tries = 0; tries < 20; tries++) {
      const spot = place(9 + random() * 9, 1.6, random() * Math.PI * 2);
      if (!spot) continue;
      for (let n = 0; n < herd; n++) {
        const [x, z] = [spot.x + (n === 0 ? 0 : n === 1 ? 1.9 : -1.2), spot.z + (n === 0 ? 0 : n === 1 ? 0.7 : 1.8)];
        items.props.push({ ...spot, x, y: stage.terrainAt(x, z), z, yaw: random() * Math.PI * 2, kind: animal, brand: 0 });
      }
      break;
    }
  }

  /** A crashed car partly on the road, with somebody warning the others. */
  private accident(at: number, side: 1 | -1, block: number): RoadsideItems {
    const items = empty();
    const random = seededRandom(block * 7907 + this.luck * 31 + 3);
    const kind = Math.floor(random() * 3);
    const model = rallyCar(random);
    const turn = random();
    if (kind === 0) items.cars.push(this.car(this.spot(at, side, -0.5, -0.9 + turn * 0.7), model, true));
    // On its roof.
    else if (kind === 1) items.cars.push(this.car(this.spot(at, side, 0.1, turn * 2), model, true, Math.PI, 0.42));
    // On its side.
    else items.cars.push(this.car(this.spot(at, side, 0, Math.PI / 2 - 0.3 + turn * 0.6), model, true, (Math.PI / 2) * side, 0.36));
    items.props.push({ ...this.spot(at - 45, side, 0.7, (Math.PI / 2) * -side), kind: 'triangle', brand: 0 });
    items.props.push({ ...this.spot(at - 58, side, 1.6, (Math.PI / 2) * -side), kind: 'sign', brand: 0 });
    for (const [along, gap] of [[-9, 0.3], [-6, -0.8], [6, 0.2]] as const) items.props.push({ ...this.spot(at + along, side, gap), kind: 'cone', brand: 0 });
    const people: readonly (readonly [number, number, Mood])[] = [[-32, 2.6, 'warn'], [-3, 3.4, 'watch'], [2, 3, 'watch']];
    for (const [along, gap, mood] of people) {
      const spot = this.spot(at + along, side, gap, mood === 'warn' ? -side * 0.9 : 0);
      if (this.usable(spot, 2.1, 0.9)) items.people.push(this.person(spot, mood, random()));
    }
    return items;
  }

  /** Two rows of houses, with people at the corners. */
  private village(from: number, to: number): RoadsideItems {
    const items = empty();
    const random = seededRandom(this.stage.spec.seed * 431 + from * 17);
    const church = random() < 0.5 ? 1 : -1;
    for (const side of [1, -1] as const) {
      let at = from + 2 + random() * 3;
      let last = -1;
      for (let n = 0; ; n++) {
        let brand = side === church && n === 3 ? CHURCH : Math.floor(random() * CHURCH);
        if (brand === last) brand = (brand + 1) % CHURCH;
        const width = HOUSES[brand]?.width ?? 8;
        // Route points are a metre apart, and closer together inside the bend.
        const middle = Math.ceil(at + width * 0.52);
        if (middle + width / 2 > to) break;
        items.props.push({ ...this.spot(middle, side, 1.25), kind: 'house', brand });
        last = brand;
        at = middle + width * 0.52 + 0.1;
        if (n % 3 !== 1 || at + 6 > to) continue;
        // A lane between the houses, full of people.
        for (const along of [1, 3]) items.props.push({ ...this.spot(at + 0.6 + along, side, 1.7), kind: 'barrier', brand: 4 });
        for (let p = 0; p < 7; p++) {
          const spot = this.spot(at + 0.8 + (p % 4) * 1.05 + random() * 0.4, side, 2.6 + Math.floor(p / 4) * 0.9 + random() * 0.4, (random() - 0.5) * 0.6);
          const pick = random();
          items.people.push(this.person(spot, pick < 0.3 ? 'watch' : pick < 0.7 ? 'cheer' : 'wave', random()));
        }
        at += 5.4;
      }
    }
    return items;
  }

  /** The best seats of the stage: crowds along both sides of a big jump. */
  private fans(from: number, to: number): RoadsideItems {
    const items = empty();
    const random = seededRandom(this.stage.spec.seed * 257 + from * 13);
    for (const side of [1, -1] as const) {
      for (let i = from - 6; i < to + 16; i += 2) {
        const spot = this.spot(i, side, 3.4);
        if (this.usable(spot, 2.6)) items.props.push({ ...spot, kind: 'barrier', brand: 4 });
      }
      for (let i = from - 5; i < to + 15; i += 0.9) {
        const spot = this.spot(i + random() * 0.5, side, 4.1 + random() * 2.6, (random() - 0.5) * 0.7);
        const pick = random();
        if (this.usable(spot, 3.2, 0.8)) items.people.push(this.person(spot, pick < 0.25 ? 'watch' : pick < 0.7 ? 'cheer' : 'wave', random()));
      }
      for (let i = from; i < to + 14; i += 9) {
        const spot = this.spot(i, side, 3.8);
        if (this.usable(spot, 2.6)) items.props.push({ ...spot, kind: 'flag', brand: Math.floor(random() * BRANDS.length) });
      }
    }
    return items;
  }

  /** Stands and floodlights along both sides of an arena. */
  private buildStands(): RoadsideItems {
    const items = empty();
    const { stage } = this;
    const random = seededRandom(stage.spec.seed * 97 + 3);
    for (const side of [1, -1] as const) {
      for (let at = stage.start + 94, n = 0; at < stage.finish - 44; at += 23, n++) {
        items.props.push({ ...this.spot(at, side, 2.8), kind: 'stand', brand: Math.floor(random() * BRANDS.length) });
        if (n % 2 === (side === 1 ? 0 : 1)) items.props.push({ ...this.spot(at + 11, side, 4.2), kind: 'mast', brand: 0 });
        for (let row = 0; row < STAND.rows; row++) {
          for (let p = 0; p < 5; p++) {
            const spot = this.spot(at - 4.4 + p * 2 + random() * 1.1, side, 2.8 + (row + 0.5) * STAND.depth, (random() - 0.5) * 0.4);
            const pick = random();
            items.people.push(this.person({ ...spot, y: spot.y + (row + 1) * STAND.rise }, pick < 0.3 ? 'watch' : pick < 0.72 ? 'cheer' : 'wave', random()));
          }
        }
      }
    }
    return items;
  }

  private gate(at: number, number: number): RoadsideItems {
    const items = empty();
    const { route } = this.stage;
    const [x, z] = [route.x(at), route.z(at)];
    // Its legs would stand in the lanes of an arena.
    if (!this.stage.spec.arena) items.props.push({ at, x, y: route.y(at), z, yaw: route.headingAt(at), kind: 'gate', brand: number });
    for (const side of [1, -1] as const) {
      for (const [along, brand] of [[-9, number], [9, number + 2]] as const) {
        const spot = this.spot(at + along, side, 2.6);
        if (this.usable(spot, 2)) items.props.push({ ...spot, kind: 'flag', brand: brand % BRANDS.length });
      }
    }
    return items;
  }

  private pitchCamps(): RoadsideItems {
    const { stage } = this;
    const items = empty();
    const random = seededRandom(stage.spec.seed * 17 + 2);
    const both = [1, -1] as const;
    let team = Math.floor(random() * BRANDS.length);
    /** Two teams share the ground behind them: a long trailer for one, a small truck for the other. */
    const box = (at: number, side: 1 | -1, first: boolean): void => {
      const brand = team++ % BRANDS.length;
      items.props.push({ ...this.spot(at, side, 10), kind: 'tent', brand });
      if (first) items.props.push({ ...this.spot(at + 2, side, 17.5, Math.PI / 2), kind: 'trailer', brand });
      else items.props.push({ ...this.spot(at + 2.6, side, 17.5), kind: 'truck', brand });
      items.props.push({ ...this.spot(at + 2.2, side, 11.6), kind: 'chest', brand });
      items.props.push({ ...this.spot(at + 4.6, side, 11.4), kind: 'generator', brand });
      for (const [along, gap, turn] of [[3.9, 9.2, 0.3], [4.3, 8.3, 1.1]] as const) items.props.push({ ...this.spot(at + along, side, gap, turn), kind: 'crate', brand });
      items.props.push({ ...this.spot(at + 4.4, side, 6.2), kind: 'flag', brand });
      items.props.push({ ...this.spot(at - 2.4, side, 11.6), kind: 'tyres', brand });
      if (random() < 0.75) {
        const car = this.car(this.spot(at, side, 9.6, (random() - 0.5) * 0.2), rallyCar(random));
        items.cars.push(car);
        // One at the nose, one at the door.
        for (const [ahead, left] of [[2.45, 0.35], [0.5, first ? 1.42 : -1.42]] as const) {
          const [s, c] = [Math.sin(car.yaw), Math.cos(car.yaw)];
          const [x, z] = [car.x + s * ahead + c * left, car.z + c * ahead - s * left];
          const yaw = left > 1 ? car.yaw - Math.PI / 2 : left < -1 ? car.yaw + Math.PI / 2 : car.yaw + Math.PI;
          items.people.push({ at: car.at, x, y: stage.terrainAt(x, z), z, yaw, mood: 'mend', look: (at * 0.137 + ahead) % 1, team: brand });
        }
      }
      if (first) items.people.push({ ...this.spot(at, side, 6.5, Math.PI / 2), mood: 'carry', look: (at * 0.071) % 1, team: brand });
      for (let m = 0; m < 2; m++) {
        items.people.push(this.person(this.spot(at - 2 + random() * 5, side, 4.9 + random() * 0.9, (random() - 0.5) * 2.4), 'work', random(), brand));
      }
    };
    const crowd = (from: number, to: number, side: 1 | -1): void => {
      for (let i = from; i < to; i += 2) items.props.push({ ...this.spot(i, side, 2.5), kind: 'barrier', brand: 4 });
      for (let i = from; i < to; i += 0.8) {
        const spot = this.spot(i + random() * 0.4, side, 3.1 + random() * 1.7, (random() - 0.5) * 0.7);
        const pick = random();
        items.people.push(this.person(spot, pick < 0.35 ? 'watch' : pick < 0.75 ? 'cheer' : 'wave', random()));
      }
    };
    const gatePosts = (at: number): void => {
      for (const side of both) items.props.push({ ...this.spot(at, side, 6.2 * (stage.spec.arena ? ARENA_GATE : 1) - stage.route.half(at)), kind: 'post', brand: 0 });
    };

    const { start, finish, route } = stage;
    for (const side of both) {
      [7, 17, 27, 37, 68, 78].forEach((at, i) => box(at, side, i % 2 === 0));
      crowd(start + 14, start + 42, side);
      for (const at of [start + 9, start + 11.5]) items.props.push({ ...this.spot(at, side, 3.6), kind: 'bale', brand: 0 });
      for (const at of [start + 6, start + 7.4]) items.props.push({ ...this.spot(at, side, 2.6), kind: 'block', brand: 0 });
      items.props.push({ ...this.spot(start + 12.6, side, 2.6), kind: 'barrel', brand: 0 });
    }
    // A trailer closes off the end of the road behind the line.
    const h = route.headingAt(0);
    const [x, z] = [route.x(0) - Math.sin(h) * 9, route.z(0) - Math.cos(h) * 9];
    items.props.push({ at: 0, x, y: stage.terrainAt(x, z), z, yaw: h + Math.PI / 2, kind: 'trailer', brand: 4 });
    gatePosts(start + 11);
    if (Number.isFinite(finish)) {
      gatePosts(finish);
      for (const side of both) {
        crowd(finish - 26, finish + 24, side);
        [36, 46, 56, 66, 76, 86].forEach((at, i) => {
          if (!(side === 1 && at === PODIUM)) box(finish + at, side, i % 2 === 0);
        });
      }
      const podium = this.podium();
      if (podium) items.props.push(podium);
      // Fans at its foot, with their backs to the road. Flags stay at the ends, where they hide nobody.
      for (let i = -3.4; i <= 3.4; i += 0.62) {
        for (const gap of [2.2, 3]) {
          if (random() < 0.8) items.people.push(this.person(this.spot(finish + PODIUM + i + gap * 0.1, 1, gap, Math.PI + i * 0.09), Math.abs(i) > 2.6 ? 'wave' : random() < 0.7 ? 'cheer' : 'watch', random()));
        }
      }
    }
    return items;
  }
}
