import type { Damage } from '../physics/damage';
import type { CarHealth, MiniMap } from '../state/store';
import type { PaceNote } from '../world/route';
import type { Stage } from '../world/stage';

const LOOK_AHEAD = 520;
const LOOK_BEHIND = 60;

export function healthOf(damage: Damage): CarHealth {
  const { panels, engine, wheels, parts } = damage;
  return {
    ...panels,
    engine,
    lamps: damage.lamps.map((l) => l < 1),
    wheels: wheels.map(({ level, attached, flat }) => ({ level, attached, flat })),
    parts: Object.fromEntries(Object.entries(parts).map(([id, p]) => [id, p.state])) as CarHealth['parts'],
  };
}

/** The road ahead seen from above, turned so that it leaves the car upward. */
export function drawMap({ stage, index }: { stage: Stage; index: number }): MiniMap {
  const { route } = stage;
  const h = route.headingAt(index + 12);
  const [x0, z0] = [route.x(index), route.z(index)];
  const turn = (i: number): { x: number; y: number } => {
    const [dx, dz] = [route.x(i) - x0, route.z(i) - z0];
    // World +X is to the left when looking along +Z.
    return { x: -(dx * Math.cos(h) - dz * Math.sin(h)), y: -(dx * Math.sin(h) + dz * Math.cos(h)) };
  };
  const to = Math.min(route.count - 1, index + LOOK_AHEAD, stage.finish);
  let path = '';
  for (let i = Math.max(0, index - LOOK_BEHIND); i <= to; i += 8) {
    const p = turn(i);
    path += `${path ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }
  const special = (n: PaceNote): boolean => n.kind !== 'left' && n.kind !== 'right';
  const marks = route.notes
    .filter((n) => n.index > index - 10 && n.index < to && special(n))
    .map((n) => ({ ...turn(n.index + n.length / 2), kind: n.kind }));
  return { path, marks };
}
