import type { DrivingMode } from '../physics/assists';
import type { DriveInput } from '../physics/vehicle';
import type { Action } from './actions';
import { type Bindings, CONTROLS, findBinding } from './bindings';
import { DEFAULT_PAD_SETTINGS, PadReader, type PadSettings } from './gamepad';
import { KeyboardDriver } from './keyboard';
import { mergeDrive } from './merge';

const RUMBLE_INTERVAL = 90;

/** Collects keyboard and gamepad state from the browser. */
export class InputManager {
  settings: PadSettings = DEFAULT_PAD_SETTINGS;
  private readonly keyboard = new KeyboardDriver();
  private readonly padReader = new PadReader();
  private pad: Gamepad | null = null;
  private padDrive: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  private lastRumble = 0;

  /** When set, the next key goes here instead of the game. Used to change controls. */
  capture: ((code: string) => void) | null = null;

  constructor(private readonly onAction: (action: Action) => void) {
    window.addEventListener('keydown', (e) => {
      if (this.capture) {
        e.preventDefault();
        e.stopPropagation();
        this.capture(e.code);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const action = this.actionFor(e.code);
      // Focused buttons and sliders keep their own keys.
      const onControl = e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement;
      if (onControl && action !== 'pause' && !this.driving) return;
      if (this.keyboard.setKey(e.code, true) || action) e.preventDefault();
      if (action && !e.repeat) this.onAction(action);
    });
    window.addEventListener('keyup', (e) => this.keyboard.setKey(e.code, false));
    window.addEventListener('blur', () => this.keyboard.releaseAll());
  }

  /** True while the car takes input, so stray focus on a button cannot swallow keys. */
  driving = false;

  setBindings(bindings: Bindings): void {
    this.keyboard.releaseAll();
    this.keyboard.bindings = bindings;
  }

  private actionFor(code: string): Action | undefined {
    if (code === 'Escape') return 'pause';
    if (code === 'Enter') return 'confirm';
    const id = findBinding(this.keyboard.bindings, code);
    return id && !(CONTROLS as readonly string[]).includes(id) ? (id as Action) : undefined;
  }

  get padConnected(): boolean {
    return this.pad !== null;
  }

  /** Reads the gamepad. Call once per frame. */
  poll(): void {
    this.pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard') ?? null;
    const { drive, actions } = this.padReader.read(this.pad, this.settings);
    this.padDrive = drive;
    actions.forEach(this.onAction);
  }

  /** Advances keyboard smoothing by one physics step and returns the combined input. */
  step(dt: number, mode: DrivingMode, speed: number): DriveInput {
    this.keyboard.update(dt, mode, speed);
    return mergeDrive(this.keyboard.drive, this.padDrive);
  }

  /** Rumble levels are 0..1. Browsers without haptics ignore the call. */
  rumble(low: number, high: number): void {
    const now = performance.now();
    const actuator = this.pad?.vibrationActuator;
    if (!actuator || now - this.lastRumble < RUMBLE_INTERVAL || low + high < 0.03) return;
    this.lastRumble = now;
    const scale = (v: number): number => Math.min(1, v) * this.settings.rumble;
    actuator
      .playEffect('dual-rumble', { duration: RUMBLE_INTERVAL + 40, strongMagnitude: scale(low), weakMagnitude: scale(high) })
      .catch(() => undefined);
  }
}
