import type { DriveInput, Vehicle } from '../src/physics/vehicle';
import type { Stage } from '../src/world/stage';

/** Cautious scripted driver: aims at a point ahead and slows down for bends. */
export function followRoad(stage: Stage, car: Vehicle): { input: Partial<DriveInput>; distance: number } {
  const { route } = stage;
  const p = car.body.translation();
  const near = route.nearest(p.x, p.z);
  const v = Math.max(car.speed, 1);
  const ahead = Math.min(route.count - 1, Math.round(near.index + 5 + v * 0.5));
  const r = car.body.rotation();
  const fx = 2 * (r.x * r.z + r.w * r.y);
  const fz = 1 - 2 * (r.x * r.x + r.y * r.y);
  const dx = route.x(ahead) - p.x;
  const dz = route.z(ahead) - p.z;
  const error = Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz);
  let wanted = 18;
  for (let i = near.index; i < Math.min(near.index + 45, route.count); i += 5) {
    wanted = Math.min(wanted, Math.sqrt(3 / Math.max(Math.abs(route.curvature(i)), 1e-4)) + 1);
  }
  return {
    input: { steer: Math.max(-1, Math.min(1, -error * 3)), throttle: v < wanted ? 0.7 : 0, brake: v > wanted + 1.5 ? 0.5 : 0 },
    distance: near.distance,
  };
}
