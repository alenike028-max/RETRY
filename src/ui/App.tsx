import { useEffect } from 'react';
import type { Game } from '../game/game';
import { useGameStore } from '../state/store';
import { OPEN_WORLD, STAGES } from '../world/stages';
import { GameContext, useGame, useText } from './context';
import { formatGap, formatTime } from './format';
import { Garage } from './Garage';
import { Hud } from './Hud';
import { RunRanking } from './Leaderboard';
import { Settings, SettingsButton } from './Settings';
import { StageMap } from './StageMap';

/** Interface over the 3D view. */
export function App({ game }: { game: Game | null }) {
  const language = useGameStore((s) => s.profile.language);
  const panel = useGameStore((s) => s.panel);
  const ready = useGameStore((s) => !['loading', 'error', 'intro'].includes(s.phase));
  const driving = useGameStore((s) => s.phase === 'running' || s.phase === 'countdown');
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return (
    <GameContext value={game}>
      <Screen />
      {ready && !panel && <SettingsButton />}
      {driving && !panel && <RestartButton />}
      {panel && <Settings page={panel} />}
    </GameContext>
  );
}

function RestartButton() {
  const text = useText();
  const game = useGame();
  return (
    <button type="button" className="cog again" aria-label={text.restart} title={text.restart} onClick={() => void game?.play()}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5.2 9.2A7.4 7.4 0 1 1 4.6 13M4.6 4.4V9.4H9.6" />
      </svg>
    </button>
  );
}

function Screen() {
  const phase = useGameStore((s) => s.phase);
  switch (phase) {
    case 'loading':
    case 'error':
      return <Cover />;
    case 'intro':
    case 'menu':
      return <Title />;
    case 'garage':
      return <Garage />;
    case 'paused':
      return <Pause />;
    case 'finished':
    case 'retired':
      return <Results />;
    default:
      return <Hud />;
  }
}

function Cover() {
  const text = useText();
  const failed = useGameStore((s) => s.phase === 'error');
  const error = useGameStore((s) => s.error);
  return (
    <main className="cover" role={failed ? 'alert' : 'status'}>
      <p className="wordmark">RETRY</p>
      <p>{failed ? text.error : text.loading}</p>
      {failed && (
        <>
          <p className="quiet">{text.errorHint}</p>
          <code>{error}</code>
        </>
      )}
    </main>
  );
}

function Title() {
  const text = useText();
  const game = useGame();
  const intro = useGameStore((s) => s.phase === 'intro');
  const profile = useGameStore((s) => s.profile);
  const stage = STAGES.find((s) => s.id === profile.stage) ?? OPEN_WORLD;
  return (
    <main className={intro ? 'title intro' : 'title'} onClick={intro ? () => game?.act('confirm') : undefined}>
      <h1 className="wordmark" aria-label="RETRY">
        {[...'RETRY'].map((letter, i) => (
          <span key={i} style={{ animationDelay: `${0.25 + i * 0.11}s` }} aria-hidden="true">
            {letter}
          </span>
        ))}
      </h1>
      {!intro && (
        <>
          <nav className="title-actions">
            <button type="button" className="primary" onClick={() => void game?.play()}>
              {text.play}
            </button>
            <button type="button" onClick={() => game?.openGarage('cars')}>
              {text.gameMode}
            </button>
          </nav>
          <button type="button" className="next-stage" onClick={() => game?.openGarage('stages')}>
            <span className="quiet">{text.nextStage}</span>
            <strong>{stage.name}</strong>
            <span>
              {stage.endless ? text.endless : `${stage.length / 1000} km`}, {text.weather[profile.weather].toLowerCase()}
            </span>
            <StageMap spec={stage} />
          </button>
        </>
      )}
    </main>
  );
}

function Pause() {
  const text = useText();
  const game = useGame();
  return (
    <main className="veil">
      <nav className="pause" aria-label={text.paused}>
        <h1>{text.paused}</h1>
        <button type="button" className="primary" autoFocus onClick={() => game?.resume()}>
          {text.resume}
        </button>
        <button type="button" onClick={() => void game?.play()}>
          {text.restart}
        </button>
        <button type="button" onClick={() => game?.openGarage('stages')}>
          {text.gameMode}
        </button>
        <button type="button" onClick={() => game?.openPanel('music')}>
          {text.music}
        </button>
        <button type="button" onClick={() => game?.openPanel('controls')}>
          {text.controls}
        </button>
        <button type="button" onClick={() => game?.openPanel('graphics')}>
          {text.graphics}
        </button>
      </nav>
    </main>
  );
}

function Results() {
  const text = useText();
  const game = useGame();
  const { phase, time, distance, record, splits, finished } = useGameStore();
  return (
    <main className="veil results">
      <section className="pause">
        <h1>{phase === 'finished' ? text.finished : text.retired}</h1>
        {phase === 'retired' && <p className="quiet">{text.retiredHint}</p>}
        <dl className="result">
          <div>
            <dt>{text.time}</dt>
            <dd>{formatTime(time)}</dd>
          </div>
          <div>
            <dt>{text.distance}</dt>
            <dd>{(distance / 1000).toFixed(2)} km</dd>
          </div>
        </dl>
        {splits.length > 0 && (
          <table className="splits">
            <caption>{text.sections}</caption>
            <tbody>
              {splits.slice(-8).map((s) => (
                <tr key={s.number}>
                  <th scope="row">{s.number + 1}</th>
                  <td>{formatTime(s.time)}</td>
                  <td className={s.gap === null || s.gap <= 0 ? 'faster' : 'slower'}>{s.gap === null ? '' : formatGap(s.gap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {record && <p className="record">{text.record}</p>}
        <button type="button" className="primary" autoFocus onClick={() => void game?.play()}>
          {text.again}
        </button>
        <button type="button" onClick={() => game?.openGarage('stages')}>
          {text.gameMode}
        </button>
        <button type="button" onClick={() => void game?.leaveRun()}>
          {text.menu}
        </button>
      </section>
      {finished && <RunRanking run={finished} />}
    </main>
  );
}
