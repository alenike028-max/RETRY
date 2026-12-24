/** One-shot commands, as opposed to the continuous driving input. */
export type Action =
  | 'shiftUp'
  | 'shiftDown'
  | 'reset'
  | 'camera'
  | 'mode'
  | 'gearbox'
  | 'language'
  | 'help'
  | 'pause'
  | 'confirm'
  | 'sector1'
  | 'sector2'
  | 'sector3'
  | 'sector4';

/** Keyed by physical position (`KeyboardEvent.code`), so layouts do not matter. */
export const KEY_ACTIONS: Readonly<Record<string, Action>> = {
  KeyE: 'shiftUp',
  KeyQ: 'shiftDown',
  KeyR: 'reset',
  KeyC: 'camera',
  KeyM: 'mode',
  KeyG: 'gearbox',
  KeyL: 'language',
  KeyH: 'help',
  KeyP: 'pause',
  Escape: 'pause',
  Enter: 'confirm',
  Digit1: 'sector1',
  Digit2: 'sector2',
  Digit3: 'sector3',
  Digit4: 'sector4',
};

/** Indices follow the W3C "standard" gamepad layout. */
export const PAD_ACTIONS: Readonly<Record<number, Action>> = {
  1: 'reset',
  3: 'camera',
  4: 'shiftDown',
  5: 'shiftUp',
  8: 'mode',
  9: 'pause',
};
