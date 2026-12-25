import { useState } from 'react';
import { type FinishedRun } from '../online/leaderboard';
import { linkTo, sendDuel } from '../online/duel';
import { useGameStore } from '../state/store';
import { stageById } from '../world/customStage';
import { useGame, useText } from './context';
import { formatGap, formatTime } from './format';
import { NameForm } from './Leaderboard';

/** An invitation that came with the link, on the title page. */
export function Invitation() {
  const text = useText();
  const game = useGame();
  const duel = useGameStore((s) => s.duel);
  if (!duel) return null;
  if (duel === 'gone') {
    return <p className="invitation">{text.duel.gone}</p>;
  }
  return (
    <section className="invitation" onClick={(e) => e.stopPropagation()}>
      <h2>{text.duel.invites.replace('{name}', duel.name)}</h2>
      <p>
        {stageById(duel.stage).name}, {text.weather[duel.weather].toLowerCase()}, <strong>{formatTime(duel.time)}</strong>
      </p>
      <button type="button" className="primary" onClick={() => void game?.play({ kind: 'duel', duel })}>
        {text.duel.accept}
      </button>
    </section>
  );
}

/** Who won, after a duel. */
export function Verdict({ time }: { time: number | null }) {
  const text = useText();
  const event = useGameStore((s) => s.event);
  if (event.kind !== 'duel') return null;
  const { name, time: target } = event.duel;
  const won = time !== null && time < target;
  return (
    <p className={won ? 'record' : 'quiet'}>
      {won ? text.duel.won.replace('{name}', name) : text.duel.lost.replace('{name}', name)} {name}: {formatTime(target)}
      {time !== null && ` (${formatGap(time - target)})`}
    </p>
  );
}

/** Turns a finished run into a link for a friend. */
export function Challenge({ run }: { run: FinishedRun }) {
  const { duel, builder } = useText();
  const { driverName: name, driverId: id } = useGameStore((s) => s.profile);
  const [state, setState] = useState<'idle' | 'naming' | 'sending' | 'failed' | 'copied' | 'ready'>('idle');
  const [link, setLink] = useState('');
  const send = async (): Promise<void> => {
    const { driverName, driverId } = useGameStore.getState().profile;
    if (!driverName) {
      setState('naming');
      return;
    }
    setState('sending');
    const code = await sendDuel(run, { name: driverName, id: driverId });
    if (code) setLink(linkTo(code, window.location.origin));
    setState(code ? 'ready' : 'failed');
  };
  if (state === 'naming' && !name) return <NameForm onDone={() => void send()} />;
  if (link) {
    return (
      <div className="challenge">
        <p>{duel.share}</p>
        <input readOnly value={link} aria-label={duel.link} onFocus={(e) => e.target.select()} />
        <button type="button" className="primary" onClick={() => void navigator.clipboard.writeText(link).then(() => setState('copied'), () => undefined)}>
          {state === 'copied' ? builder.copied : duel.copy}
        </button>
      </div>
    );
  }
  return (
    <>
      <button type="button" disabled={state === 'sending' || (name !== '' && id === '')} onClick={() => void send()}>
        {state === 'sending' ? duel.sending : duel.challenge}
      </button>
      {state === 'failed' && <p className="quiet">{duel.failed}</p>}
    </>
  );
}
