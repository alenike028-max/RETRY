import type { Surface } from './surfaces';

/** Below this speed (m/s) slip is computed against a fixed reference to stay finite. */
export const LOW_SPEED_REFERENCE = 3;

/**
 * Normalised grip curve (simplified Magic Formula).
 * Returns 0 at zero slip, 1 at `rho === 1`, then falls toward sin(shape * PI / 2).
 */
export function gripCurve(rho: number, shape: number): number {
  const stiffness = Math.tan(Math.PI / (2 * shape));
  return Math.sin(shape * Math.atan(stiffness * rho));
}

/** Friction coefficient after load sensitivity: heavily loaded tyres grip relatively less. */
export function loadedFriction(mu: number, load: number, nominalLoad: number): number {
  const factor = 1 - 0.12 * (load / nominalLoad - 1);
  return mu * Math.min(1.1, Math.max(0.7, factor));
}

export interface TireState {
  /** Combined slip, normalised so 1 is peak grip. */
  rho: number;
  /** Friction limit, in newtons. */
  limit: number;
  /** Longitudinal force per m/s of slip velocity. */
  stiffnessLong: number;
  /** Lateral force per m/s of slip velocity. */
  stiffnessLat: number;
}

/**
 * Combined-slip tyre model expressed as secant stiffnesses. Expressing forces
 * this way lets the wheel spin equation be solved implicitly, which stays
 * stable at any speed including standstill.
 */
export function evaluateTire(
  surface: Surface,
  grip: number,
  load: number,
  nominalLoad: number,
  velLong: number,
  velLat: number,
  wheelSurfaceSpeed: number,
): TireState {
  const reference = Math.max(Math.abs(velLong), Math.abs(wheelSurfaceSpeed), LOW_SPEED_REFERENCE);
  const slipLong = (wheelSurfaceSpeed - velLong) / reference / surface.slipPeakLong;
  const slipLat = -velLat / reference / surface.slipPeakLat;
  const rho = Math.hypot(slipLong, slipLat);
  const limit = loadedFriction(surface.mu * grip, load, nominalLoad) * load;
  const safeRho = Math.max(rho, 1e-4);
  const forcePerSlip = (limit * gripCurve(safeRho, surface.shape)) / safeRho;
  return {
    rho,
    limit,
    stiffnessLong: forcePerSlip / (surface.slipPeakLong * reference),
    stiffnessLat: forcePerSlip / (surface.slipPeakLat * reference),
  };
}
