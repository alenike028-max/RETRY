export type DrivingMode = 'arcade' | 'simcade';

export interface Assists {
  /** Multiplier on tyre grip. */
  readonly grip: number;
  /** 0..1: how much the front wheels follow the direction of travel. */
  readonly counterSteer: number;
  /** 0..1: how strictly drive torque is held at the grip limit. */
  readonly tractionControl: number;
  /** 0..1: how strictly brake torque is held at the grip limit. */
  readonly abs: number;
  /** 0..1: strength of the yaw stabiliser. */
  readonly stability: number;
}

export const ASSISTS: Readonly<Record<DrivingMode, Assists>> = {
  arcade: { grip: 1.18, counterSteer: 0.85, tractionControl: 0.85, abs: 1, stability: 0.6 },
  simcade: { grip: 1, counterSteer: 0.45, tractionControl: 0, abs: 0.5, stability: 0 },
};
