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
