export interface WheelConfig {
  readonly x: number;
  readonly z: number;
  readonly front: boolean;
}

/**
 * Vehicle frame: +Y up, +Z forward, +X left. The origin is the centre of mass.
 * Values describe a fictional modern four-wheel-drive rally hatchback.
 */
export const CAR = {
  mass: 1280,
  /** Principal moments of inertia (pitch, yaw, roll) in kg m^2. */
  inertia: { x: 1750, y: 1950, z: 560 },
  wheels: [
    { x: 0.79, z: 1.24, front: true },
    { x: -0.79, z: 1.24, front: true },
    { x: 0.79, z: -1.3, front: false },
    { x: -0.79, z: -1.3, front: false },
  ] as readonly WheelConfig[],
  wheelRadius: 0.32,
  wheelInertia: 1.1,
  suspension: {
    /** Height of the strut top above the centre of mass. */
    mountY: 0.3,
    /** Distance from strut top to wheel centre at full droop. */
    restLength: 0.53,
    travel: 0.26,
    spring: 33000,
    damperBump: 3300,
    damperRebound: 4300,
    antiRoll: 9000,
    bumpStop: 160000,
  },
  engine: {
    idleRpm: 1000,
    maxRpm: 7600,
    launchRpm: 3800,
    inertia: 0.12,
    /** Full-throttle torque curve as [rpm, Nm]. */
    torque: [
      [1000, 170],
      [2000, 270],
      [3000, 385],
      [4000, 425],
      [5000, 415],
      [6000, 370],
      [7000, 310],
      [7600, 265],
    ] as readonly (readonly [number, number])[],
  },
  gearbox: {
    /** Overall ratios including the final drive. Index 0 is first gear. */
    ratios: [15.2, 10.7, 8.0, 6.1, 4.8],
    reverse: 14.5,
    efficiency: 0.88,
    shiftTime: 0.11,
  },
  /** Viscous coupling between left/right and front/rear wheels. */
  diff: { axle: 55, axleMax: 500, centre: 45, centreMax: 600 },
  brakes: { front: 2300, rear: 1500, handbrake: 3200 },
  maxSteer: 0.62,
  aero: { drag: 0.55, lift: 0.75 },
  /** Chassis collider half extents and offset from the centre of mass. */
  collider: { hx: 0.86, hy: 0.36, hz: 1.95, y: 0.28 },
} as const;

export const WHEELBASE = 2.54;
export const GRAVITY = 9.81;
export const NOMINAL_LOAD = (CAR.mass * GRAVITY) / 4;
