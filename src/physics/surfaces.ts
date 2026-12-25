export type SurfaceId = 'asphalt' | 'gravel' | 'mud' | 'snow' | 'grass' | 'sand' | 'water';

export interface Surface {
  /** Peak friction coefficient at nominal load. */
  readonly mu: number;
  /** Longitudinal slip ratio at peak grip. */
  readonly slipPeakLong: number;
  /** Tangent of the slip angle at peak grip. */
  readonly slipPeakLat: number;
  /** Curve shape: higher values lose more grip once sliding. Must be in (1, 2). */
  readonly shape: number;
  /** Rolling resistance coefficient. */
  readonly rolling: number;
  /** Amplitude of small bumps, in metres. */
  readonly roughness: number;
}

/**
 * Loose surfaces peak at larger slip and fall off gently, so they reward
 * sliding. Asphalt peaks early and punishes it.
 */
export const SURFACES: Readonly<Record<SurfaceId, Surface>> = {
  asphalt: { mu: 1.08, slipPeakLong: 0.09, slipPeakLat: 0.13, shape: 1.35, rolling: 0.012, roughness: 0.001 },
  gravel: { mu: 0.76, slipPeakLong: 0.18, slipPeakLat: 0.24, shape: 1.15, rolling: 0.028, roughness: 0.009 },
  mud: { mu: 0.6, slipPeakLong: 0.24, slipPeakLat: 0.3, shape: 1.1, rolling: 0.065, roughness: 0.014 },
  snow: { mu: 0.48, slipPeakLong: 0.16, slipPeakLat: 0.2, shape: 1.2, rolling: 0.03, roughness: 0.005 },
  grass: { mu: 0.56, slipPeakLong: 0.2, slipPeakLat: 0.25, shape: 1.15, rolling: 0.05, roughness: 0.018 },
  sand: { mu: 0.62, slipPeakLong: 0.26, slipPeakLat: 0.32, shape: 1.08, rolling: 0.07, roughness: 0.008 },
  /** A ford: stony bed under shallow water. */
  water: { mu: 0.6, slipPeakLong: 0.18, slipPeakLat: 0.24, shape: 1.15, rolling: 0.06, roughness: 0.016 },
};
