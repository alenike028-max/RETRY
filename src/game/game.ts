import { Vector3 } from 'three';
import type { Action } from '../input/actions';
import { InputManager } from '../input/inputManager';
import { SURFACES } from '../physics/surfaces';
import { type DriveInput, Vehicle } from '../physics/vehicle';
import { CameraRig, type CameraTarget } from '../render/cameraRig';
import { SceneRenderer } from '../render/sceneRenderer';
import { useGameStore } from '../state/store';
import { addTerrainCollider, createWorld, initPhysics, PHYSICS_DT, RAPIER } from '../world/physicsWorld';
import { TestTrack, WORLD_HALF } from '../world/track';
import { addTreeColliders, placeTrees } from '../world/trees';
import { FixedStepper } from './fixedStepper';
import { PoseBuffer } from './poseBuffer';

const HUD_INTERVAL = 1 / 30;
/** Seconds on the roof or side before the car is put back on the road. */
const ROLLOVER_DELAY = 2.5;
const TERRAIN_CELLS = 340;

type Pose = Readonly<{ x: number; z: number; heading: number }>;

export class Game {
  private readonly stepper = new FixedStepper(PHYSICS_DT);
  private readonly pose = new PoseBuffer();
  private readonly velocity = new Vector3();
  private readonly target: CameraTarget = {
    position: this.pose.position,
    rotation: this.pose.rotation,
    velocity: this.velocity,
  };
  private readonly input = new InputManager((action) => this.act(action));
  private readonly rig: CameraRig;
  private drive: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  private lastTime = 0;
  private hudTimer = 0;
  private overturnedFor = 0;
  private frames = 0;
  private fpsTimer = 0;
  private jolt = 0;

  private constructor(
    private readonly track: TestTrack,
    private readonly world: RAPIER.World,
    readonly vehicle: Vehicle,
    private readonly view: SceneRenderer,
  ) {
    this.rig = new CameraRig(track);
    vehicle.mode = useGameStore.getState().mode;
    this.place(track.spawn(0));
    window.addEventListener('blur', () => this.pause());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
  }

  static async start(container: HTMLElement): Promise<Game> {
    await initPhysics();
    const track = new TestTrack();
    const trees = placeTrees(track);
    const world = createWorld();
    addTerrainCollider(world, track, WORLD_HALF, TERRAIN_CELLS);
    addTreeColliders(world, track, trees);
    const vehicle = new Vehicle(RAPIER, world, track);
    // `?renderer=webgl` forces the fallback, for checking it on a WebGPU machine.
    const forceWebGL = new URLSearchParams(window.location.search).get('renderer') === 'webgl';
    const view = new SceneRenderer(container, track, trees, forceWebGL);
    const backend = await view.init();
    const game = new Game(track, world, vehicle, view);
    await view.warmUp();
    useGameStore.setState({ phase: 'ready', backend });
    view.loop((time) => game.frame(time / 1000));
    return game;
  }

  /** Starts or resumes driving. */
  resume(): void {
    const { phase } = useGameStore.getState();
    if (phase === 'ready' || phase === 'paused') useGameStore.setState({ phase: 'running' });
  }

  act(action: Action): void {
    const { phase, language, showHelp } = useGameStore.getState();
    if (phase === 'loading' || phase === 'error') return;
    switch (action) {
      case 'language':
        useGameStore.setState({ language: language === 'it' ? 'en' : 'it' });
        return;
      case 'mode':
        this.vehicle.mode = this.vehicle.mode === 'arcade' ? 'simcade' : 'arcade';
        useGameStore.setState({ mode: this.vehicle.mode });
        return;
      case 'gearbox':
        this.setAutomatic(!this.vehicle.automatic);
        return;
      case 'camera':
        this.rig.cycle();
        this.rig.snap(this.target);
        useGameStore.setState({ view: this.rig.view });
        return;
      case 'confirm':
        this.resume();
        return;
      case 'pause':
        if (phase === 'running') this.pause();
        else this.resume();
        return;
      case 'help':
        useGameStore.setState({ showHelp: !showHelp });
        return;
      case 'sector1':
      case 'sector2':
      case 'sector3':
      case 'sector4':
        this.place(this.track.spawn(Number(action.slice(-1)) - 1));
        this.resume();
        return;
      default:
        if (phase === 'running') this.actWhileDriving(action);
    }
  }

  private actWhileDriving(action: Action): void {
    if (action === 'reset') this.recover();
    if (action !== 'shiftUp' && action !== 'shiftDown') return;
    // Asking for a gear means the driver wants to be in charge of them.
    if (this.vehicle.automatic) this.setAutomatic(false);
    this.vehicle.drivetrain.requestShift(action === 'shiftUp' ? 1 : -1, this.vehicle.speed);
  }

  private setAutomatic(automatic: boolean): void {
    this.vehicle.automatic = automatic;
    useGameStore.setState({ automatic });
  }

  private pause(): void {
    if (useGameStore.getState().phase === 'running') useGameStore.setState({ phase: 'paused' });
  }

  private recover(): void {
    const { x, z } = this.vehicle.body.translation();
    this.place(this.track.recover(x, z));
  }

  private place({ x, z, heading }: Pose): void {
    const { body } = this.vehicle;
    this.vehicle.place(x, z, heading);
    this.pose.reset(body.translation(), body.rotation());
    this.pose.sample(1);
    this.velocity.set(0, 0, 0);
    this.rig.snap(this.target);
    this.view.teleported();
    this.overturnedFor = 0;
    this.jolt = 0;
  }

  private frame(time: number): void {
    const elapsed = Math.min(Math.max(time - this.lastTime, 0), 0.1);
    this.lastTime = time;
    this.input.poll();
    const running = useGameStore.getState().phase === 'running';
    let ahead = 0;
    if (running) {
      const alpha = this.stepper.advance(elapsed, () => this.step());
      this.checkRecovery(elapsed);
      this.pose.sample(alpha);
      this.velocity.copy(this.vehicle.body.linvel());
      this.rig.update(elapsed, this.target);
      this.rumble();
      ahead = (alpha - 1) * PHYSICS_DT;
    }
    this.view.render(this.vehicle, this.target, this.rig, running ? elapsed : 0, ahead, this.braking());
    this.updateHud(elapsed);
  }

  private step(): void {
    const { vehicle, world } = this;
    this.drive = this.input.step(PHYSICS_DT, vehicle.mode, vehicle.speed);
    vehicle.step(PHYSICS_DT, this.drive);
    const before = vehicle.body.linvel();
    world.step();
    const { body } = vehicle;
    const after = body.linvel();
    const change = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
    this.jolt = Math.max(this.jolt, change);
    this.pose.push(body.translation(), body.rotation());
    this.view.recordMarks(vehicle, this.target);
  }

  private checkRecovery(elapsed: number): void {
    const { x, z } = this.vehicle.body.translation();
    this.overturnedFor = this.vehicle.overturned ? this.overturnedFor + elapsed : 0;
    const outside = Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF - 4;
    if (outside || this.overturnedFor > ROLLOVER_DELAY) this.recover();
  }

  private braking(): boolean {
    const { automatic, drivetrain } = this.vehicle;
    const reversing = automatic && drivetrain.gear < 0;
    return (reversing ? this.drive.throttle : this.drive.brake) > 0.05;
  }

  private rumble(): void {
    const { wheels, speed } = this.vehicle;
    let slip = 0;
    let rough = 0;
    for (const wheel of wheels) {
      if (!wheel.grounded) continue;
      slip = Math.max(slip, wheel.slip - 1);
      rough = Math.max(rough, SURFACES[wheel.surface].roughness);
    }
    const pace = Math.min(Math.abs(speed) / 25, 1);
    // Normal driving changes velocity by under 0.1 m/s per step; crashes by far more.
    this.input.rumble(Math.max(0, this.jolt - 0.25) * 0.6 + rough * 9 * pace, Math.min(slip * 0.25, 0.6) * pace + rough * 14 * pace);
    this.jolt = 0;
  }

  private updateHud(elapsed: number): void {
    this.frames++;
    this.fpsTimer += elapsed;
    if (this.fpsTimer >= 0.5) {
      useGameStore.setState({ fps: Math.round(this.frames / this.fpsTimer) });
      this.frames = 0;
      this.fpsTimer = 0;
    }
    this.hudTimer += elapsed;
    if (this.hudTimer < HUD_INTERVAL) return;
    this.hudTimer %= HUD_INTERVAL;
    const { speed, drivetrain } = this.vehicle;
    const { x, z } = this.vehicle.body.translation();
    useGameStore.setState({
      speed,
      gear: drivetrain.gear,
      rpm: drivetrain.rpm,
      surface: this.track.surfaceAt(x, z),
      padConnected: this.input.padConnected,
    });
  }
}
