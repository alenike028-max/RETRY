import { parseCode } from '../../server/stageCode';
import { AWARDS, type Stats } from '../game/awards';
import { CARS, type CarId, type CarSetup, type Chassis, CHASSIS, CHASSIS_RANGE, GRAPHICS, LONGEST_NAME, MAX_LEVEL, RIM_STYLES, STOCK_SETUP, type UpgradeId, UPGRADES } from '../game/cars';
import { type CupState, parseCup } from '../game/cup';
import { type KnockoutState, parseKnockout } from '../game/knockout';
import { FIRST_CREDITS, fitted, type Levels } from '../game/economy';
import { type Bindings, DEFAULT_BINDINGS, parseBindings } from '../input/bindings';
import { LESSONS } from '../game/school';
import { type Compound, COMPOUNDS } from '../game/tyres';
import type { DrivingMode } from '../physics/assists';
import type { CameraView } from '../render/cameraRig';
import { detectLanguage, type Language } from '../ui/i18n';
import { isCustom } from '../world/customStage';
import { OPEN_WORLD, STAGES } from '../world/stages';
import { WEATHER, type WeatherId } from '../world/weather';

export type Quality = 'low' | 'medium' | 'high';
export type GhostChoice = 'own' | 'leader' | 'off';
export type WeatherChoice = WeatherId | 'random';

/** Player choices that survive between visits. */
export interface Profile {
  readonly language: Language;
  readonly car: CarId;
  readonly setups: Readonly<Record<CarId, CarSetup>>;
  readonly stage: string;
  readonly weather: WeatherChoice;
  /** The weather may turn during a stage. */
  readonly changing: boolean;
  readonly compound: Compound;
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
  readonly credits: number;
  /** Upgrades bought for each car. Fitted ones are in `setups`. */
  readonly owned: Readonly<Record<CarId, Levels>>;
  /** Cars that have the extra lamps. */
  readonly lamps: readonly CarId[];
  /** The cup being driven, or null. */
  readonly cup: CupState | null;
  /** The knock-out being driven, or null. */
  readonly knockout: KnockoutState | null;
  /** Best place in each cup finished. */
  readonly trophies: Readonly<Record<string, number>>;
  /** Last challenge of the day that was finished, and the best time in it. */
  readonly daily: { readonly date: string; readonly time: number } | null;
  /** Awards already won. */
  readonly awards: readonly string[];
  /** Lessons of the rally school already passed. */
  readonly lessons: readonly string[];
  readonly stats: Stats;
  /** Codes of the player's own stages, latest first. */
  readonly myStages: readonly string[];
  /** Which run to race against. */
  readonly ghost: GhostChoice;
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
    changing: false,
    compound: 'mixed',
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
    credits: FIRST_CREDITS,
    lamps: [],
    owned: Object.fromEntries(CARS.map((c) => [c.id, STOCK_SETUP.levels])) as Record<CarId, Levels>,
    cup: null,
    knockout: null,
    trophies: {},
    daily: null,
    awards: [],
    lessons: [],
    stats: { metres: 0, stages: [], weathers: [], cars: [] },
    myStages: [],
    ghost: 'own',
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
  // Before credits existed every upgrade was free: players keep the ones they had.
  const bought = (saved.owned ?? setupLevels(setups)) as Record<string, unknown>;
  const owned = Object.fromEntries(CARS.map((c) => [c.id, parseLevels(bought[c.id])])) as Record<CarId, Levels>;
  const trophies = (saved.trophies ?? {}) as Record<string, unknown>;
  const daily = saved.daily as Profile['daily'] | undefined;
  const lamps = CARS.map((c) => c.id).filter((c) => texts(saved.lamps).includes(c));
  return {
    ...base,
    lamps,
    credits: typeof saved.credits === 'number' && saved.credits >= 0 ? Math.floor(saved.credits) : base.credits,
    owned,
    cup: parseCup(saved.cup),
    knockout: parseKnockout(saved.knockout),
    trophies: Object.fromEntries(Object.entries(trophies).filter((e): e is [string, number] => typeof e[1] === 'number')),
    daily: typeof daily?.date === 'string' && typeof daily.time === 'number' ? { date: daily.date, time: daily.time } : null,
    awards: AWARDS.map((a) => a.id).filter((id) => texts(saved.awards).includes(id)),
    lessons: LESSONS.map((l) => l.id).filter((id) => texts(saved.lessons).includes(id)),
    stats: parseStats(saved.stats, Object.keys(bests)),
    myStages: texts(saved.myStages).filter((c) => parseCode(c)).slice(0, 8),
    ghost: pick('ghost', ['own', 'leader', 'off'] as const, base.ghost),
    language: pick('language', ['it', 'en'] as const, base.language),
    car: pick('car', CARS.map((c) => c.id), base.car),
    setups: Object.fromEntries(CARS.map((c) => [c.id, fitted(parseSetup(setups[c.id]), owned[c.id], lamps.includes(c.id))])) as Record<CarId, CarSetup>,
    stage: typeof saved.stage === 'string' && isCustom(saved.stage) ? saved.stage : pick('stage', [...STAGES, OPEN_WORLD].map((s) => s.id), base.stage),
    weather: pick('weather', [...(Object.keys(WEATHER) as WeatherId[]), 'random'] as const, base.weather),
    changing: saved.changing === true,
    compound: pick('compound', COMPOUNDS, base.compound),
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

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);

/** Players from before statistics existed are credited with the records they have. */
function parseStats(value: unknown, records: readonly string[]): Stats {
  if (typeof value === 'object' && value !== null) {
    const s = value as Partial<Record<keyof Stats, unknown>>;
    return { metres: typeof s.metres === 'number' && s.metres > 0 ? s.metres : 0, stages: texts(s.stages), weathers: texts(s.weathers), cars: texts(s.cars) };
  }
  const known = records.map((key) => key.split(':')).filter(([stage]) => STAGES.some((s) => s.id === stage));
  const unique = (part: number): string[] => [...new Set(known.map((k) => k[part] ?? ''))];
  return { metres: 0, stages: unique(0), weathers: unique(1), cars: [] };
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
    rims: RIM_STYLES.find((r) => r === s.rims) ?? 'original',
    rimColor: hex(s.rimColor) ? s.rimColor : STOCK_SETUP.rimColor,
    levels: parseLevels(s.levels),
    chassis: parseChassis(s.chassis),
    lamps: s.lamps === true,
    number: typeof s.number === 'number' && Number.isInteger(s.number) && s.number > 0 && s.number < 1000 ? s.number : null,
    name: typeof s.name === 'string' ? s.name.slice(0, LONGEST_NAME) : '',
    graphic: GRAPHICS.find((g) => g === s.graphic) ?? 'none',
    accent: hex(s.accent) ? s.accent : STOCK_SETUP.accent,
  };
}

function parseLevels(value: unknown): Levels {
  const levels = Object(value) as Partial<Levels>;
  return Object.fromEntries(UPGRADES.map((u) => [u, Math.min(MAX_LEVEL, Math.max(0, Math.round(Number(levels[u]) || 0)))])) as Record<UpgradeId, number>;
}

function parseChassis(value: unknown): Chassis {
  const chassis = Object(value) as Partial<Chassis>;
  // `|| 0` also turns -0 and NaN into 0.
  return Object.fromEntries(CHASSIS.map((c) => [c, Math.min(CHASSIS_RANGE, Math.max(-CHASSIS_RANGE, Math.round(Number(chassis[c]) || 0))) || 0])) as Record<(typeof CHASSIS)[number], number>;
}

const setupLevels = (setups: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(setups).map(([car, setup]) => [car, (Object(setup) as Partial<CarSetup>).levels]));

/** Text of a save, for this browser and for the account. */
export const writeSave = (profile: Profile, savedAt = Date.now()): string => JSON.stringify({ ...profile, savedAt });

export function readSave(text: string | null, browserLanguage: string): { readonly profile: Profile; readonly savedAt: number } {
  const profile = parseProfile(text, browserLanguage);
  let savedAt: unknown;
  try {
    ({ savedAt } = Object(JSON.parse(text ?? '{}')) as { savedAt?: unknown });
  } catch {
    // An unreadable save has given the default profile.
  }
  return { profile, savedAt: typeof savedAt === 'number' ? savedAt : 0 };
}

/** Each account has a save of its own in this browser, beside the one of whoever plays without. */
const keyOf = (owner: string | null): string => (owner ? `${KEY}.${owner}` : KEY);

export const loadSave = (owner: string | null): ReturnType<typeof readSave> => readSave(localStorage.getItem(keyOf(owner)), navigator.language);
export const loadProfile = (): Profile => loadSave(null).profile;

export function saveProfile(profile: Profile, owner: string | null): void {
  try {
    localStorage.setItem(keyOf(owner), writeSave(profile));
  } catch {
    // Private windows may refuse storage. The game still works for this visit.
  }
}

export function forgetSave(owner: string): void {
  localStorage.removeItem(keyOf(owner));
}
