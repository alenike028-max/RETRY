import { useState } from 'react';
import { type ReplayCamera, useGameStore } from '../state/store';
import { useGame, useText } from './context';
import { formatLength } from './format';

const CAMERAS: readonly ReplayCamera[] = ['auto', 'trackside', 'helicopter', 'drone', 'onboard', 'free'];
const RATES = [0, 0.25, 1, 3] as const;

/** Controls under a replay. The picture itself is the show, so they can be hidden. */
export function Replay() {
  const text = useText();
  const game = useGame();
  const replay = useGameStore((s) => s.replay);
  const [hidden, setHidden] = useState(false);
  if (!replay) return null;
  const { time, length, camera, rate } = replay;
  if (hidden) return <button type="button" className="replay-show" aria-label={text.showControls} title={text.showControls} onClick={() => setHidden(false)} />;
  return (
    <main className="replay">
      <p className="live">{text.replay}</p>
      <div className="replay-bar">
        <progress max={length} value={time} aria-label={text.time} />
        <span>
          {formatLength(time)} / {formatLength(length)}
        </span>
        <div className="options" role="group" aria-label={text.cameraName}>
          {CAMERAS.map((c) => (
            <button key={c} type="button" aria-pressed={c === camera} onClick={() => game?.setReplay({ camera: c })}>
              {text.shot[c]}
            </button>
          ))}
        </div>
        <div className="options" role="group" aria-label={text.speedName}>
          {RATES.map((r) => (
            <button key={r} type="button" aria-pressed={r === rate} onClick={() => game?.setReplay({ rate: r })}>
              {r === 0 ? text.still : `${r}×`}
            </button>
          ))}
        </div>
        <div className="options">
          <button type="button" onClick={() => game?.takePhoto()}>{text.savePhoto}</button>
          <button type="button" onClick={() => setHidden(true)}>{text.hideControls}</button>
          <button type="button" onClick={() => game?.leaveReplay()}>
            <kbd>Esc</kbd> {text.results}
          </button>
        </div>
        {camera === 'free' && <p className="quiet">{text.freeHint}</p>}
      </div>
    </main>
  );
}
