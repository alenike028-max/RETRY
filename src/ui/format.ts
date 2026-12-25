import { CAR } from '../physics/config';

export function gearLabel(gear: number): string {
  if (gear < 0) return 'R';
  return gear === 0 ? 'N' : String(gear);
}

export function speedKmh(speed: number): number {
  return Math.round(Math.abs(speed) * 3.6);
}

export function revFraction(rpm: number): number {
  return Math.min(1, Math.max(0, rpm / CAR.engine.maxRpm));
}

/** Minutes, seconds, and hundredths, cut rather than rounded like a real stopwatch. */
export function formatTime(seconds: number): string {
  const cs = Math.floor(seconds * 100 + 1e-6);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${Math.floor(cs / 6000)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}

/** Length of a song, such as 3:07. */
export function formatLength(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Signed difference in seconds, such as −1.24 or +0.30. */
export function formatGap(seconds: number): string {
  return `${seconds <= 0 ? '−' : '+'}${Math.abs(seconds).toFixed(2)}`;
}
