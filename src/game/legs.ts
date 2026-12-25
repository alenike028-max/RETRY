import { codeOf, CUSTOM } from '../../server/stageCode';
import { isCustom, stageById } from '../world/customStage';
import { seededRandom } from '../world/noise';
import { STAGES, weatherOn } from '../world/stages';
import { WEATHER_IDS, type WeatherId } from '../world/weather';

/** How hard a championship or a knock-out is. */
export const LEVELS = ['rookie', 'pro', 'expert', 'legend'] as const;
export type LevelId = (typeof LEVELS)[number];

export interface LevelRules {
  /** Added to the pace of the rivals. Lower is harder. */
  readonly pace: number;
  /** How much slower each rival is than the one before. */
  readonly step: number;
  /** Multiplier for the prizes. */
  readonly prize: number;
  readonly retries: number;
  /** Rivals do not slow down for the player. */
  readonly firm: boolean;
}

export const RULES: Readonly<Record<LevelId, LevelRules>> = {
  rookie: { pace: 0, step: 0.035, prize: 1, retries: 2, firm: false },
  pro: { pace: -0.04, step: 0.027, prize: 1.5, retries: 1, firm: true },
  expert: { pace: -0.08, step: 0.02, prize: 2.2, retries: 1, firm: true },
  legend: { pace: -0.12, step: 0.014, prize: 3.2, retries: 0, firm: true },
};

/** `snap` keeps the light red for a while nobody knows. `grid` also puts all the cars on one starting grid. */
export type StartKind = 'classic' | 'snap' | 'grid';

const STARTS: Readonly<Record<LevelId, readonly StartKind[]>> = {
  rookie: ['classic'],
  pro: ['classic', 'classic', 'snap', 'grid'],
  expert: ['classic', 'snap', 'grid', 'grid'],
  legend: ['snap', 'grid', 'grid'],
};

/** One stage of a championship. */
export interface Leg {
  readonly stage: string;
  readonly weather: WeatherId;
  /** Without it the start is the usual one. */
  readonly start?: StartKind;
}

/** Where each championship goes: known stages, and landscapes for new roads (see `LANDS`). */
const REGIONS: Readonly<Record<string, { readonly stages: readonly string[]; readonly lands: readonly number[] }>> = {
  appennino: { stages: ['mulini', 'lupo', 'nero', 'lanterne', 'borgo'], lands: [0, 1, 4] },
  nord: { stages: ['bianco', 'foresta', 'nero', 'lupo'], lands: [1, 2, 4] },
  mondiale: { stages: STAGES.map((s) => s.id), lands: [0, 1, 2, 3, 4] },
};
/** Landscapes whose new roads can be covered with snow. */
const COLD: readonly number[] = [1, 2];
const SNOW_ROAD = 5;
/** Harder levels see more of the second list. */
const FAIR: readonly WeatherId[] = ['sun', 'sunset', 'wind', 'sun'];
const FOUL: readonly WeatherId[] = ['rain', 'fog', 'night', 'snow', 'rain'];

/** The stages of one entry in a championship. The same seed gives the same ones. */
export function drawLegs(cup: string, count: number, level: LevelId, seed: number): Leg[] {
  const random = seededRandom(seed * 3571 + count * 7);
  random();
  const pick = <T>(options: readonly T[]): T => options[Math.floor(random() * options.length)] as T;
  const { stages, lands } = REGIONS[cup] ?? { stages: STAGES.map((s) => s.id), lands: [0] };
  const hard = LEVELS.indexOf(level);
  const known = [...stages];
  // About half of the roads are new, in a mixed order.
  const fresh = Array.from({ length: count }, (_, i) => i % 2 === 1);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [fresh[i], fresh[j]] = [fresh[j] ?? false, fresh[i] ?? false];
  }
  return fresh.map((isNew) => {
    let stage: string;
    if (isNew) {
      const land = pick(lands);
      const steep = (): number => Math.min(4, Math.floor(hard * 0.8 + 0.6 + random() * 1.6));
      const road = COLD.includes(land) && random() < 0.4 ? SNOW_ROAD : 0;
      stage = CUSTOM + codeOf({ seed: Math.floor(random() * 65_536), land, km: 2 + Math.floor(hard * 0.7 + random() * 2), twist: steep(), hills: steep(), road });
    } else stage = known.splice(Math.floor(random() * known.length), 1)[0] ?? 'mulini';
    const weather = weatherOn(stageById(stage), pick(random() < 0.3 + hard * 0.13 ? FOUL : FAIR));
    const start = pick(STARTS[level]);
    return { stage, weather, ...(start !== 'classic' && { start }) };
  });
}

/** Seconds that the light stays red after the count, when nobody should know how long. */
export function holdOf(seed: number): number {
  const random = seededRandom(seed * 6271 + 11);
  random();
  return 0.4 + random() * 2.3;
}

export const isLevel = (value: unknown): value is LevelId => LEVELS.includes(value as LevelId);

/** Checks saved stages. */
export function areLegs(value: unknown): value is readonly Leg[] {
  const fine = ({ stage, weather, start }: Partial<Leg>): boolean =>
    typeof stage === 'string' && (isCustom(stage) || STAGES.some((s) => s.id === stage)) && WEATHER_IDS.includes(weather as WeatherId) && (start === undefined || start === 'snap' || start === 'grid');
  return Array.isArray(value) && value.length > 0 && value.every((leg: unknown) => typeof leg === 'object' && leg !== null && fine(leg));
}
