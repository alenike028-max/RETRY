import { useState } from 'react';
import { carById } from '../game/cars';
import { bracket, knockoutPrize, opponentOf, outcome, ROUNDS } from '../game/knockout';
import type { LevelId } from '../game/legs';
import { useGameStore } from '../state/store';
import { Difficulty } from './Career';
import { useGame, useText } from './context';
import { formatTime } from './format';

/** The knock-out on the career page: the invitation, or its bracket. */
export function Knockout() {
  const text = useText();
  const game = useGame();
  const state = useGameStore((s) => s.profile.knockout);
  const car = useGameStore((s) => carById(s.profile.car).name);
  const best = useGameStore((s) => s.profile.trophies.arena);
  const [level, setLevel] = useState<LevelId>(state?.level ?? 'pro');
  const [leaving, setLeaving] = useState(false);
  const end = state && outcome(state);
  const round = state && !end ? ROUNDS[state.next] : undefined;
  return (
    <section className="card knockout">
      <h1>{text.knockout}</h1>
      <p className="quiet">{text.knockoutNote}</p>
      {!state && (
        <>
          <Difficulty value={level} onChange={setLevel} />
          <p>
            {text.firstPrize}: {knockoutPrize(3, level)} {text.creditsUnit}. {text.cupCar}: {car}
            {best !== undefined && `. ${text.bestPlace}: ${best}°`}
          </p>
          <div className="knockout-actions">
            <button type="button" className="primary" onClick={() => game?.startKnockout(level)}>
              {text.enter}
            </button>
          </div>
        </>
      )}
      {state && (
        <>
          <Bracket />
          {end && (
            <p className="record">
              {text.finalPlace}: {end.place}°, +{end.prize} {text.creditsUnit}
            </p>
          )}
          <div className="knockout-actions">
            {end ? (
              <button type="button" className="primary" onClick={() => game?.startKnockout(level)}>
                {text.newKnockout}
              </button>
            ) : (
              <button type="button" className="primary" onClick={() => void game?.play({ kind: 'knockout' })}>
                {text.driveHeat}
              </button>
            )}
            {round && (
              <span>
                {text.against} {opponentOf(state)}, {text.weather[round.weather].toLowerCase()}. {carById(state.car).name}{state.level && `, ${text.difficultyName[state.level]}`}
              </span>
            )}
            <button type="button" className="leave" onClick={() => (end || leaving ? game?.leaveKnockout() : setLeaving(true))} onBlur={() => setLeaving(false)}>
              {end ? text.otherCups : leaving ? text.confirmDelete : text.leaveCup}
            </button>
          </div>
          {!end && state.retries > 0 && <p className="quiet">{text.knockoutRetries}</p>}
        </>
      )}
    </section>
  );
}

function Bracket() {
  const text = useText();
  const state = useGameStore((s) => s.profile.knockout);
  if (!state) return null;
  return (
    <div className="bracket">
      {bracket(state).map((heats, i) => {
        const id = ROUNDS[i]?.id ?? 'final';
        return (
          <div key={id}>
            <h2>{text.round[id]}</h2>
            <ul>
              {heats.map((heat, n) => (
                <li key={n} className={heat.drivers.includes('me') ? 'mine' : ''}>
                  {heat.drivers.map((driver, k) => {
                    const time = heat.times[k] ?? null;
                    return (
                      <p key={k} className={driver !== null && driver === heat.winner ? 'winner' : ''}>
                        <span>{driver === 'me' ? text.you : (driver ?? '…')}</span>
                        <span>{time !== null ? formatTime(time) : heat.winner !== null ? text.notFinished : ''}</span>
                      </p>
                    );
                  })}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Who won the heat just driven, and the opponent's time. */
export function HeatResult() {
  const text = useText();
  const state = useGameStore((s) => s.profile.knockout);
  if (!state) return null;
  const heat = bracket(state)[state.times.length - 1]?.[0];
  if (!heat) return null;
  return (
    <>
      <p className={heat.winner === 'me' ? 'record' : 'slower'}>{heat.winner === 'me' ? text.heatWon : text.heatLost}</p>
      <p>
        {heat.drivers[1]}: {formatTime(heat.times[1] ?? 0)}
      </p>
    </>
  );
}
