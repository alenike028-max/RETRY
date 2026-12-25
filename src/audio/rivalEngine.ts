import type { EngineInput } from './engineSynth';

/** Speed in m/s at which each gear runs out of revs. */
const TOPS = [13, 20, 27.5, 36, 46, 62];
const IDLE = 1150;
const REDLINE = 7300;
/** Metres beyond which another car is not heard. */
export const EARSHOT = 150;

/** What the engine of a car seen from outside is doing. */
export function rivalEngine(speed: number, acceleration: number): EngineInput {
  const pace = Math.abs(speed);
  const top = TOPS.find((t) => pace < t * 0.97) ?? TOPS[TOPS.length - 1] ?? 1;
  const working = pace > 0.5;
  return {
    rpm: working ? Math.max(IDLE, REDLINE * Math.min(1, pace / top)) : IDLE,
    throttle: !working ? 0 : acceleration > -0.8 ? 0.55 + 0.45 * Math.min(1, Math.max(0, acceleration / 3)) : 0,
    speed: pace, shifting: false, misfire: 0, level: 1,
  };
}

/** Loudness by distance, from 0 to 1. */
export const loudnessAt = (metres: number): number => (metres >= EARSHOT ? 0 : (8 / (8 + metres)) * (1 - metres / EARSHOT));
