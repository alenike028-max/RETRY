/** One-shot commands, as opposed to the continuous driving input. */
export type Action =
  | 'shiftUp'
  | 'shiftDown'
  | 'reset'
  | 'camera'
  | 'mode'
  | 'gearbox'
  | 'wipers'
  | 'lights'
  | 'voice'
  | 'restart'
  | 'musicToggle'
  | 'musicNext'
  | 'musicPrevious'
  | 'pause'
  | 'confirm';

/** Indices follow the W3C "standard" gamepad layout. */
export const PAD_ACTIONS: Readonly<Record<number, Action>> = {
  0: 'confirm',
  1: 'reset',
  2: 'wipers',
  3: 'camera',
  4: 'shiftDown',
  5: 'shiftUp',
  8: 'mode',
  9: 'pause',
  12: 'lights',
  13: 'restart',
  14: 'musicPrevious',
  15: 'musicNext',
};
