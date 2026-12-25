import type { Action } from './actions';

export type Control = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake';
export type BindingId = Control | Extract<Action, 'shiftUp' | 'shiftDown' | 'reset' | 'camera' | 'wipers' | 'lights' | 'voice' | 'gearbox' | 'mode' | 'restart' | 'musicToggle' | 'musicNext' | 'musicPrevious'>;

/** Key codes (`KeyboardEvent.code`, so layouts do not matter) for each control. */
export type Bindings = Readonly<Record<BindingId, readonly string[]>>;

export const CONTROLS: readonly Control[] = ['throttle', 'brake', 'left', 'right', 'handbrake'];

export const DEFAULT_BINDINGS: Bindings = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  shiftDown: ['KeyQ'],
  shiftUp: ['KeyE'],
  reset: ['KeyR'],
  restart: ['Backspace'],
  camera: ['KeyC'],
  wipers: ['KeyT'],
  lights: ['KeyF'],
  voice: ['KeyV'],
  gearbox: ['KeyG'],
  mode: ['KeyM'],
  musicToggle: ['KeyP'],
  musicPrevious: ['KeyB'],
  musicNext: ['KeyN'],
};

export const BINDING_IDS = Object.keys(DEFAULT_BINDINGS) as BindingId[];

/** Puts `code` in a slot and removes it from wherever else it was used. */
export function rebind(bindings: Bindings, id: BindingId, slot: number, code: string): Bindings {
  const next = Object.fromEntries(
    BINDING_IDS.map((key) => [key, bindings[key].filter((c, i) => c !== code && !(key === id && i === slot))]),
  ) as Record<BindingId, string[]>;
  next[id].splice(slot, 0, code);
  return next;
}

export function findBinding(bindings: Bindings, code: string): BindingId | undefined {
  return BINDING_IDS.find((id) => bindings[id].includes(code));
}

/** Reads saved bindings, ignoring anything malformed. */
export function parseBindings(value: unknown): Bindings {
  if (typeof value !== 'object' || value === null) return DEFAULT_BINDINGS;
  const saved = value as Record<string, unknown>;
  return Object.fromEntries(
    BINDING_IDS.map((id) => {
      const codes = saved[id];
      return [id, Array.isArray(codes) && codes.every((c) => typeof c === 'string') ? codes : DEFAULT_BINDINGS[id]];
    }),
  ) as unknown as Bindings;
}

const NAMES: Readonly<Record<string, string>> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: '␣', Backspace: '⌫' };

export function keyName(code: string): string {
  return NAMES[code] ?? code.replace(/^(Key|Digit)/, '');
}
