import type { DriveInput } from '../physics/vehicle';

/** Combines two devices. The stronger request wins on every control. */
export function mergeDrive(a: DriveInput, b: DriveInput): DriveInput {
  return {
    steer: Math.abs(a.steer) >= Math.abs(b.steer) ? a.steer : b.steer,
    throttle: Math.max(a.throttle, b.throttle),
    brake: Math.max(a.brake, b.brake),
    handbrake: Math.max(a.handbrake, b.handbrake),
  };
}
