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
  /** 0..1: how much engine torque is kept back while the tyres are busy turning. */
  readonly cornering: number;
  /** Slide angle in radians beyond which the car is pulled straight, and how firmly. The handbrake overrides it. */
  readonly slide: number;
  readonly straighten: number;
}

export const ASSISTS: Readonly<Record<DrivingMode, Assists>> = {
  arcade: { grip: 1.46, counterSteer: 0.6, tractionControl: 1, abs: 1, stability: 0.9, cornering: 0.7, slide: 0.06, straighten: 1 },
  simcade: { grip: 1.04, counterSteer: 0.6, tractionControl: 0, abs: 0.5, stability: 0, cornering: 0, slide: 0.34, straighten: 0.3 },
};
