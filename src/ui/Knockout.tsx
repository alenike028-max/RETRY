import { useState } from 'react';
import { carById } from '../game/cars';
import { bracket, heatAt, type KnockoutState, knockoutPrize, newKnockout, opponentOf, outcome, ROUNDS } from '../game/knockout';
import type { LevelId } from '../game/legs';
import { useGameStore } from '../state/store';
import { Difficulty, newSeed } from './Career';
import { useGame, useText } from './context';
import { formatTime } from './format';
import { Scene } from './Scene';

/** The knock-out on the career page: three places, one for each round, and under them who meets whom. */
export function Knockout() {
  const text = useText();
  const game = useGame();
  const saved = useGameStore((s) => s.profile.knockout);
  const car = useGameStore((s) => s.profile.car);
  const best = useGameStore((s) => s.profile.trophies.arena);
  const [level, setLevel] = useState<LevelId>(saved?.level ?? 'pro');
  const [seed, setSeed] = useState(newSeed);
  const [leaving, setLeaving] = useState(false);
  const end = saved && outcome(saved);
  // Before entering, the places of the next entry are shown.
  const state = saved ?? newKnockout(car, seed, level);
  const drawn = (
    <button type="button" onClick={() => setSeed(newSeed())}>
      {text.otherStages}
    </button>
  );
  return (
    <section className="knockout" aria-label={text.knockout}>
      {(!saved || end) && (
        <header className="card">
          <div>
            <Difficulty value={level} onChange={setLevel} />
          </div>
          {!saved && drawn}
        </header>
      )}
      <Bracket state={state} open={saved !== null} />
      <footer className="card">
        <p>
          {end
            ? <strong className="record">{text.finalPlace}: {end.place}°, +{end.prize} {text.creditsUnit}</strong>
            : saved
              ? <strong>{text.against} {opponentOf(saved)}</strong>
              : <strong>{text.firstPrize}: {knockoutPrize(3, level).toLocaleString()} {text.creditsUnit}</strong>}
          <span className="quiet">
            {carById(state.car).name}
            {saved?.level && `, ${text.difficultyName[saved.level]}`}
            {best !== undefined && `. ${text.bestPlace}: ${best}°`}
            {saved && !end && saved.retries > 0 && `. ${text.knockoutRetries}`}
          </span>
        </p>
        {saved && (
          <button type="button" className="leave" onClick={() => (end || leaving ? game?.leaveKnockout() : setLeaving(true))} onBlur={() => setLeaving(false)}>
            {end ? text.otherStages : leaving ? text.confirmDelete : text.leaveCup}
          </button>
        )}
        {saved && !end ? (
          <button type="button" className="primary" onClick={() => void game?.play({ kind: 'knockout' })}>
            {text.driveHeat}
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => game?.startKnockout(level, saved ? newSeed() : seed)}>
            {saved ? text.newKnockout : text.enter}
          </button>
        )}
      </footer>
      <p className="quiet">{text.knockoutNote}</p>
    </section>
  );
}

function Bracket({ state, open }: { state: KnockoutState; open: boolean }) {
  const text = useText();
  const over = outcome(state) !== null;
  return (
    <div className="bracket">
      {bracket(state).map((heats, i) => {
        const { spec, weather } = heatAt(state, i);
        const ground = [...new Set(spec.surfaces.map(([, s]) => text.surfaces[s]))].join(', ').toLowerCase();
        return (
          <div key={i} aria-current={open && !over && i === state.next ? 'step' : undefined}>
            <Scene spec={spec}>
              <h2>{text.round[ROUNDS[i]?.id ?? 'final']}</h2>
              <strong>{spec.name}</strong>
              <p>
                {spec.location}. {(spec.length / 1000).toFixed(1)} km, {ground}, {text.weather[weather].toLowerCase()}
              </p>
            </Scene>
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
