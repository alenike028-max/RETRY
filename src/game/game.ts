import { Quaternion, Vector3 } from 'three';
import { CoDriverVoice } from '../audio/codriver';
import { GameAudio, type SoundFrame } from '../audio/gameAudio';
import { EARSHOT, loudnessAt, rivalEngine } from '../audio/rivalEngine';
import type { DrivingMode } from '../physics/assists';
import type { Action } from '../input/actions';
import { type BindingId, DEFAULT_BINDINGS, rebind } from '../input/bindings';
import { InputManager } from '../input/inputManager';
import { MusicPlayer } from '../music/player';
import type { DamageEvent } from '../physics/damage';
import { SURFACES } from '../physics/surfaces';
import type { DriveInput } from '../physics/vehicle';
import { duelIn, fetchDuel } from '../online/duel';
import { fetchLeader } from '../online/leaderboard';
import { loadModel } from '../render/assets';
import { Beast } from '../render/beast';
import { CameraRig } from '../render/cameraRig';
import { CarModel } from '../render/carModel';
import { GhostCar } from '../render/ghostCar';
import { LEG_LENGTH } from '../render/crew';
import { LENS } from '../render/lens';
import { stroke } from '../render/wipers';
import { ENV } from '../render/environment';
import { Marshal } from '../render/marshal';
import { Gantry } from '../render/props';
import { RivalCarView } from '../render/rivalCar';
import { PodiumParty } from '../render/podium';
import { SceneRenderer } from '../render/sceneRenderer';
import { forgetSave, loadSave, type Profile, readSave } from '../state/profile';
import { type GarageTab, type Notice, type Panel, type ReplayCamera, sync, updateProfile, useGameStore } from '../state/store';
import { handbrakeKey, taskText } from '../ui/lessons';
import { countLine, noteLines, remarkLines, slowCarLine } from '../ui/crewLines';
import { troubleText, weatherText } from '../ui/notes';
import { Chatter, type Remark } from './chatter';
import { openingScene } from '../world/opening';
import { initPhysics, PHYSICS_DT } from '../world/physicsWorld';
import { ARENA_GATE } from '../world/route';
import { Stage } from '../world/stage';
import type { WeatherId } from '../world/weather';
import { CROSSING } from '../world/fauna';
import { CUSTOM } from '../../server/stageCode';
import { isCustom, stageById } from '../world/customStage';
import { type AwardId, countRun, earned, type RunFacts } from './awards';
import { carById, CARS, type CarId, type CarSetup, type UpgradeId, type Opening } from './cars';
import { cupById, finishStage, isOver, mended, type JobId, newCup, prizeOf, repair, standings, startStage } from './cup';
import { Director } from './director';
import { buyLamps, buyUpgrade, fitted, rewardFor } from './economy';
import { COUNTDOWN } from './countdown';
import type { LevelId } from './legs';
import { FREE, type GameEvent, type OnlineRace, planRun, type RunPlan } from './event';
import { OPEN_WORLD } from '../world/stages';
import { ARENA_DAMAGE, finishHeat, newKnockout, outcome, startHeat } from './knockout';
import { FixedStepper } from './fixedStepper';
import { decodeGhost, encodeGhost, GhostTrack } from './ghost';
import { GhostGap } from './ghostGap';
import { GapTrace } from './lost';
import { loadGhost, saveGhost } from './ghostStorage';
import { drawMap, healthOf } from './readout';
import type { Rivals } from './rivals';
import { packPose, type Remotes, Remotes as RemoteField } from './remotes';
import { friends, type Lobby, Party, type RaceSetup, type SocialError } from '../online/party';
import { BAD_NEWS, type Lesson, LESSONS, SCHOOL_DAMAGE, Trainer } from './school';
import { Session } from './session';
import { styleCredits } from './style';
import type { Tape } from './tape';
import { lockOnCar, lockOnStage, playable } from './access';
import { logout, type Player, whoAmI } from '../online/account';
import { Watchdog } from './watchdog';
import { Windscreen } from './windscreen';
import type { Compound } from './tyres';

const HUD_INTERVAL = 1 / 30;
/** Seconds on the roof or side before the car is put back on the road. */
const ROLLOVER_DELAY = 2.5;
const RESET_PENALTY = 5;
/** Seconds a checkpoint time stays on screen. */
const SPLIT_SHOWN = 4.5;
/** Seconds to enjoy the last task before the lesson closes. */
const LESSON_END = 1.6;
const IDLE: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
const SURFACE_MUD: Readonly<Record<string, number>> = { mud: 0.3, water: 0.35, gravel: 0.012, sand: 0.01, grass: 0.02 };

const get = useGameStore.getState;
const set = useGameStore.setState;

const LAST_PLAYER = 'retry.player';

/** The player signed in at the last visit, or null. */
function recallPlayer(): Player | null {
  try {
    const { id, name } = Object(JSON.parse(localStorage.getItem(LAST_PLAYER) ?? 'null')) as Partial<Player>;
    return typeof id === 'string' && typeof name === 'string' ? { id, name } : null;
  } catch {
    return null;
  }
}

/** Makes somebody the player, with the newer of the online progress and the copy in this browser. */
function adopt(player: Player | null, save: string | null): void {
  sync.drop();
  const local = loadSave(player?.id ?? null);
  const online = save === null ? null : readSave(save, navigator.language);
  const newer = online && online.savedAt >= local.savedAt ? online : local;
  const signed = player ? { driverName: player.name, driverId: newer.profile.driverId || crypto.randomUUID() } : {};
  const profile = playable({ ...newer.profile, ...signed }, player === null);
  set({ player, profile, levelUp: null });
  try {
    if (player) localStorage.setItem(LAST_PLAYER, JSON.stringify(player));
    else localStorage.removeItem(LAST_PLAYER);
  } catch {
    // Private windows may refuse storage.
  }
  updateProfile({});
}

/** Starts loading the chosen car and the animals of the chosen stage. */
function preload(profile: Profile): void {
  const { model } = carById(profile.car);
  if (model) void loadModel(model);
  const { biome } = stageById(profile.stage);
  for (const species of CROSSING[biome]) void loadModel(`${species}.glb`);
}

export class Game {
  session: Session | null = null;
  readonly music = new MusicPlayer();
  private readonly stepper = new FixedStepper(PHYSICS_DT);
  private readonly input = new InputManager((action) => this.act(action));
  private readonly rig = new CameraRig({ heightAt: (x, z) => this.session?.stage.floorAt(x, z) ?? 0 });
  private readonly audio = new GameAudio();
  private readonly voice = new CoDriverVoice();
  private chatter = new Chatter();
  /** What the co-driver has already praised or complained about. */
  private heard = { drifts: 0, air: 0, spinning: false };
  private marshal: Marshal | null = null;
  private readonly startGate = new Gantry('RETRY', true);
  private readonly finishGate = new Gantry('FINISH', false);
  private garageCar: CarModel | null = null;
  private garageFor = '';
  private workDone: readonly JobId[] = [];
  private stale = false;
  private event: GameEvent = FREE;
  private plan: RunPlan | null = null;
  private ghost: GhostCar | null = null;
  /** Comparison with the ghost, and the time to beat. */
  private rival: { readonly gap: GhostGap; readonly time: number; readonly trace: GapTrace } | null = null;
  private party: PodiumParty | null = null;
  /** The run that can be watched again. */
  private lastRun: { readonly tape: Tape; readonly plan: RunPlan; readonly phase: 'finished' | 'retired' } | null = null;
  private director: Director | null = null;
  private photoDue = false;
  /** Free camera of the replay: angles around the car and distance. */
  private readonly orbit = { yaw: 2.6, pitch: 0.18, distance: 6.5 };
  private building = false;
  private drive: DriveInput = IDLE;
  private lastTime = 0;
  private hudTimer = 0;
  private overturnedFor = 0;
  private frames = 0;
  private fpsTimer = 0;
  /** Arcade as soon as any part of the run was driven with its help. */
  private runMode: DrivingMode = 'arcade';
  private jolt = 0;
  private clock = 0;
  private noticeFor = 0;
  private newsFor = 0;
  /** Set during a lesson of the rally school. */
  private trainer: Trainer | null = null;
  private lessonOver = 0;
  private splitFor = 0;
  private lights = false;
  private wipersOn = false;
  /** The weather last seen, to notice when it turns. */
  private sky: WeatherId = 'sun';
  private glass = new Windscreen();
  /** Seconds since a wheel last touched the ground. */
  private airborne = 0;
  private mud = 0;
  private dirt = 0;
  private wasWet = false;
  private dragged = 0;
  private readonly eye = new Vector3();
  private readonly look = new Vector3();
  private readonly turn = new Quaternion();

  private constructor(private readonly view: SceneRenderer) {
    window.addEventListener('blur', () => {
      // The others do not wait.
      if (this.event.kind !== 'online') this.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => this.unlockSound());
    let pressed = { x: 0, y: 0 };
    window.addEventListener('pointerdown', (e) => (pressed = { x: e.clientX, y: e.clientY }));
    window.addEventListener('click', (e) => {
      // A click on the car opens a door. A drag turns it, and buttons do their own work.
      if (get().phase !== 'garage' || get().panel || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 6) return;
      if (e.target instanceof Element && e.target.closest('button, input, label, a, aside, nav, section, header')) return;
      const id = this.view.studio.pick((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
      if (id) this.toggleOpening(id);
    });
    window.addEventListener('pointermove', (e) => {
      const { phase } = get();
      if ((phase === 'running' || phase === 'countdown') && (e.buttons === 1 || e.buttons === 2) && !(e.target instanceof HTMLInputElement)) {
        this.rig.glance(e.movementX * 0.005, -e.movementY * 0.004);
        return;
      }
      if (e.buttons !== 1 || e.target instanceof HTMLInputElement) return;
      if (phase === 'garage') this.dragged += e.movementX * 0.008;
      if (phase === 'replay') {
        this.orbit.yaw -= e.movementX * 0.006;
        this.orbit.pitch = Math.min(1.35, Math.max(-0.05, this.orbit.pitch + e.movementY * 0.004));
      }
    });
    for (const type of ['pointerup', 'pointercancel', 'blur'] as const) window.addEventListener(type, () => this.rig.release());
    // The right button turns the view too, so it must not open a menu while driving.
    window.addEventListener('contextmenu', (e) => {
      if (get().phase === 'running' || get().phase === 'countdown') e.preventDefault();
    });
    window.addEventListener('wheel', (e) => {
      if (get().phase === 'replay') this.orbit.distance = Math.min(30, Math.max(2.6, this.orbit.distance * Math.exp(e.deltaY * 0.001)));
    }, { passive: true });
  }

  static async start(container: HTMLElement): Promise<Game> {
    // `?renderer=webgl` forces the fallback, for checking it on a WebGPU machine.
    const forceWebGL = new URLSearchParams(window.location.search).get('renderer') === 'webgl';
    const view = new SceneRenderer(container, forceWebGL);
    // Ask for everything at once: each of these would otherwise wait for the one before.
    void loadModel('marshal.glb');
    const known = whoAmI();
    const booting = Promise.all([view.init(get().profile.quality), initPhysics(), loadModel('driver.glb')]);
    // Without a connection, the player who was here last goes on with the copy in this browser.
    const found = await known;
    const last = found === null ? recallPlayer() : null;
    if (found && found !== 'nobody') adopt(found.player, found.save);
    else if (last) adopt(last, null);
    else set({ gate: true });
    // Without an account, the first screen shows one of the stages that can be driven.
    const { player } = get();
    updateProfile(openingScene(get().profile, Math.random, (s) => lockOnStage(get().profile, player === null, s) === null));
    const { profile } = get();
    preload(profile);
    const [backend] = await booting;
    const game = new Game(view);
    set({ backend });
    view.setQuality(profile.quality);
    game.applyProfile(profile);
    // What has not been sent yet goes out when the page is left.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void sync.flush(true);
    });
    game.marshal = new Marshal(await loadModel('marshal.glb'));
    view.add(game.marshal.root);
    view.add(game.startGate.root);
    view.add(game.finishGate.root);
    const invitation = duelIn(window.location.href);
    if (invitation) {
      void fetchDuel(invitation).then((duel) => set({ duel: duel ?? 'gone' }));
      window.history.replaceState(null, '', window.location.pathname);
    }
    await game.build();
    set({ phase: 'intro' });
    const watchdog = new Watchdog((cause) => game.stop(cause));
    view.onLost((cause) => game.stop(cause));
    view.loop((time) => watchdog.run(() => game.frame(time / 1000)));
    window.setTimeout(() => {
      if (get().phase === 'intro') set({ phase: 'menu' });
    }, 3200);
    return game;
  }

  // --- Accounts ---

  /** Goes past the first screen: with an account and its online progress, or without. */
  async enter(player: Player | null, save: string | null): Promise<void> {
    if (this.building) return;
    this.unlockSound();
    const { phase, profile: { stage, weather, car } } = get();
    adopt(player, save);
    const { profile } = get();
    this.applyProfile(profile);
    this.view.setQuality(profile.quality);
    this.event = FREE;
    // The garage would show the car of the player before.
    this.garageFor = '';
    set({ gate: false, panel: null, inRun: false });
    if (phase !== 'menu' || profile.stage !== stage || profile.weather !== weather || profile.car !== car) await this.build();
    this.stale = true;
    set({ phase: 'menu' });
  }

  /** Back to the first screen. The progress stays in the account. */
  async signOut(deleted = false): Promise<void> {
    const { player } = get();
    await this.crew.leave();
    set({ social: null });
    if (deleted) {
      sync.drop();
      if (player) forgetSave(player.id);
    } else {
      await sync.flush();
      await logout();
    }
    await this.enter(null, null);
    set({ gate: true });
  }

  // --- Friends and lobbies ---

  readonly crew = new Party((lobby) => this.lobbyChanged(lobby), (from, data) => {
    const field = this.session?.rivals;
    if (field instanceof RemoteField) field.receive(from, data);
  });
  /** The last race of the lobby that this player has taken part in. */
  private raced = '';
  /** Seconds of the shared countdown already shown, and of lost driving time already added. */
  private counted = 0;
  private forgiven = 0;
  private sayIn = 0;

  /** Reads or changes the list of friends. */
  async friends(change?: Parameters<typeof friends>[0]): Promise<SocialError | null> {
    if (!get().player) return null;
    const answer = await friends(change);
    if (typeof answer === 'string') return answer;
    set({ social: answer });
    return null;
  }

  createLobby(): Promise<SocialError | null> {
    const { stage, weather, mode, car } = get().profile;
    const known = stage !== OPEN_WORLD.id && !stage.startsWith(CUSTOM);
    return this.crew.create(car, { stage: known ? stage : 'mulini', weather: weather === 'random' ? 'sun' : weather, mode: 'together', driving: mode });
  }

  joinLobby(code: string): Promise<SocialError | null> {
    return this.crew.join(code.trim().toUpperCase(), get().profile.car);
  }

  changeRace(change: Partial<RaceSetup>): void {
    const { lobby } = get();
    if (lobby) void this.crew.act({ action: 'setup', setup: { ...lobby.setup, ...change } });
  }

  private lobbyChanged(lobby: Lobby | null): void {
    set({ lobby });
    const start = lobby?.start;
    if (!lobby || !start) return;
    const { me, setup, members } = lobby;
    const key = `${lobby.code} ${String(start.round)}`;
    if (this.raced === key || this.building || !start.runners.includes(me) || members.find((m) => m.id === me)?.result?.round === start.round) return;
    this.raced = key;
    const runners = start.runners.map((id) => members.find((m) => m.id === id) ?? { id, name: '?', car: 'yfour' });
    void this.race({ round: start.round, luck: start.luck, setup, me, runners });
  }

  private async race(race: OnlineRace): Promise<void> {
    this.crew.hurry('loading');
    this.counted = this.forgiven = 0;
    // Whatever was on the screen makes way for the race.
    this.stale = true;
    set({ waiting: true });
    await this.play({ kind: 'online', race });
    await this.crew.act({ action: 'loaded', round: race.round });
  }

  /** Seconds since the go signal of the live race. Negative before it, and far from it while nobody knows when it is. */
  private readonly raceClock = (): number => {
    const { lobby } = get();
    return lobby?.go && this.event.kind === 'online' && lobby.start?.round === this.event.race.round ? (this.crew.now - lobby.go) / 1000 : -60;
  };

  /** Tells the others where this car is, and keeps its clock level with theirs. */
  private keepInTouch(session: Session, phase: string, elapsed: number): void {
    if (!(session.rivals instanceof RemoteField)) return;
    const clock = this.raceClock();
    if (phase === 'running') {
      this.crew.hurry('road');
      // Pauses and slow computers stop the game, not the race.
      const lost = clock - session.driven - this.forgiven;
      if (lost > 0.25) {
        session.time += lost;
        this.forgiven += lost;
      }
    } else if (phase === 'finished' || phase === 'retired') this.crew.hurry('lobby');
    this.sayIn -= elapsed;
    if (this.sayIn > 0 || !['countdown', 'running', 'finished', 'retired'].includes(phase)) return;
    this.sayIn = 0.05;
    const { body } = session.vehicle;
    this.crew.broadcast(packPose({ clock, index: session.index, position: body.translation(), rotation: body.rotation(), velocity: body.linvel(), spin: body.angvel().y }));
  }

  /** Gives up the live race, if one is under way. */
  private quitRace(): void {
    if (this.event.kind === 'online' && ['countdown', 'running', 'paused'].includes(get().phase)) void this.crew.act({ action: 'result', round: this.event.race.round, time: null });
    this.crew.hurry('lobby');
    set({ waiting: false });
  }

  // --- Commands from the interface ---

  /** Starts a run from the start line, or resumes nothing: always a fresh countdown. */
  async play(event: GameEvent = this.event): Promise<void> {
    // A live race starts once, for everybody.
    if (this.building || get().gate || (event.kind === 'online' && event === this.event)) return;
    this.unlockSound();
    if (event !== this.event) this.stale = true;
    this.event = event;
    if (event.kind === 'cup' && !this.enterStage()) return;
    if (event.kind === 'knockout' && !this.enterHeat()) return;
    if (this.stale || event.kind === 'cup' || event.kind === 'knockout' || get().phase !== 'menu') await this.build();
    this.view.setQuality(get().profile.quality);
    this.runMode = this.plan?.mode ?? get().profile.mode;
    // In a live race the others are company enough.
    if (event.kind !== 'online') this.callGhost();
    const { stage, myStages } = get().profile;
    if (event.kind === 'free' && isCustom(stage)) {
      const code = stage.slice(CUSTOM.length);
      updateProfile({ myStages: [code, ...myStages.filter((c) => c !== code)].slice(0, 8) });
    }
    this.mayJump = this.plan?.start !== undefined;
    set({ phase: 'countdown', panel: null, inRun: true, count: null, time: 0, record: false, notice: null, splits: [], split: null, event, payout: null, lost: null, canReplay: false, style: 0, trick: null, near: null, pass: null, place: null, holding: this.mayJump, lesson: this.trainer?.view ?? null, lessonNews: null, levelUp: null });
    if (this.session) this.rig.snap(this.session.target);
    this.chatter = new Chatter();
    this.heard = { drifts: 0, air: 0, spinning: false };
    this.voice.pressure = 0;
  }

  openGarage(tab: GarageTab): void {
    this.voice.stop();
    set({ phase: 'garage', tab, panel: null });
    void this.showGarageCar();
  }

  startCup(id: string, seed: number, level: LevelId): void {
    updateProfile({ cup: newCup(id, get().profile.car, seed, level) });
  }

  startKnockout(level: LevelId): void {
    updateProfile({ knockout: newKnockout(get().profile.car, 1 + Math.floor(Math.random() * 1e6), level) });
  }

  leaveKnockout(): void {
    updateProfile({ knockout: null });
    if (this.event.kind === 'knockout') this.event = FREE;
  }

  leaveCup(): void {
    updateProfile({ cup: null });
    void this.showGarageCar();
    if (this.event.kind === 'cup') this.event = FREE;
  }

  /** Mends the chosen parts and sends the car to the next stage. */
  service(jobs: readonly JobId[]): void {
    const { cup } = get().profile;
    if (cup && !cup.serviced) updateProfile({ cup: repair(cup, jobs) });
    this.workDone = [];
    void this.showGarageCar();
  }

  toggleOpening(id: Opening): void {
    const open = this.garageCar?.toggle(id) ?? false;
    const { parked } = get();
    set({ parked: { ...parked, open: open ? [...parked.open.filter((o) => o !== id), id] : parked.open.filter((o) => o !== id) } });
  }

  toggleParkedLights(): void {
    const { parked } = get();
    this.view.studio.lights = !parked.lights;
    set({ parked: { ...parked, lights: !parked.lights } });
  }

  /** Shows the car in the service park with these jobs finished. */
  showWork(done: readonly JobId[]): void {
    this.workDone = done;
    void this.showGarageCar();
  }

  buy(upgrade: UpgradeId): void {
    const { profile } = get();
    const after = buyUpgrade(profile, profile.car, upgrade);
    if (!after) return;
    updateProfile(after);
    this.stale = true;
  }

  buyLamps(): void {
    const { profile } = get();
    const after = buyLamps(profile, profile.car);
    if (!after) return;
    updateProfile(after);
    this.garageCar?.apply(after.setups[profile.car]);
    this.stale = true;
  }

  /** Counts a start of the next cup stage. False when there is nothing left to drive. */
  private enterStage(): boolean {
    const { cup } = get().profile;
    if (!cup || isOver(cup) || !cup.serviced) {
      this.showCareer();
      return false;
    }
    const after = startStage(cup);
    updateProfile({ cup: after });
    if (after.next === cup.next) return true;
    // No retries left: the stage counts as a retirement.
    if (isOver(after)) this.closeCup();
    this.showCareer();
    return false;
  }

  /** Counts a start of the next heat. False when there is none left to drive. */
  private enterHeat(): boolean {
    const { knockout } = get().profile;
    if (knockout && !outcome(knockout)) {
      const after = startHeat(knockout);
      updateProfile({ knockout: after });
      if (!after.out) return true;
      this.closeKnockout();
    }
    this.showCareer();
    return false;
  }

  /** Pays the prize when the knock-out is over for the player. */
  private closeKnockout(): { prize: number; place: number } | null {
    const { knockout, credits, trophies } = get().profile;
    const end = knockout && outcome(knockout);
    if (!end) return null;
    updateProfile({ credits: credits + end.prize, trophies: { ...trophies, arena: Math.min(end.place, trophies.arena ?? Infinity) } });
    return end;
  }

  private showCareer(): void {
    set({ inRun: false });
    this.stale = true;
    this.event = FREE;
    this.openGarage('career');
  }

  /** Pays the prize of a cup that has ended. */
  private closeCup(): { prize: number; place: number } | null {
    const { cup, credits, trophies } = get().profile;
    const rules = cup && cupById(cup.id);
    if (!cup || !rules) return null;
    const place = standings(cup).findIndex((r) => r.me) + 1;
    const prize = prizeOf(rules, place, cup.level);
    updateProfile({ credits: credits + prize, trophies: { ...trophies, [cup.id]: Math.min(place, trophies[cup.id] ?? Infinity) } });
    return { prize, place };
  }

  /** Prize giving for a cup that has just ended, on the steps in the finish camp. */
  async celebrate(): Promise<void> {
    const model = await loadModel('driver.glb');
    const podium = this.session?.stage.roadside.podium();
    if (!podium || get().payout?.place == null || this.party) return;
    this.party = new PodiumParty(model);
    this.party.root.position.set(podium.x, podium.y, podium.z);
    this.party.root.rotation.y = podium.yaw;
    this.view.add(this.party.root);
    this.clock = 0;
    set({ phase: 'podium' });
  }

  endCeremony(): void {
    this.clearParty();
    void this.play();
  }

  private clearParty(): void {
    if (!this.party) return;
    this.view.remove(this.party.root);
    this.party.dispose();
    this.party = null;
  }

  private podiumCamera({ stage }: Session, party: PodiumParty): void {
    const { position: at, rotation } = party.root;
    const a = rotation.y + Math.sin(this.clock * 0.22) * 0.42;
    const far = 6.4 + 2.6 * Math.exp(-this.clock * 0.5);
    this.eye.set(at.x + Math.sin(a) * far, at.y + 3.3, at.z + Math.cos(a) * far);
    this.eye.y = Math.max(this.eye.y, stage.heightAt(this.eye.x, this.eye.z) + 2);
    this.look.copy(at).setY(at.y + 1.5);
    this.rig.view = 'chase';
    this.rig.frame(this.eye, this.look, 46);
  }

  // --- Replay ---

  async watchReplay(): Promise<void> {
    const { lastRun } = this;
    if (!lastRun || this.building) return;
    this.unlockSound();
    this.event = lastRun.plan.event;
    await this.build(lastRun);
    const { session } = this;
    if (!session) return;
    this.director = new Director(session.stage);
    this.startGate.signal(0, true);
    set({ phase: 'replay', panel: null, replay: { time: 0, length: lastRun.tape.length, camera: 'auto', rate: 1 } });
  }

  setReplay(change: { camera?: ReplayCamera; rate?: number }): void {
    const { replay } = get();
    if (replay) set({ replay: { ...replay, ...change } });
  }

  /** Back to the results. */
  leaveReplay(): void {
    if (get().phase === 'replay') set({ phase: this.lastRun?.phase ?? 'finished', replay: null });
  }

  /** Saves the next picture without the interface. */
  takePhoto(): void {
    this.photoDue = true;
  }

  private replayCamera(session: Session, elapsed: number): void {
    const { director, rig } = this;
    const { replay } = get();
    if (!director || !replay) return;
    const { target } = session;
    const kind = replay.camera === 'auto' ? director.shotAt(session.index).kind : replay.camera;
    if (kind === 'onboard') {
      if (rig.view !== 'hood') {
        rig.view = 'hood';
        rig.snap(target);
      }
      rig.update(elapsed, target);
      return;
    }
    rig.view = 'chase';
    if (kind === 'free') {
      const { yaw, pitch, distance } = this.orbit;
      this.look.copy(target.position).setY(target.position.y + 0.25);
      this.eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(this.look);
      this.eye.y = Math.max(this.eye.y, session.stage.heightAt(this.eye.x, this.eye.z) + 0.25);
      rig.frame(this.eye, this.look, 40);
      return;
    }
    const { position, at, fov } = director.view(kind, session.index, target, this.clock);
    rig.frame(position, at, fov);
  }

  /** Puts a recorded run on the road: the player's own best, or the fastest one online. */
  private callGhost(): void {
    this.dismissGhost();
    const { plan, session } = this;
    const { ghost } = get().profile;
    if (!plan || !session || plan.spec.endless || plan.event.kind === 'school' || plan.event.kind === 'knockout' || (ghost === 'off' && plan.event.kind !== 'duel')) return;
    void (async () => {
      const daily = plan.event.kind === 'daily' ? plan.event.date : undefined;
      const duel = plan.event.kind === 'duel' ? plan.event.duel : null;
      const leader = duel ? { ...duel, data: duel.ghost } : ghost === 'leader' ? await fetchLeader({ stage: plan.spec.id, weather: plan.weather, mode: this.runMode, daily }) : null;
      const sent = leader ? decodeGhost(leader.data) : null;
      const own = sent ? null : await loadGhost(plan.key);
      const frames = sent ?? own?.frames;
      if (!frames) return;
      const spec = carById((sent ? leader?.car : own?.car) as CarId);
      const model = spec.model ? await loadModel(spec.model.replace('.glb', '_parked.glb')) : null;
      // The run may have ended while this was loading.
      if (this.session !== session || this.ghost) return;
      this.ghost = new GhostCar(model, new GhostTrack(frames));
      this.view.add(this.ghost.root);
      const { stage } = session;
      this.rival = { gap: new GhostGap(frames, (x, z) => stage.road(x, z), stage.start), time: (sent ? leader?.time : own?.time) ?? 0, trace: new GapTrace(stage.start) };
      set({ ghostOf: sent ? (leader?.name ?? '') : '' });
    })();
  }

  private dismissGhost(): void {
    if (this.ghost) this.view.remove(this.ghost.root);
    this.ghost = this.rival = null;
    set({ ghostOf: null, ghostGap: null });
  }

  /** Back to wherever the garage was opened from. */
  closeGarage(): void {
    if (get().inRun) {
      if (this.stale) void this.play();
      else set({ phase: 'paused' });
      return;
    }
    this.event = FREE;
    if (this.stale) void this.build().then(() => set({ phase: 'menu' }));
    else set({ phase: 'menu' });
  }

  async leaveRun(): Promise<void> {
    this.quitRace();
    set({ inRun: false, panel: null });
    this.event = FREE;
    await this.build();
    set({ phase: 'menu' });
  }

  resume(): void {
    if (get().phase === 'paused') set({ phase: this.session?.countdown.released ? 'running' : 'countdown', panel: null });
  }

  openPanel(panel: Panel): void {
    this.pause();
    set({ panel });
  }

  chooseCar(car: CarId): void {
    const { profile, player } = get();
    if (car === profile.car || lockOnCar(profile, player === null, car) !== null) return;
    updateProfile({ car });
    if (get().lobby) void this.crew.act({ action: 'car', car });
    this.stale = true;
    void this.showGarageCar();
  }

  changeSetup(change: Partial<CarSetup>): void {
    const { profile } = get();
    const setup = fitted({ ...profile.setups[profile.car], ...change }, profile.owned[profile.car], profile.lamps.includes(profile.car));
    updateProfile({ setups: { ...profile.setups, [profile.car]: setup } });
    this.garageCar?.apply(setup);
    this.stale = true;
  }

  /** Changing track or conditions during a run starts again from the line. */
  chooseStage(stage: string, weather: Profile['weather']): void {
    const { profile, inRun, player } = get();
    if ((stage === profile.stage && weather === profile.weather) || lockOnStage(profile, player === null, stage) !== null) return;
    updateProfile({ stage, weather });
    this.stale = true;
    if (inRun) void this.play(FREE);
  }

  /** Tyres are fitted on the line, so a run under way starts again. */
  chooseTyres(compound: Compound): void {
    if (get().profile.compound === compound) return;
    updateProfile({ compound });
    this.stale = true;
    if (get().inRun && this.event.kind === 'free') void this.play(FREE);
  }

  setChanging(changing: boolean): void {
    updateProfile({ changing });
    this.stale = true;
    if (get().inRun && this.event.kind === 'free') void this.play(FREE);
  }

  /** Changes a stage of the player's own. The run starts only when they press play. */
  editStage(code: string): void {
    updateProfile({ stage: CUSTOM + code, weather: stageById(CUSTOM + code).weather });
    this.stale = true;
  }

  changeSettings(change: Partial<Profile>): void {
    updateProfile(change);
    this.applyProfile(get().profile);
    if (change.quality) this.view.setQuality(change.quality);
  }

  /** Waits for a key and assigns it. Escape cancels. */
  captureKey(id: BindingId, slot: number, done: () => void): void {
    this.input.capture = (code) => {
      this.input.capture = null;
      if (code !== 'Escape' && code !== 'Enter') this.changeSettings({ bindings: rebind(get().profile.bindings, id, slot, code) });
      done();
    };
  }

  cancelCapture(): void {
    this.input.capture = null;
  }

  resetBindings(): void {
    this.changeSettings({ bindings: DEFAULT_BINDINGS });
  }

  act(action: Action): void {
    const { phase, panel, profile } = get();
    if (phase === 'intro') {
      set({ phase: 'menu' });
      return;
    }
    if (action === 'musicToggle') return this.music.toggle();
    if (action === 'musicNext' || action === 'musicPrevious') return void this.music.skip(action === 'musicNext' ? 1 : -1);
    if (action === 'pause') {
      if (panel) set({ panel: null });
      else if (phase === 'running' || phase === 'countdown') this.pause();
      else if (phase === 'paused') this.resume();
      else if (phase === 'garage') this.closeGarage();
      else if (phase === 'replay') this.leaveReplay();
      else if (phase === 'finished' || phase === 'retired') void this.leaveRun();
      return;
    }
    if (action === 'confirm') {
      if (panel) return;
      if (phase === 'paused') this.resume();
      else if (phase === 'menu') void this.play(FREE);
      else if (this.event.kind === 'online') this.openGarage('friends');
      else if (phase === 'finished' || phase === 'retired') void this.play();
      return;
    }
    if (phase !== 'running' && phase !== 'countdown') return;
    const { session } = this;
    if (!session) return;
    switch (action) {
      case 'camera':
        this.rig.cycle();
        this.rig.snap(session.target);
        updateProfile({ view: this.rig.view });
        break;
      case 'mode':
        if (this.plan?.mode) break;
        this.changeSettings({ mode: profile.mode === 'arcade' ? 'simcade' : 'arcade' });
        break;
      case 'gearbox':
        this.changeSettings({ automatic: !profile.automatic });
        break;
      case 'wipers':
        this.wipersOn = !this.wipersOn;
        break;
      case 'lights':
        this.lights = !this.lights;
        break;
      case 'voice':
        this.changeSettings({ voice: !profile.voice });
        this.notify(profile.voice ? 'voiceOff' : 'voiceOn');
        break;
      case 'restart':
        void this.play();
        break;
      case 'reset':
        if (phase === 'running') this.recover();
        break;
      case 'shiftUp':
      case 'shiftDown':
        if (phase !== 'running') break;
        // Asking for a gear means the driver wants to be in charge of them.
        if (session.vehicle.automatic) this.changeSettings({ automatic: false });
        session.vehicle.drivetrain.requestShift(action === 'shiftUp' ? 1 : -1, session.vehicle.speed);
    }
  }

  // --- Runs ---

  /** Browsers only allow sound after a click or key press. */
  private unlockSound(): void {
    this.audio.unlock();
    const { running } = this.audio;
    if (!running) return;
    this.voice.attach(running);
    void this.voice.load(get().profile.language);
  }

  private remark(remark: Remark): void {
    const { language } = get().profile;
    this.voice.say(this.chatter.pick(remarkLines(remark, language)), language);
  }

  /** The co-driver comments on the drive whenever the notes leave time for it. */
  private chat(session: Session, elapsed: number): void {
    const { style, vehicle, stage, index } = session;
    this.voice.pressure = Math.min(1, vehicle.speed / 38);
    if (this.trainer) return;
    const spinning = Math.abs(vehicle.slideAngle) > 1.25 && vehicle.speed > 3;
    if (spinning && !this.heard.spinning) this.chatter.hear('spin');
    if (style.longestAir > Math.max(0.85, this.heard.air)) this.chatter.hear('jump');
    if (style.drifts > this.heard.drifts && style.lastDrift > 220) this.chatter.hear('drift');
    this.heard = { drifts: style.drifts, air: Math.max(this.heard.air, style.longestAir), spinning };
    if (this.rival && Number.isFinite(stage.finish)) {
      const left = stage.finish - index;
      const gap = this.rival.gap.at(index, session.time);
      if (left < 450 && left > 120 && gap !== null && gap < -0.3) this.chatter.hear('record');
    }
    const said = this.chatter.update(elapsed, !this.voice.speaking && session.quiet > 2.6);
    if (said) this.remark(said);
  }

  private applyProfile(p: Profile): void {
    this.input.setBindings(p.bindings);
    this.audio.setVolume(p.volume);
    this.voice.enabled = p.voice;
    void this.voice.load(p.language);
    this.voice.volume = Math.min(1, p.volume * 1.4);
    this.rig.view = p.view;
    if (this.session) {
      const mode = this.plan?.mode ?? p.mode;
      this.session.vehicle.mode = mode;
      if (mode === 'arcade') this.runMode = 'arcade';
      this.session.vehicle.automatic = p.automatic;
    }
  }

  /** Tells the player that the game cannot go on, instead of leaving a still picture. */
  private stop(cause: unknown): void {
    console.error(cause);
    this.voice.stop();
    this.audio.hush();
    set({ phase: 'error', panel: null, error: cause instanceof Error ? cause.message : String(cause) });
  }

  /** Prepares the start line for the chosen car, track, and conditions. */
  private async build(again: { readonly tape: Tape; readonly plan: RunPlan } | null = null): Promise<void> {
    this.building = true;
    try {
      await this.prepare(again);
    } catch (cause) {
      this.stop(cause);
      throw cause;
    } finally {
      this.building = false;
    }
  }

  private async prepare(again: { readonly tape: Tape; readonly plan: RunPlan } | null): Promise<void> {
    const before = get().phase;
    if (before !== 'loading') set({ phase: 'loading' });
    // Let the browser draw the loading screen first.
    await new Promise((r) => setTimeout(r, 40));
    const { profile } = get();
    const plan = again?.plan ?? planRun(this.event, profile, Math.random, get().outlook);
    const { spec, weather, setup } = plan;
    const open = spec.endless === true;
    const species = [...new Set(CROSSING[spec.biome])];
    const herd = new Map(await Promise.all(species.map(async (s) => [s, await loadModel(`${s}.glb`)] as const)));
    const car = await this.createCar(plan.car, setup);
    const rivals = plan.rivals ? { plans: plan.rivals, views: await this.rivalCars(plan) } : undefined;
    const online = plan.online ? { ...plan.online, views: await this.playerCars(plan.online), clock: this.raceClock } : undefined;
    this.plan = plan;
    this.dismissGhost();
    this.session?.dispose();
    this.session = new Session(new Stage(spec, weather === 'snow', plan.luck), car, setup, weather, this.view, {
      crash: (strength) => this.crashed(strength),
      damage: (events) => this.damaged(events),
    }, herd, { damage: plan.damage, replay: again?.tape, rivals, online, change: plan.change, compound: plan.compound, start: again ? undefined : plan.start, fragility: plan.event.kind === 'school' ? SCHOOL_DAMAGE : spec.arena || plan.online?.solid ? ARENA_DAMAGE : 1 });
    const lesson = again ? undefined : LESSONS.find((l) => plan.event.kind === 'school' && l.id === plan.event.lesson);
    this.trainer = lesson ? new Trainer(lesson, this.session.stage.route.notes) : null;
    this.lessonOver = 0;
    this.applyProfile(profile);
    this.rig.eye.set(...car.spec.eye);
    car.roadbook.open(this.session.stage);
    // Switched on before the start: doing it at the mouth of a tunnel would make the picture stop for a moment.
    this.lights = weather === 'night' || weather === 'fog' || weather === 'rain' || spec.features.includes('tunnel');
    this.wipersOn = weather === 'rain' || weather === 'snow';
    this.sky = weather;
    this.glass = new Windscreen();
    // The car has been waiting outside.
    this.glass.snow = weather === 'snow' ? 0.35 : 0;
    this.mud = this.dirt = this.jolt = this.overturnedFor = 0;
    this.drive = IDLE;
    this.placeGates(this.session);
    this.view.warmUp(this.session.target.position, species.map((s) => new Beast(s, herd.get(s) ?? null).root));
    // The graphics card is still busy with it. The loading screen stays until that is over.
    await new Promise((r) => setTimeout(r, 60));
    this.stale = false;
    if (again) {
      set({ weather, notice: null });
      return;
    }
    this.lastRun = null;
    set({
      weather, time: 0, distance: 0, length: open ? Infinity : spec.length, count: null, notice: null, record: false,
      splits: [], split: null, toGate: 0, gates: this.session.stage.gates,
      health: healthOf(this.session.damage), notes: [], map: drawMap(this.session),
    });
  }

  /** Every rival drives a different car from the player's. */
  private rivalCars(plan: RunPlan): Promise<RivalCarView[]> {
    const others = CARS.filter((c) => c.id !== plan.car);
    return Promise.all((plan.rivals ?? []).map(async (_, i) => {
      const model = others[(i + (plan.spec.arena ? plan.luck : 0)) % others.length]?.model;
      return new RivalCarView(model ? await loadModel(model.replace('.glb', '_parked.glb')) : null);
    }));
  }

  /** The cars of the other players in a live race. */
  private playerCars({ solid, others }: NonNullable<RunPlan['online']>): Promise<RivalCarView[]> {
    return Promise.all(others.map(async ({ name, car }) => {
      const model = CARS.find((c) => c.id === car)?.model ?? CARS[0]?.model;
      const view = new RivalCarView(model ? await loadModel(model.replace('.glb', '_parked.glb')) : null);
      if (!solid) view.turnToGlass();
      view.setName(name);
      return view;
    }));
  }

  private async createCar(id: CarId, setup: CarSetup): Promise<CarModel> {
    const spec = carById(id);
    const [model, person, arms] = await Promise.all([spec.model ? loadModel(spec.model) : null, loadModel('driver.glb'), loadModel('arms.glb')]);
    const car = new CarModel(spec, model, person, this.view.noise);
    car.addArms(arms);
    if (!car.ready && !get().missing.includes(spec.id)) set({ missing: [...get().missing, spec.id] });
    car.apply(setup);
    return car;
  }

  private placeGates({ stage }: Session): void {
    const put = (gate: Gantry, index: number): void => {
      const p = stage.poseAt(index);
      gate.root.position.set(p.x, stage.heightAt(p.x, p.z), p.z);
      gate.root.rotation.y = p.heading;
      const { route } = stage;
      const wide = stage.spec.arena ? ARENA_GATE : 1;
      gate.root.scale.x = wide;
      gate.fit(route.half(index) / wide, -Math.atan2(route.y(index + 1) - route.y(index - 1), 2));
    };
    put(this.startGate, stage.start + 11);
    this.startGate.signal(0, false);
    this.finishGate.root.visible = Number.isFinite(stage.finish);
    if (this.finishGate.root.visible) put(this.finishGate, stage.finish);
  }

  private pause(): void {
    const { phase } = get();
    if (phase !== 'running' && phase !== 'countdown') return;
    this.voice.stop();
    // A hidden page draws no frames, so the music would stay low.
    this.music.update(2, false);
    set({ phase: 'paused' });
  }

  private recover(at?: number, why: Notice = 'penalty'): void {
    const { session } = this;
    if (!session) return;
    session.recover(at);
    if (!this.trainer) session.time += RESET_PENALTY;
    this.trainer?.moved(session.index);
    this.rig.snap(session.target);
    this.overturnedFor = 0;
    if (!this.trainer) this.notify(why);
    this.chatter.hear('tow');
  }

  private judge(session: Session): void {
    for (const event of session.followCourse()) {
      if (event.kind === 'split') {
        const { profile, splits } = get();
        const best = profile.bestSplits[this.plan?.key ?? '']?.[event.number];
        if (best !== undefined && Math.abs(session.time - best) > 0.3) this.chatter.hear(session.time < best ? 'ahead' : 'behind');
        const split = { number: event.number, time: session.time, gap: best === undefined ? null : session.time - best };
        this.splitFor = SPLIT_SHOWN;
        this.audio.beep(true);
        set({ split, splits: [...splits, split] });
      } else if (event.kind === 'cut') {
        session.time += RESET_PENALTY;
        this.notify('cut');
        this.chatter.hear('wide');
      } else if (event.kind === 'back') this.recover(event.index, 'back');
    }
  }

  private notify(notice: Notice): void {
    this.noticeFor = 4;
    set({ notice });
  }

  private crashed(strength: number): void {
    this.trainer?.crashed();
    this.audio.crash(strength);
    this.rig.jolt(strength);
    LENS.shock.value = Math.min(1, LENS.shock.value + strength / 13);
    this.jolt = Math.max(this.jolt, strength / 3);
    if (strength > 5) this.chatter.hear('crash');
  }

  private damaged(events: readonly DamageEvent[]): void {
    const { session } = this;
    if (!session) return;
    set({ health: healthOf(session.damage) });
    if (get().phase === 'replay') return;
    const boiled = session.damage.radiator >= 0.35 && session.heat.level > 0.9;
    if (events.includes('engine')) this.chatter.hear(boiled ? 'boiled' : 'engine');
    else if (events.includes('wheelLost')) this.chatter.hear('wheel');
    else for (const e of ['puncture', 'radiator', 'lights'] as const) if (events.includes(e)) this.chatter.hear(e);
    if (events.includes('engine')) this.notify(boiled ? 'boiled' : 'engine');
    else if (events.includes('wheelLost')) this.notify('wheel');
    else if (events.includes('puncture')) this.notify('puncture');
    else if (events.includes('radiator')) this.notify('radiator');
    else if (events.includes('lights')) this.notify('lights');
  }

  private end(phase: 'finished' | 'retired'): void {
    const { session, plan } = this;
    if (!session || !plan) return;
    const { profile } = get();
    const { spec, weather, event } = plan;
    const open = spec.endless === true;
    const { key } = plan;
    const best = profile.bests[key];
    const score = open ? session.distance : session.time;
    const record = open ? score > (best ?? 0) : phase === 'finished' && score < (best ?? Infinity);
    if (record) {
      // Records of past challenges are of no more use.
      const kept = <T>(all: Readonly<Record<string, T>>): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => !/^(daily|duel):/.test(k) || k === key));
      const bestSplits = open ? profile.bestSplits : { ...kept(profile.bestSplits), [key]: get().splits.map((s) => s.time) };
      updateProfile({ bests: { ...kept(profile.bests), [key]: score }, bestSplits });
    }
    this.voice.stop();
    const finished =
      phase === 'finished' && !open
        ? {
            ranked: plan.change === null && event.kind !== 'knockout' && event.kind !== 'online', stage: spec.id, weather, mode: this.runMode, car: plan.car, time: session.time, splits: get().splits.map((s) => s.time),
            luck: plan.luck, change: plan.change, ghost: encodeGhost(session.ghost.frames), daily: event.kind === 'daily' ? event.date : undefined,
          }
        : null;
    if (finished) void saveGhost(key, { car: plan.car, time: session.time, frames: session.ghost.frames });
    const beatGhost = finished !== null && this.rival !== null && session.time < this.rival.time;
    const firstDaily = finished !== null && event.kind === 'daily' && profile.daily?.date !== event.date;
    if (finished && event.kind === 'daily') {
      const before = firstDaily ? Infinity : (profile.daily?.time ?? Infinity);
      updateProfile({ daily: { date: event.date, time: Math.min(before, session.time) } });
    }
    const metres = open ? session.distance : Math.min(session.distance, spec.length);
    const style = session.style.points;
    const simcade = this.runMode === 'simcade';
    const credits = rewardFor({ metres, finished: finished !== null, record: record && !open, simcade, daily: firstDaily }) + styleCredits(style);
    updateProfile({ credits: get().profile.credits + credits });
    let won: { prize: number; place: number } | null = null;
    const { cup } = get().profile;
    if (event.kind === 'cup' && cup) {
      const after = finishStage(cup, finished ? session.time : null, session.damage.save());
      updateProfile({ cup: after });
      if (isOver(after)) won = this.closeCup();
    }
    const { knockout } = get().profile;
    if (event.kind === 'knockout' && knockout) {
      updateProfile({ knockout: finishHeat(knockout, finished ? session.time : null, session.rivals?.arrival ?? undefined) });
      won = this.closeKnockout();
    }
    if (event.kind === 'online') void this.crew.act({ action: 'result', round: event.race.round, time: finished ? session.time : null });
    const { panels, wheels, engine } = session.damage;
    const awards = this.giveAwards({
      finished: finished !== null, stage: spec.id, custom: isCustom(spec.id), open, weather, car: plan.car, simcade, daily: event.kind === 'daily', metres,
      damaged: Math.max(engine, ...Object.values(panels), ...wheels.map((w) => (w.attached && !w.flat ? w.level : 1))) > 0.02,
      wheels: wheels.filter((w) => w.attached).length, flats: wheels.filter((w) => w.attached && w.flat).length,
      lampsOut: session.damage.lamps.filter((l) => l >= 1).length, beatGhost, topSpeed: session.topSpeed,
      longestAir: session.style.longestAir, bestDrift: session.style.bestDrift, style,
    });
    const canReplay = !open && session.tape.length > 3;
    const stretches = finished && this.rival ? this.rival.trace.stretches(session.stage.finish, session.stage.route.notes) : [];
    this.voice.pressure = record ? 1 : 0;
    if (!open || phase === 'retired') this.remark(phase === 'retired' ? 'retired' : record && best !== undefined ? 'finishRecord' : 'finish');
    this.lastRun = canReplay ? { tape: session.tape, plan, phase } : null;
    this.dismissGhost();
    // The next visit to the title screen starts from the line again.
    this.stale = true;
    set({
      outlook: 1 + Math.floor(Math.random() * 1e6),
      phase, record, finished, lost: stretches.length > 0 ? { spec, stretches } : null, time: session.time, distance: session.distance, count: null, inRun: false, canReplay,
      payout: { credits, prize: won?.prize ?? 0, place: won?.place ?? null, style, awards },
    });
  }

  /** Adds the run to the player's statistics and pays for new awards. */
  private giveAwards(run: RunFacts): AwardId[] {
    const { profile } = get();
    const stats = countRun(profile.stats, run);
    const won = earned({ awards: profile.awards, trophies: profile.trophies, stats }, run);
    updateProfile({ stats, awards: [...profile.awards, ...won.map((a) => a.id)], credits: profile.credits + won.reduce((sum, a) => sum + a.credits, 0) });
    return won.map((a) => a.id);
  }

  // --- Frame ---

  private frame(time: number): void {
    const elapsed = Math.min(Math.max(time - this.lastTime, 0), 0.1);
    this.lastTime = time;
    this.clock += elapsed;
    this.input.poll();
    this.music.update(elapsed, this.voice.speaking);
    const { phase } = get();
    this.input.driving = phase === 'running' || phase === 'countdown';
    this.countFrames(elapsed);
    if (phase === 'garage') {
      this.audio.hush();
      this.view.renderStudio(elapsed, this.dragged);
      this.dragged = 0;
      return;
    }
    const { session } = this;
    if (!session || phase === 'loading' || phase === 'error') return;
    const moving = phase !== 'paused';
    const live = phase === 'running';
    const replay = phase === 'replay' ? get().replay : null;
    // Slow motion slows everything in the world, but not the free camera.
    const dt = replay ? elapsed * replay.rate : elapsed;
    let ahead = 0;
    if (moving) {
      if (phase === 'countdown') this.count(session, elapsed);
      const alpha = this.stepper.advance(dt, () => this.step(session, phase));
      session.update(dt, alpha, live || replay !== null);
      ahead = (alpha - 1) * PHYSICS_DT;
      if (live) this.whileDriving(session, elapsed);
      this.keepInTouch(session, phase, elapsed);
      if (replay) this.whileWatching(session, dt);
      this.ghost?.update(live ? session.time : 0, session.target.position);
      if (phase === 'menu' || phase === 'intro') this.menuCamera(session);
      else if (replay) this.replayCamera(session, dt);
      else if (phase === 'podium' && this.party) {
        this.party.update(dt);
        this.podiumCamera(session, this.party);
      }
      else this.rig.update(elapsed, session.target);
      this.poseMarshal(session, dt);
      if (replay?.rate === 0) this.audio.hush();
      else this.sound(session, phase, dt);
    } else {
      this.audio.hush();
    }
    this.updateGlass(session, moving ? dt : 0);
    session.car.showDriver(this.rig.view !== 'cockpit' || phase === 'menu' || phase === 'intro');
    session.car.setDirt(this.dirt);
    this.view.renderWorld(
      {
        vehicle: session.vehicle,
        target: session.target,
        rig: this.rig,
        dt: moving ? dt : 0,
        // Eyes adjust to the darker cabin.
        // By night the title screen needs more light for the car to be seen at all.
        dim: phase === 'menu' || phase === 'intro' || phase === 'podium' ? 0.76 + ENV.night.value * (session.stage.spec.arena ? 0.3 : 3.6) : this.rig.view === 'cockpit' && session.car.spec.display ? 1.35 : 1,
        car: {
          wheels: session.vehicle.wheels,
          damage: session.damage,
          braking: this.braking(session) || phase === 'countdown' || phase === 'menu',
          steer: this.drive.steer,
          handbrake: phase === 'countdown' ? 0 : this.drive.handbrake,
          speed: session.vehicle.speed,
          gear: session.vehicle.drivetrain.gear,
          rpm: session.vehicle.drivetrain.rpm,
          index: session.index,
          lights: this.lights,
          // Parked nose to nose with the marshal, full beams would burn them out.
          beam: phase === 'menu' || phase === 'intro' ? 0.045 : 1,
          wiper: stroke(this.glass.phase),
          ahead,
        },
        shade: session.stage.tunnelAt(session.index),
      },
      session.weather.moving,
    );
    if (this.photoDue) {
      this.photoDue = false;
      this.view.savePhoto(`RETRY ${session.stage.spec.name}.png`);
    }
    if (!replay) this.updateHud(session, elapsed);
  }

  /** Effects that a live run also has, and the clock of the replay. */
  private whileWatching(session: Session, dt: number): void {
    const { replay } = get();
    if (!replay) return;
    this.getDirty(session, dt);
    if (session.damage.engine > 0.45 && Math.random() < dt * 26 * session.damage.engine) this.smoke(session);
    this.smokeFromAccident(session, dt);
    if (session.driven >= replay.length) this.leaveReplay();
    else if (Math.abs(session.driven - replay.time) > 0.1) set({ replay: { ...replay, time: session.driven } });
  }

  private step(session: Session, phase: string): void {
    if (phase === 'replay') {
      this.drive = session.stepReplay() ?? IDLE;
      return;
    }
    const { vehicle } = session;
    const wanted = this.input.step(PHYSICS_DT, vehicle.mode, vehicle.speed);
    if (phase === 'running') this.drive = wanted;
    // On the line the driver can rev, but the handbrake holds the car.
    else if (phase === 'countdown') this.drive = { steer: wanted.steer, throttle: wanted.throttle, brake: 0, handbrake: this.mayJump && wanted.throttle > 0.1 && !wanted.handbrake ? 0 : 1 };
    else this.drive = { steer: 0, throttle: 0, brake: Math.abs(vehicle.speed) > 1 ? 0.7 : 0, handbrake: Math.abs(vehicle.speed) > 1 ? 0 : 1 };
    session.step(this.drive, phase === 'running', phase === 'countdown');
    if (phase === 'countdown' && this.mayJump && session.falseStart()) {
      this.mayJump = false;
      session.time += RESET_PENALTY;
      this.notify('falseStart');
      this.audio.beep(false);
    }
    if (phase === 'running') this.teach(session);
  }

  /** Shows the trainer what the car is doing. */
  private teach({ vehicle, stage, index, style }: Session): void {
    if (!this.trainer) return;
    const { x, y, z, w } = vehicle.body.rotation();
    const p = vehicle.body.translation();
    const v = vehicle.body.linvel();
    const near = stage.road(p.x, p.z);
    this.trainer.step(PHYSICS_DT, {
      speed: Math.hypot(v.x, v.z),
      heading: Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)),
      handbrake: this.drive.handbrake > 0.5,
      onRoad: near.distance < stage.route.half(near.index) + 1.5,
      airborne: vehicle.wheels.every((k) => !k.grounded),
      index,
      drifts: style.drifts,
      lastDrift: style.lastDrift,
    });
  }

  /** Tells the player how the lesson is going, and ends it a moment after the last task. */
  private followLesson(session: Session, trainer: Trainer, elapsed: number): void {
    for (const news of trainer.news()) {
      this.newsFor = 3;
      this.audio.beep(!BAD_NEWS.has(news));
      set({ lessonNews: news });
      if (news === 'task') this.explain(trainer);
      if (news === 'late') this.recover(session.stage.start);
      if (news === 'finished') this.lessonOver = LESSON_END;
    }
    if (session.index > session.stage.finish - 80) this.recover(session.stage.start);
    if (this.lessonOver > 0 && (this.lessonOver -= elapsed) <= 0) this.endLesson(session, trainer.lesson);
  }

  private explain(trainer: Trainer): void {
    const { language, bindings } = get().profile;
    this.voice.say(taskText(trainer.view.goal, handbrakeKey(bindings, language), language), language);
  }

  private endLesson(session: Session, { id, credits }: Lesson, phase: 'finished' | 'retired' = 'finished'): void {
    const { profile } = get();
    const first = phase === 'finished' && !profile.lessons.includes(id);
    if (first) updateProfile({ lessons: [...profile.lessons, id], credits: profile.credits + credits });
    this.voice.stop();
    this.stale = true;
    set({
      phase, record: false, finished: null, time: session.time, distance: session.distance, count: null, inRun: false, canReplay: false,
      payout: { credits: first ? credits : 0, prize: 0, place: null, style: 0, awards: [] },
    });
  }

  /** News of the other cars, and the dust behind them. */
  private followRivals(session: Session, rivals: Rivals | Remotes, elapsed: number): void {
    const { language } = get().profile;
    for (const pass of rivals.passes()) {
      this.newsFor = 3;
      this.audio.beep(!pass.ahead);
      set({ pass });
    }
    for (const trouble of rivals.troubles()) {
      this.newsFor = 4;
      set({ pass: trouble });
      this.voice.say(troubleText(trouble, language), language);
    }
    for (const [i, car] of rivals.cars.entries()) {
      const view = session.rivalViews[i];
      if (view) view.silent = car.stopped;
      if (car.stopped && Math.random() < elapsed * 7 && car.pose.position.distanceToSquared(session.target.position) < 160 ** 2) {
        this.eye.set((Math.random() - 0.5) * 0.8, 0.55, 1.4).applyQuaternion(car.pose.rotation).add(car.pose.position);
        this.view.dust.spawn('steam', this.eye, this.look.set((Math.random() - 0.5) * 0.5, 1.4, (Math.random() - 0.5) * 0.5));
      }
    }
    if (rivals.catching(session.index, session.vehicle.speed)) this.voice.say(slowCarLine(language), language);
    this.raiseDust(session, rivals.cars, elapsed);
  }

  private raiseDust({ stage, target, weather }: Session, cars: readonly Pick<Rivals['cars'][number], 'pose' | 'speed' | 'index'>[], elapsed: number): void {
    for (const { pose, speed, index } of cars) {
      if (speed < 4 || pose.position.distanceToSquared(target.position) > 130 ** 2) continue;
      const surface = stage.surfaceAt(stage.route.x(index), stage.route.z(index));
      const wet = weather.now.wet > 0.4;
      if (surface === 'asphalt' && !wet) continue;
      if (Math.random() > elapsed * Math.min(speed * 2.2, 40)) continue;
      this.eye.set(Math.random() < 0.5 ? 0.7 : -0.7, -0.35, -1.7).applyQuaternion(pose.rotation).add(pose.position);
      this.look.set(Math.random() - 0.5, 0.6 + Math.random(), Math.random() - 0.5);
      this.view.dust.spawn(wet && surface !== 'mud' && surface !== 'snow' ? 'water' : surface, this.eye, this.look);
    }
  }

  /** The car is free before the go signal, so it can leave too early. */
  private mayJump = false;

  private count(session: Session, elapsed: number): void {
    let step = elapsed;
    if (this.event.kind === 'online') {
      // Everybody counts down to the same moment.
      step = Math.max(0, COUNTDOWN + this.raceClock() - this.counted);
      this.counted += step;
      if (get().waiting && step > 0) set({ waiting: false });
    }
    const call = session.countdown.update(step);
    if (call === null) return;
    const { language } = get().profile;
    set({ count: call });
    this.startGate.signal(call === 0 ? 0 : 4 - call, call === 0);
    this.audio.beep(call === 0);
    this.voice.say(countLine(call, language), language);
    if (call === 0) {
      set({ phase: 'running' });
      if (this.trainer) this.explain(this.trainer);
      window.setTimeout(() => set({ count: null }), 1200);
    }
  }

  private whileDriving(session: Session, elapsed: number): void {
    const { profile } = get();
    const due = session.notesNow(this.voice.talk);
    // The other lessons need the voice for what to do.
    const reading = !this.trainer || this.trainer.lesson.id === 'notes';
    if (reading && due.length > 0) this.voice.say(noteLines(due, profile.language), profile.language, true);
    this.chat(session, elapsed);
    if (session.weather.id !== this.sky) this.weatherTurned(session);
    this.overturnedFor = session.vehicle.overturned ? this.overturnedFor + elapsed : 0;
    if (this.trainer) this.followLesson(session, this.trainer, elapsed);
    else this.judge(session);
    if (get().phase !== 'running') return;
    if (this.rival) this.rival.trace.add(session.index, this.rival.gap.at(session.index, session.time));
    if (session.rivals) this.followRivals(session, session.rivals, elapsed);
    if (session.lost || this.overturnedFor > ROLLOVER_DELAY) this.recover();
    this.rumble(session);
    this.getDirty(session, elapsed);
    const fumes = Math.max(session.damage.engine > 0.45 ? session.damage.engine : 0, session.heat.level > 0.6 ? session.heat.level : 0);
    if (Math.random() < elapsed * 26 * fumes) this.smoke(session);
    this.smokeFromAccident(session, elapsed);
    if (session.course.finished) this.end('finished');
    else if (session.damage.retired && this.trainer) this.endLesson(session, this.trainer.lesson, 'retired');
    else if (session.damage.retired) this.end('retired');
  }

  private weatherTurned({ weather: { id }, stage }: Session): void {
    this.sky = id;
    if (id === 'rain' || id === 'night' || id === 'fog') this.lights = true;
    if (id === 'rain' || id === 'snow') this.wipersOn = true;
    if (stage.spec.endless) return;
    const { language } = get().profile;
    set({ weather: id });
    this.notify('weather');
    this.voice.say(weatherText(id, language), language);
  }

  private smoke({ target, damage }: Session): void {
    this.eye.set((Math.random() - 0.5) * 0.8, 0.55, 1.4).applyQuaternion(target.rotation).add(target.position);
    this.look.copy(target.velocity).multiplyScalar(0.75);
    this.look.y += 1;
    this.view.dust.spawn(damage.engine > 0.75 ? 'smoke' : 'steam', this.eye, this.look);
  }

  /** Steam rises from a crashed car ahead, so it can be seen in time. */
  private smokeFromAccident({ stage, index }: Session, elapsed: number): void {
    const at = stage.roadside.accidentNear(index + 40, 110);
    if (at === undefined || Math.random() > elapsed * 9) return;
    const wreck = stage.roadside.between(at - 1, at + 2).cars.find((c) => c.wreck);
    if (!wreck) return;
    this.eye.set(wreck.x + (Math.random() - 0.5), wreck.y + 0.5, wreck.z + (Math.random() - 0.5));
    this.view.dust.spawn('steam', this.eye, this.look.set((Math.random() - 0.5) * 0.5, 1.4, (Math.random() - 0.5) * 0.5));
  }

  private getDirty({ vehicle }: Session, dt: number): void {
    const pace = Math.min(Math.abs(vehicle.speed) / 22, 1);
    let splash = 0;
    let wet = false;
    for (const w of vehicle.wheels) {
      if (!w.grounded) continue;
      splash = Math.max(splash, (SURFACE_MUD[w.surface] ?? 0) * pace);
      wet ||= w.surface === 'water';
    }
    if (wet && !this.wasWet && pace > 0.2) {
      this.audio.splash(pace);
      // The first splash covers the glass at once.
      this.mud = Math.min(1, this.mud + 0.25 * pace);
      this.glass.splash(0.25 * pace);
      this.water = 1.6 * pace;
      LENS.mudSeed.value = Math.random();
    }
    this.wasWet = wet;
    this.mud = Math.min(1, this.mud + splash * dt);
    this.glass.splash(splash * dt);
    this.dirt = Math.min(0.85, this.dirt + splash * dt * 0.06);
    if (get().weather === 'rain') this.dirt = Math.max(0, this.dirt - dt * 0.004);
  }

  /** Extra water on the glass after a ford, on top of the rain. */
  private water = 0;

  private updateGlass(session: Session, dt: number): void {
    const inside = this.rig.seated;
    const open = 1 - session.stage.tunnelAt(session.index);
    const [rain, snow] = [session.weather.now.rain * open, session.weather.now.snow * open];
    const { glass } = this;
    if (glass.update(dt, { rain, snow, wipers: this.wipersOn }) && inside) this.audio.wipe();
    this.mud = Math.max(0, this.mud - dt * 0.09);
    this.water = Math.max(0, this.water - dt * 0.7);
    // Outside views get a lighter touch, so the road stays readable.
    LENS.water.value = Math.min(1, (inside ? glass.water + snow * 0.15 : rain * 0.25 + snow * 0.05) + this.water * 0.7);
    LENS.flakes.value = snow * (inside ? 1 : 0.5);
    LENS.snow.value = glass.snow;
    LENS.mud.value = inside ? glass.mud : this.mud * 0.7;
    LENS.mudSwept.value = glass.mudSwept;
    LENS.idle.value = glass.idle;
    LENS.before.value = glass.idle > 0 ? 0 : glass.before;
    LENS.inside.value = inside && session.car.wipers ? 1 : 0;
    LENS.phase.value = glass.phase;
    // Drops run down slowly, and are blown up the glass at speed.
    const speed = Math.abs(session.vehicle.speed);
    LENS.run.value += dt * (inside ? 0.35 - Math.min(1.1, speed * 0.03) : 0.5);
    LENS.shock.value = Math.max(0, LENS.shock.value - dt * 1.6);
  }

  private menuCamera({ target, stage }: Session): void {
    // From the car's right, so the marshal ahead of it stands on the right of the screen.
    const a = -0.95 + Math.sin(this.clock * 0.12) * 0.22;
    this.turn.copy(target.rotation);
    this.eye.set(Math.sin(a) * 7.4, 0.8 + Math.sin(this.clock * 0.17) * 0.25, 1.6 + Math.cos(a) * 7.4).applyQuaternion(this.turn).add(target.position);
    this.eye.y = Math.max(this.eye.y, stage.heightAt(this.eye.x, this.eye.z) + 0.45);
    this.look.set(0, 0.2, 1.5).applyQuaternion(this.turn).add(target.position);
    this.rig.frame(this.eye, this.look, 42);
  }

  private poseMarshal({ stage, countdown }: Session, dt: number): void {
    const { marshal } = this;
    if (!marshal) return;
    const { phase, count } = get();
    const menu = phase === 'menu' || phase === 'intro';
    const p = stage.startPose();
    // In front of the car while it waits, at the roadside for the start.
    const [ahead, right] = menu ? [4.1, 0.2] : [4.6, 2.5];
    const x = p.x + Math.sin(p.heading) * ahead - Math.cos(p.heading) * right;
    const z = p.z + Math.cos(p.heading) * ahead + Math.sin(p.heading) * right;
    marshal.root.position.set(x, stage.heightAt(x, z) + LEG_LENGTH, z);
    marshal.root.rotation.y = p.heading + Math.PI - (menu ? -1.1 : 0.42);
    // Still, with the flag across the road, until the last second.
    if (!menu && (countdown.released || phase === 'replay')) marshal.signal(count === 0 ? 'go' : 'rest');
    else marshal.signal(menu ? 'show' : count === 1 ? 'raise' : 'hold');
    marshal.update(dt);
  }

  private sound({ vehicle, damage, weather }: Session, phase: string, elapsed: number): void {
    const resting = phase === 'menu' || phase === 'intro';
    let slide = 0;
    let scrape = 0;
    let flat = 0;
    let contact = 0;
    for (const w of vehicle.wheels) {
      if (!w.grounded) continue;
      contact = 1;
      if (!w.attached) scrape = 1;
      else {
        slide = Math.max(slide, w.slip - 1);
        if (w.flat) flat = 1;
      }
    }
    if (contact === 0) this.airborne += elapsed;
    else {
      if (this.airborne > 0.22 && phase === 'running') this.audio.land(this.airborne);
      this.airborne = 0;
    }
    const inside = this.rig.view === 'cockpit' && !resting;
    const { stage, index } = this.session ?? {};
    const shade = stage && index !== undefined ? stage.tunnelAt(index) : 0;
    this.audio.update({
      engine: {
        rpm: vehicle.drivetrain.rpm,
        throttle: this.drive.throttle,
        speed: vehicle.speed,
        shifting: vehicle.drivetrain.shifting,
        misfire: damage.engine,
        level: damage.engine >= 1 ? 0 : resting ? 0.5 : 1,
      },
      ground: {
        speed: vehicle.speed,
        slide: Math.min(Math.max(slide, 0), 1),
        surface: vehicle.wheels.find((w) => w.grounded)?.surface ?? 'asphalt',
        rain: weather.now.rain * (1 - shade),
        wind: weather.now.wind * (1 - shade),
        inside,
        contact,
        scrape,
        flat,
        level: 1,
      },
      other: this.nearbyEngine(),
      tunnel: shade,
    });
  }

  /** The nearest rival's engine, as heard from the camera. */
  private nearbyEngine(): SoundFrame['other'] {
    const { camera } = this.view;
    let nearest: RivalCarView | null = null;
    let metres = EARSHOT;
    for (const view of this.session?.rivalViews ?? []) {
      const away = view.position.distanceTo(camera.position);
      if (view.silent || !view.visible || away >= metres) continue;
      [nearest, metres] = [view, away];
    }
    if (!nearest) return null;
    this.eye.copy(nearest.position).sub(camera.position).normalize();
    this.look.set(1, 0, 0).applyQuaternion(camera.quaternion);
    return { engine: rivalEngine(nearest.speed, nearest.acceleration), loudness: loudnessAt(metres), pan: this.eye.dot(this.look) };
  }

  private async showGarageCar(): Promise<void> {
    const { profile, tab } = get();
    const cup = tab === 'career' && profile.cup && !profile.cup.serviced && !isOver(profile.cup) ? profile.cup : null;
    this.view.studio.aside = cup ? 0.24 : 0.09;
    const id = cup?.car ?? profile.car;
    const damage = cup ? mended(cup.damage, this.workDone) : null;
    const key = `${id} ${damage ? JSON.stringify(damage) : ''}`;
    if (this.garageFor === key) return;
    const same = this.garageFor.startsWith(`${id} `);
    this.garageFor = key;
    const car = await this.createCar(id, profile.setups[id]);
    if (damage) {
      car.wear(damage);
      damage.wheels.forEach((w, i) => void (!w.attached && car.releaseWheel(i)));
    }
    // Another car may have been picked while this one was loading.
    if (this.garageFor !== key) {
      car.dispose();
      return;
    }
    car.apply(get().profile.setups[id]);
    this.garageCar?.dispose();
    this.garageCar = car;
    this.view.studio.show(car, !same);
    set({ parked: { ...get().parked, open: [] } });
  }

  private braking({ vehicle }: Session): boolean {
    const reversing = vehicle.automatic && vehicle.drivetrain.gear < 0;
    return (reversing ? this.drive.throttle : this.drive.brake) > 0.05;
  }

  private rumble({ vehicle }: Session): void {
    let slip = 0;
    let rough = 0;
    for (const wheel of vehicle.wheels) {
      if (!wheel.grounded) continue;
      slip = Math.max(slip, wheel.slip - 1);
      rough = Math.max(rough, wheel.attached && !wheel.flat ? SURFACES[wheel.surface].roughness : 0.03);
    }
    const pace = Math.min(Math.abs(vehicle.speed) / 25, 1);
    this.input.rumble(this.jolt + rough * 9 * pace, Math.min(slip * 0.25, 0.6) * pace + rough * 14 * pace);
    this.jolt = 0;
  }

  private countFrames(elapsed: number): void {
    this.frames++;
    this.fpsTimer += elapsed;
    if (this.fpsTimer < 0.5) return;
    set({ fps: Math.round(this.frames / this.fpsTimer) });
    this.frames = 0;
    this.fpsTimer = 0;
  }

  private updateHud(session: Session, elapsed: number): void {
    if (this.noticeFor > 0 && (this.noticeFor -= elapsed) <= 0) set({ notice: null });
    if (this.newsFor > 0 && (this.newsFor -= elapsed) <= 0) set({ pass: null, lessonNews: null });
    if (this.splitFor > 0 && (this.splitFor -= elapsed) <= 0) set({ split: null });
    this.hudTimer += elapsed;
    if (this.hudTimer < HUD_INTERVAL) return;
    this.hudTimer %= HUD_INTERVAL;
    const { vehicle } = session;
    const { x, z } = vehicle.body.translation();
    set({
      speed: vehicle.speed,
      heat: session.damage.radiator > 0.1 ? Math.round(session.heat.celsius) : null,
      gear: vehicle.drivetrain.gear,
      rpm: vehicle.drivetrain.rpm,
      surface: session.stage.surfaceAt(x, z),
      padConnected: this.input.padConnected,
      time: session.time,
      distance: session.distance,
      ghostGap: this.rival?.gap.at(session.index, session.time) ?? null,
      style: session.style.points,
      trick: session.style.current,
      near: session.rivals?.nearest(session.index, session.stage.spec.arena ? 900 : 150) ?? null,
      place: session.rivals instanceof RemoteField ? { at: session.rivals.placeOf(session.index), of: session.rivals.cars.length + 1 } : null,
      lesson: this.trainer?.view ?? null,
      toGate: Math.max(0, session.course.next - session.index),
      weather: session.weather.id,
      notes: session.pace.upcoming(session.index, 3).filter((n) => n.index < session.stage.finish).map((note) => ({ note, distance: note.index - session.index })),
      map: drawMap(session),
    });
  }
}

