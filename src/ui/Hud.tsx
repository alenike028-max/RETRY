import { useGameStore } from '../state/store';
import { gearLabel, revFraction, speedKmh } from './format';
import type { Strings } from './i18n';

const SEGMENTS = 24;
/** Fraction of maximum revs where the bar turns red. */
const RED_FROM = 0.88;

export function Hud({ text }: { text: Strings }) {
  return (
    <>
      <Status text={text} />
      <Diagnostics text={text} />
      <Instruments />
    </>
  );
}

function Status({ text }: { text: Strings }) {
  const surface = useGameStore((s) => s.surface);
  const mode = useGameStore((s) => s.mode);
  const automatic = useGameStore((s) => s.automatic);
  return (
    <div className="status">
      <p className="surface" data-surface={surface}>
        {text.surfaces[surface]}
      </p>
      <p>
        {text.modes[mode]}, {(automatic ? text.automatic : text.manual).toLowerCase()}
      </p>
    </div>
  );
}

function Diagnostics({ text }: { text: Strings }) {
  const fps = useGameStore((s) => s.fps);
  const backend = useGameStore((s) => s.backend);
  const padConnected = useGameStore((s) => s.padConnected);
  return (
    <div className="diagnostics">
      <p>
        {fps} fps, {backend}
      </p>
      {padConnected && <p>{text.padReady}</p>}
      <p>{text.hintBar}</p>
    </div>
  );
}

function Instruments() {
  const speed = useGameStore((s) => speedKmh(s.speed));
  const gear = useGameStore((s) => gearLabel(s.gear));
  const lit = useGameStore((s) => Math.round(revFraction(s.rpm) * SEGMENTS));
  return (
    <div className="instruments">
      <div className="revs" aria-hidden="true">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <i key={i} className={`${i < lit ? 'on' : ''} ${i >= SEGMENTS * RED_FROM ? 'red' : ''}`} />
        ))}
      </div>
      <p className="speed">
        {speed}
        <small>km/h</small>
      </p>
      <p className="gear">{gear}</p>
    </div>
  );
}
