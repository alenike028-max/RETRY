import { useEffect } from 'react';
import { AWARDS } from '../game/awards';
import { FREE } from '../game/event';
import type { Game } from '../game/game';
import { useGameStore } from '../state/store';
import { stageById } from '../world/customStage';
import { Gate, LevelUp, PlayerCard } from './Account';
import { GameContext, useGame, useText } from './context';
import { formatGap, formatTime } from './format';
import { HeatResult } from './Knockout';
import { LostTime } from './LostTime';
import { Podium } from './Podium';
import { PrizeName } from './Career';
import { FriendsButton, Standings } from './Friends';
import { Garage } from './Garage';
import { Hud } from './Hud';
import { Challenge, Invitation, Verdict } from './Duel';
import { RunRanking } from './Leaderboard';
import { Replay } from './Replay';
import { Scene } from './Scene';
import { LessonResults } from './School';
import { Settings, SettingsButton } from './Settings';
import { StageMap } from './StageMap';

/** Interface over the 3D view. */
export function App({ game }: { game: Game | null }) {
  const language = useGameStore((s) => s.profile.language);
  const panel = useGameStore((s) => s.panel);
  const ready = useGameStore((s) => !['loading', 'error', 'intro', 'replay'].includes(s.phase));
  const driving = useGameStore((s) => s.phase === 'running' || s.phase === 'countdown');
  const online = useGameStore((s) => s.event.kind === 'online');
  const atHome = useGameStore((s) => s.phase === 'menu' && !s.gate);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return (
    <GameContext value={game}>
      <Screen />
      {ready && !panel && <SettingsButton />}
      {atHome && !panel && <PlayerCard />}
      {driving && !panel && !online && <RestartButton />}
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
    case 'podium':
      return <Podium />;
    case 'replay':
      return <Replay />;
    default:
      return <Hud />;
  }
}

function Cover() {
  const text = useText();
  const started = useGame() !== null;
  const failed = useGameStore((s) => s.phase === 'error');
  const error = useGameStore((s) => s.error);
  return (
    <main className="cover" role={failed ? 'alert' : 'status'}>
      <p className="wordmark">RETRY</p>
      <p>{failed ? (started ? text.stopped : text.error) : text.loading}</p>
      {failed && (
        <>
          <p className="quiet">{started ? text.stoppedHint : text.errorHint}</p>
          <code>{error}</code>
          <button type="button" onClick={() => window.location.reload()}>{text.reload}</button>
        </>
      )}
    </main>
  );
}

function Title() {
  const text = useText();
  const game = useGame();
  const intro = useGameStore((s) => s.phase === 'intro');
  const gate = useGameStore((s) => s.gate);
  const profile = useGameStore((s) => s.profile);
  const stage = stageById(profile.stage);
  return (
    <main className={intro ? 'title intro' : 'title'} onClick={intro ? () => game?.act('confirm') : undefined}>
      <h1 className="wordmark" aria-label="RETRY">
        {[...'RETRY'].map((letter, i) => (
          <span key={i} style={{ animationDelay: `${0.25 + i * 0.11}s` }} aria-hidden="true">
            {letter}
          </span>
        ))}
      </h1>
      {!intro && gate && <Gate />}
      {!intro && !gate && (
        <>
          <Invitation />
          <nav className="title-actions">
            <button type="button" className="primary" onClick={() => void game?.play(FREE)}>
              {text.play}
            </button>
            <button type="button" onClick={() => game?.openGarage('career')}>
              {text.career}
            </button>
            <FriendsButton />
            <button type="button" onClick={() => game?.openGarage('cars')}>
              {text.gameMode}
            </button>
          </nav>
          <button type="button" className="next-stage" onClick={() => game?.openGarage('stages')}>
            <Scene spec={stage} />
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
  const free = useGameStore((s) => s.event.kind === 'free');
  const online = useGameStore((s) => s.event.kind === 'online');
  return (
    <main className="veil aside">
      <nav className="pause" aria-label={text.paused}>
        <h1>{text.paused}</h1>
        <button type="button" className="primary" autoFocus onClick={() => game?.resume()}>
          {text.resume}
        </button>
        {!online && (
          <button type="button" onClick={() => void game?.play()}>
            {text.restart}
          </button>
        )}
        {free ? (
          <button type="button" onClick={() => game?.openGarage('stages')}>
            {text.gameMode}
          </button>
        ) : (
          <button type="button" onClick={() => void game?.leaveRun()}>
            {text.leaveRun}
          </button>
        )}
        <button type="button" onClick={() => game?.openPanel('graphics')}>
          {text.graphics}
        </button>
        <button type="button" onClick={() => game?.openPanel('music')}>
          {text.music}
        </button>
        <button type="button" onClick={() => game?.openPanel('controls')}>
          {text.controls}
        </button>
      </nav>
    </main>
  );
}

function Results() {
  const text = useText();
  const game = useGame();
  const { phase, time, distance, record, splits, finished, payout, canReplay, event, lost } = useGameStore();
  const inCup = event.kind === 'cup';
  const inArena = event.kind === 'knockout';
  const online = event.kind === 'online';
  const again = online ? text.social.toLobby : inCup ? text.toService : inArena ? text.toBracket : text.again;
  if (event.kind === 'school') return <LessonResults />;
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
        {inArena && <HeatResult />}
        <Verdict time={phase === 'finished' ? time : null} />
        {record && <p className="record">{text.record}</p>}
        <LevelUp />
        {payout && payout.credits > 0 && (
          <p>
            +{payout.credits} {text.creditsUnit}
            {payout.style > 0 && `, ${text.style.toLowerCase()} ${payout.style}`}
          </p>
        )}
        {payout?.awards.map((id) => (
          <p key={id} className="won">
            {text.awardWon}: <strong>{text.award[id][0]}</strong>, +{AWARDS.find((a) => a.id === id)?.credits} {text.creditsUnit}
            <PrizeName id={id} />
          </p>
        ))}
        {payout?.place && (
          <p className="record">
            {text.finalPlace}: {payout.place}°, +{payout.prize} {text.creditsUnit}
          </p>
        )}
        {payout?.place && !(inArena && payout.place > 2) ? (
          <button type="button" className="primary" autoFocus onClick={() => void game?.celebrate()}>
            {text.toPodium}
          </button>
        ) : (
          <button type="button" className="primary" autoFocus onClick={() => (online ? game?.openGarage('friends') : inArena ? game?.openGarage('career') : void game?.play())}>
            {again}
          </button>
        )}
        {canReplay && (
          <button type="button" onClick={() => void game?.watchReplay()}>
            {text.watchReplay}
          </button>
        )}
        {!inCup && !inArena && !online && finished?.ghost && <Challenge run={finished} />}
        {!inCup && !inArena && !online && (
          <button type="button" onClick={() => game?.openGarage(event.kind === 'daily' ? 'career' : 'stages')}>
            {event.kind === 'daily' ? text.career : text.gameMode}
          </button>
        )}
        <button type="button" onClick={() => void game?.leaveRun()}>
          {text.menu}
        </button>
      </section>
      {lost && <LostTime {...lost} />}
      {online && <Standings />}
      {finished?.ranked && <RunRanking run={finished} />}
    </main>
  );
}
