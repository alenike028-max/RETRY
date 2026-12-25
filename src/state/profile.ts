import { CARS, type CarId, type CarSetup, STOCK_SETUP, UPGRADES } from '../game/cars';
import { type Bindings, DEFAULT_BINDINGS, parseBindings } from '../input/bindings';
import type { DrivingMode } from '../physics/assists';
import type { CameraView } from '../render/cameraRig';
import { detectLanguage, type Language } from '../ui/i18n';
import { OPEN_WORLD, STAGES } from '../world/stages';
import { WEATHER, type WeatherId } from '../world/weather';

export type Quality = 'low' | 'medium' | 'high';
export type WeatherChoice = WeatherId | 'random';

/** Player choices that survive between visits. */
export interface Profile {
  readonly language: Language;
  readonly car: CarId;
  readonly setups: Readonly<Record<CarId, CarSetup>>;
  readonly stage: string;
  readonly weather: WeatherChoice;
  readonly mode: DrivingMode;
  readonly automatic: boolean;
  readonly view: CameraView;
  readonly bindings: Bindings;
  readonly quality: Quality;
  readonly volume: number;
  readonly voice: boolean;
  readonly musicVolume: number;
  readonly shuffle: boolean;
  /** Playlist in use, or null for every track. */
  readonly playlist: string | null;
  /** Best times in seconds, by stage and weather. Longest distance in metres for the open world. */
  readonly bests: Readonly<Record<string, number>>;
  /** Checkpoint times of each best run. */
  readonly bestSplits: Readonly<Record<string, readonly number[]>>;
  /** Name on the online leaderboard. Empty until the player chooses to publish times. */
  readonly driverName: string;
  /** Private code that marks this player's times. Never shown. */
  readonly driverId: string;
}

const KEY = 'retry.profile';

export function defaultProfile(browserLanguage: string): Profile {
  return {
    language: detectLanguage(browserLanguage),
    car: 'yfour',
    setups: Object.fromEntries(CARS.map((c) => [c.id, STOCK_SETUP])) as Record<CarId, CarSetup>,
    stage: STAGES[0]?.id ?? OPEN_WORLD.id,
    weather: 'sun',
    mode: 'arcade',
    automatic: true,
    view: 'chase',
    bindings: DEFAULT_BINDINGS,
    quality: 'high',
    volume: 0.7,
    voice: true,
    musicVolume: 0.5,
    shuffle: false,
    playlist: null,
    bests: {},
    bestSplits: {},
    driverName: '',
    driverId: '',
  };
}

/** Merges saved data over the defaults, dropping anything unknown or malformed. */
export function parseProfile(text: string | null, browserLanguage: string): Profile {
  const base = defaultProfile(browserLanguage);
  let saved: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    if (typeof value !== 'object' || value === null) return base;
    saved = value as Record<string, unknown>;
  } catch {
    return base;
  }
  const pick = <T>(key: string, options: readonly T[], fallback: T): T => options.find((o) => o === saved[key]) ?? fallback;
  const setups = (saved.setups ?? {}) as Record<string, unknown>;
  const bests = (saved.bests ?? {}) as Record<string, unknown>;
  const bestSplits = (saved.bestSplits ?? {}) as Record<string, unknown>;
  return {
    ...base,
    language: pick('language', ['it', 'en'] as const, base.language),
    car: pick('car', CARS.map((c) => c.id), base.car),
    setups: Object.fromEntries(CARS.map((c) => [c.id, parseSetup(setups[c.id])])) as Record<CarId, CarSetup>,
    stage: pick('stage', [...STAGES, OPEN_WORLD].map((s) => s.id), base.stage),
    weather: pick('weather', [...(Object.keys(WEATHER) as WeatherId[]), 'random'] as const, base.weather),
    mode: pick('mode', ['arcade', 'simcade'] as const, base.mode),
    automatic: saved.automatic !== false,
    view: pick('view', ['chase', 'hood', 'cockpit', 'bumper'] as const, base.view),
    bindings: parseBindings(saved.bindings),
    quality: pick('quality', ['low', 'medium', 'high'] as const, base.quality),
    volume: level(saved.volume, base.volume),
    voice: saved.voice !== false,
    musicVolume: level(saved.musicVolume, base.musicVolume),
    shuffle: saved.shuffle === true,
    playlist: typeof saved.playlist === 'string' ? saved.playlist : null,
    bests: Object.fromEntries(Object.entries(bests).filter((e): e is [string, number] => typeof e[1] === 'number')),
    bestSplits: Object.fromEntries(
      Object.entries(bestSplits).filter((e): e is [string, number[]] => Array.isArray(e[1]) && e[1].every((t) => typeof t === 'number')),
    ),
    ...(typeof saved.driverName === 'string' && typeof saved.driverId === 'string' && { driverName: saved.driverName.slice(0, 16), driverId: saved.driverId }),
  };
}

function level(value: unknown, fallback: number): number {
  return typeof value === 'number' ? Math.min(1, Math.max(0, value)) : fallback;
}

function parseSetup(value: unknown): CarSetup {
  if (typeof value !== 'object' || value === null) return STOCK_SETUP;
  const s = value as Partial<CarSetup>;
  const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  return {
    paint: hex(s.paint) ? s.paint : null,
    rims: (['original', 'five', 'multi', 'disc'] as const).find((r) => r === s.rims) ?? 'original',
    rimColor: hex(s.rimColor) ? s.rimColor : STOCK_SETUP.rimColor,
    levels: Object.fromEntries(
      UPGRADES.map((u) => [u, Math.min(3, Math.max(0, Math.round(Number(s.levels?.[u]) || 0)))]),
    ) as CarSetup['levels'],
  };
}

export function loadProfile(): Profile {
  return parseProfile(localStorage.getItem(KEY), navigator.language);
}

export function saveProfile(profile: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    // Private windows may refuse storage. The game still works for this visit.
  }
}
