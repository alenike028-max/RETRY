import { useMemo } from 'react';
import { Route, START_INDEX } from '../world/route';
import type { StageSpec } from '../world/stages';

export interface StageShape {
  readonly path: string;
  readonly viewBox: string;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
  readonly bends: number;
  readonly size: number;
}

/** Outline of a stage from above. North, which is +Z, points right so long stages fit wide panels. */
function outline(spec: StageSpec): StageShape {
  const route = new Route(spec);
  if (spec.endless) route.extend(3000);
  const to = spec.endless ? 2900 : START_INDEX + spec.length;
  const points: [number, number][] = [];
  for (let i = START_INDEX; i <= to; i += 12) points.push([route.z(i), route.x(i)]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(x1 - x0, (y1 - y0) * 2);
  const pad = size * 0.05;
  return {
    path: points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(0)} ${y.toFixed(0)}`).join(''),
    viewBox: `${x0 - pad} ${y0 - pad} ${x1 - x0 + pad * 2} ${y1 - y0 + pad * 2}`,
    start: points[0] ?? [0, 0],
    end: points.at(-1) ?? [0, 0],
    bends: route.notes.filter((n) => n.index < to && ['left', 'right', 'hairpin'].includes(n.kind)).length,
    size,
  };
}

const known = new Map<string, StageShape>();

export function useStageShape(spec: StageSpec): StageShape {
  return useMemo(() => {
    const shape = known.get(`${spec.id}:${spec.seed}`) ?? outline(spec);
    known.set(`${spec.id}:${spec.seed}`, shape);
    return shape;
  }, [spec]);
}

/** The stage in pieces, each with a class of its own. */
export function PaintedMap({ spec, pieces }: { spec: StageSpec; pieces: readonly { readonly from: number; readonly to: number; readonly tone: string }[] }) {
  const { viewBox, start, size } = useStageShape(spec);
  const paths = useMemo(() => {
    const route = new Route(spec);
    return pieces.map(({ from, to, tone }) => {
      const points: string[] = [];
      for (let i = from; i < to + 8; i += 8) points.push(`${route.z(Math.min(i, to)).toFixed(0)} ${route.x(Math.min(i, to)).toFixed(0)}`);
      return { tone, from, path: `M${points.join('L')}` };
    });
  }, [spec, pieces]);
  return (
    <svg viewBox={viewBox} className="painted-map" aria-hidden="true">
      {paths.map((p) => (
        <path key={p.from} d={p.path} className={p.tone} />
      ))}
      <circle cx={start[0]} cy={start[1]} r={size * 0.014} />
    </svg>
  );
}

export function StageMap({ spec }: { spec: StageSpec }) {
  const { path, viewBox, start, end, size } = useStageShape(spec);
  return (
    <svg viewBox={viewBox} className="stage-map" aria-hidden="true" key={`${spec.id}:${spec.seed}`}>
      <path d={path} pathLength={1} className={spec.endless ? 'endless' : ''} />
      <circle cx={start[0]} cy={start[1]} r={size * 0.014} className="start" />
      {!spec.endless && <circle cx={end[0]} cy={end[1]} r={size * 0.014} />}
    </svg>
  );
}
