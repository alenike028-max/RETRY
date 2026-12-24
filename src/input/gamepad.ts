import type { DriveInput } from '../physics/vehicle';
import { type Action, PAD_ACTIONS } from './actions';

export interface PadSettings {
  /** Fraction of stick travel ignored around the centre. */
  readonly deadzone: number;
  /** Steering multiplier. Full lock is still the limit. */
  readonly sensitivity: number;
  /** 0..1 rumble strength. */
  readonly rumble: number;
}

export const DEFAULT_PAD_SETTINGS: PadSettings = { deadzone: 0.12, sensitivity: 1, rumble: 0.8 };

/** The part of the browser's Gamepad object that the game reads. */
export interface PadLike {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly mapping: string;
}

const STICK_CURVE = 1.4;
const TRIGGER_DEADZONE = 0.03;

/** Rescales the live part of the range, so output starts at 0 and still reaches 1. */
export function applyDeadzone(value: number, deadzone: number): number {
  const size = Math.abs(value);
  if (size <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (size - deadzone) / (1 - deadzone));
}

export class PadReader {
  private held = new Set<number>();

  read(pad: PadLike | null, settings: PadSettings): { drive: DriveInput; actions: Action[] } {
    // Without the standard mapping the axis order is unknown, and guessing could hold a pedal down.
    if (pad?.mapping !== 'standard') {
      this.held.clear();
      return { drive: { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, actions: [] };
    }
    const stick = applyDeadzone(pad.axes[0] ?? 0, settings.deadzone);
    const curved = Math.sign(stick) * Math.abs(stick) ** STICK_CURVE * settings.sensitivity;
    const trigger = (i: number): number => {
      const value = pad.buttons[i]?.value ?? 0;
      return value > TRIGGER_DEADZONE ? value : 0;
    };

    const actions: Action[] = [];
    const held = new Set<number>();
    for (const [key, action] of Object.entries(PAD_ACTIONS)) {
      const i = Number(key);
      if (!pad.buttons[i]?.pressed) continue;
      held.add(i);
      if (!this.held.has(i)) actions.push(action);
    }
    this.held = held;
    return {
      drive: {
        steer: Math.max(-1, Math.min(1, curved)),
        throttle: trigger(7),
        brake: trigger(6),
        handbrake: pad.buttons[0]?.pressed ? 1 : 0,
      },
      actions,
    };
  }
}
