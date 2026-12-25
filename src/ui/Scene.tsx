import type { ReactNode } from 'react';
import type { StageSpec } from '../world/stages';
import { sceneOf } from './scenes';

/** A photograph of the place, behind whatever is put on it. */
export function Scene({ spec, className = '', children }: { spec: StageSpec; className?: string; children?: ReactNode }) {
  return (
    <div className={`scene ${className}`} style={{ backgroundImage: `url(/scenes/${sceneOf(spec)}.webp)` }}>
      {children}
    </div>
  );
}
