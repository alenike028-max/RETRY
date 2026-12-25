import { create } from 'zustand';
import type { Duel } from '../online/duel';
import type { AwardId } from '../game/awards';
import type { ShotKind } from '../game/director';
import { FREE, type GameEvent } from '../game/event';
import type { Pass, Trouble } from '../game/rivals';
import type { Stretch } from '../game/lost';
import type { LessonNews, LessonView } from '../game/school';
import type { Trick } from '../game/style';
import type { Opening } from '../game/cars';
import type { FinishedRun } from '../online/leaderboard';
import type { PartDamage, PartId } from '../physics/damage';
import type { SurfaceId } from '../physics/surfaces';
import type { NoteKind, PaceNote } from '../world/route';
import type { StageSpec } from '../world/stages';
import type { WeatherId } from '../world/weather';
import { progressOf } from '../game/access';
import { type Player, upload } from '../online/account';
import type { Lobby, Social } from '../online/party';
import { loadProfile, type Profile, saveProfile, writeSave } from './profile';
import { Sync } from './sync';

export type Phase = 'loading' | 'intro' | 'menu' | 'garage' | 'countdown' | 'running' | 'paused' | 'finished' | 'retired' | 'podium' | 'replay' | 'error';
export type Panel = 'controls' | 'graphics' | 'music' | 'account' | 'credits' | null;
export type GarageTab = 'cars' | 'stages' | 'career' | 'friends';
export type ReplayCamera = 'auto' | ShotKind | 'free';

export interface ReplayState {
  readonly time: number;
  readonly length: number;
  readonly camera: ReplayCamera;
  /** 0 stops the picture. */
  readonly rate: number;
}

/** What a run earned. */
export interface Payout {
  readonly credits: number;
  /** Prize for a cup that has just ended, and the place reached. */
  readonly prize: number;
  readonly place: number | null;
  /** Style points of the run. Their credits are part of `credits`. */
  readonly style: number;
  /** Awards won with this run. Their credits are not part of `credits`. */
  readonly awards: readonly AwardId[];
}

export interface CarHealth {
  readonly front: number;
  readonly rear: number;
  readonly left: number;
  readonly right: number;
  readonly engine: number;
  /** Left and right headlight still working. */
  readonly lamps: readonly boolean[];
  readonly wheels: readonly { readonly level: number; readonly attached: boolean; readonly flat: boolean }[];
  readonly parts: Readonly<Record<PartId, PartDamage['state']>> | null;
}

export interface NextNote {
  readonly note: PaceNote;
  readonly distance: number;
}

export interface MiniMap {
  /** SVG path of the road ahead, with the car at 0,0 driving toward -Y. */
  readonly path: string;
  readonly marks: readonly { readonly x: number; readonly y: number; readonly kind: NoteKind }[];
}

export type Notice = 'wheel' | 'puncture' | 'engine' | 'boiled' | 'radiator' | 'lights' | 'penalty' | 'falseStart' | 'cut' | 'back' | 'record' | 'voiceOn' | 'voiceOff' | 'weather';

/** A checkpoint that was just reached. */
export interface Split {
  readonly number: number;
  readonly time: number;
  /** Seconds against the best run, or null when there is none. */
  readonly gap: number | null;
}

export interface GameState {
  phase: Phase;
  error: string;
  panel: Panel;
  tab: GarageTab;
  /** True when a run is waiting behind the pause menu or garage. */
  inRun: boolean;
  profile: Profile;
  /** Who is signed in, or null. */
  player: Player | null;
  /** The first screen, where the player chooses how to enter. */
  gate: boolean;
  /** Friends, requests, and invitations. Null until they have arrived. */
  social: Social | null;
  lobby: Lobby | null;
  /** In a live race: waiting for others to load, and the place on the road. */
  waiting: boolean;
  /** During the countdown: the car is free, and must not leave before the green light. */
  holding: boolean;
  place: { readonly at: number; readonly of: number } | null;
  /** Level reached with the last run, or null. */
  levelUp: number | null;
  weather: WeatherId;
  /** The duel that came with the link. */
  duel: Duel | 'gone' | null;
  /** Decides the forecast of the next run. Changes after each run. */
  outlook: number;
  /** Signed, in m/s. */
  speed: number;
  gear: number;
  rpm: number;
  surface: SurfaceId;
  padConnected: boolean;
  backend: string;
  fps: number;
  /** 3, 2, 1, 0 for go, or null. */
  count: number | null;
  time: number;
  /** Metres driven and stage length. Length is Infinity in the open world. */
  distance: number;
  length: number;
  /** Checkpoints of this run, in order. */
  splits: readonly Split[];
  /** The latest one, while it is shown. */
  split: Split | null;
  /** Checkpoints on the stage. Infinity in the open world. */
  gates: number;
  /** Metres to the next checkpoint or the finish. */
  toGate: number;
  health: CarHealth;
  /** Degrees of the engine, shown while the radiator leaks. */
  heat: number | null;
  notes: readonly NextNote[];
  map: MiniMap;
  notice: Notice | null;
  /** Set when a run ends with a new best. */
  record: boolean;
  /** The run that just reached the finish, for the leaderboard. Null in the open world. */
  finished: FinishedRun | null;
  event: GameEvent;
  /** Whose ghost is on the road: a name, an empty text for the player's own, or null for none. */
  ghostOf: string | null;
  /** Seconds behind the ghost at this point of the road; negative when ahead. */
  ghostGap: number | null;
  /** Style points so far. */
  style: number;
  /** Drift or jump under way. */
  trick: { readonly kind: Trick; readonly points: number } | null;
  payout: Payout | null;
  /** The car in the garage: its lights, and what the player has opened. */
  parked: { readonly lights: boolean; readonly open: readonly Opening[] };
  /** Where time was won and lost against the ghost, once at the finish. */
  lost: { readonly spec: StageSpec; readonly stretches: readonly Stretch[] } | null;
  /** Nearest rival, with metres ahead of the player; negative when behind. */
  near: { readonly name: string; readonly gap: number } | null;
  /** An overtaking that just happened. */
  pass: Pass | Trouble | null;
  /** The lesson being driven. */
  lesson: LessonView | null;
  lessonNews: LessonNews | null;
  /** The run just driven can be watched. */
  canReplay: boolean;
  replay: ReplayState | null;
  /** Cars whose 3D model is not installed. */
  missing: readonly string[];
}

export const NO_DAMAGE: CarHealth = {
  front: 0, rear: 0, left: 0, right: 0, engine: 0, lamps: [true, true],
  wheels: [0, 1, 2, 3].map(() => ({ level: 0, attached: true, flat: false })),
  parts: null,
};

/** What the interface shows. The game writes it; React only reads it. */
export const useGameStore = create<GameState>(() => ({
  phase: 'loading',
  error: '',
  panel: null,
  tab: 'cars',
  inRun: false,
  profile: loadProfile(),
  player: null,
  gate: false,
  social: null,
  lobby: null,
  waiting: false,
  holding: false,
  place: null,
  levelUp: null,
  weather: 'sun',
  duel: null,
  outlook: 1 + Math.floor(Math.random() * 1e6),
  speed: 0,
  gear: 1,
  rpm: 0,
  surface: 'gravel',
  padConnected: false,
  backend: '',
  fps: 0,
  count: null,
  time: 0,
  distance: 0,
  length: 0,
  splits: [],
  split: null,
  gates: 0,
  toGate: 0,
  health: NO_DAMAGE,
  heat: null,
  notes: [],
  map: { path: '', marks: [] },
  notice: null,
  record: false,
  finished: null,
  event: FREE,
  ghostOf: null,
  ghostGap: null,
  style: 0,
  trick: null,
  payout: null,
  parked: { lights: true, open: [] },
  lost: null,
  near: null,
  pass: null,
  lesson: null,
  lessonNews: null,
  canReplay: false,
  replay: null,
  missing: [],
}));

export function updateProfile(change: Partial<Profile>): void {
  const { profile: before, player, levelUp } = useGameStore.getState();
  const profile = { ...before, ...change };
  const { level } = progressOf(profile);
  useGameStore.setState({ profile, levelUp: player && level > progressOf(before).level ? level : levelUp });
  saveProfile(profile, player?.id ?? null);
  if (player) sync.touch();
}

/** Sends the progress of an account a few seconds after the last change. */
export const sync = new Sync(() => writeSave(useGameStore.getState().profile), upload);
