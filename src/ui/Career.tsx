import { useEffect, useState } from 'react';
import { dayOf, untilNext } from '../../server/daily';
import { AWARDS } from '../game/awards';
import { carById } from '../game/cars';
import { type Cup, cupById, type CupState, CUPS, isOver, type JobId, jobsFor, lateness, outlookOf, prizeOf, SERVICE_MINUTES, standings } from '../game/cup';
import { challengeOf } from '../game/event';
import { useGameStore } from '../state/store';
import { stageById } from '../world/customStage';
import { useGame, useText } from './context';
import { formatGap, formatTime } from './format';
import { StageRanking } from './Leaderboard';
import { School } from './School';
import { StageMap } from './StageMap';
import { Tyres } from './Tyres';

const nameOf = (stage: string): string => stageById(stage).name;

export function Career() {
  const cup = useGameStore((s) => s.profile.cup);
  return (
    <div className="career-page">
      <DailyCard />
      {cup ? <CupProgress state={cup} /> : <CupList />}
      <School />
      <Awards />
    </div>
  );
}

function Awards() {
  const text = useText();
  const won = useGameStore((s) => s.profile.awards);
  const metres = useGameStore((s) => s.profile.stats.metres);
  return (
    <section className="card awards">
      <h1>
        {text.awards} <small>{won.length} / {AWARDS.length}</small>
      </h1>
      <p className="quiet">
        {text.driven}: {Math.floor(metres / 1000)} km
      </p>
      <ul>
        {AWARDS.map(({ id, credits }) => (
          <li key={id} className={won.includes(id) ? 'done' : ''}>
            <strong>{text.award[id][0]}</strong>
            <span>{text.award[id][1]}</span>
            <em>{won.includes(id) ? '✓' : `+${credits}`}</em>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Today's date, and the time left, checked every half minute. */
function useToday(): { date: string; left: string } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.ceil(untilNext(now) / 60_000);
  return { date: dayOf(now), left: `${Math.floor(minutes / 60)} h ${minutes % 60} min` };
}

function DailyCard() {
  const text = useText();
  const game = useGame();
  const { date, left } = useToday();
  const daily = useGameStore((s) => s.profile.daily);
  const { spec, weather, car } = challengeOf(date);
  const best = daily?.date === date ? daily.time : null;
  return (
    <section className="daily card">
      <h1>{text.daily}</h1>
      <p className="quiet">{text.dailyNote}</p>
      <StageMap spec={spec} />
      <p>
        <strong>{spec.name}</strong>, {spec.length / 1000} km, {text.weather[weather].toLowerCase()}
      </p>
      <p>
        {carById(car).name}, {text.standard}
      </p>
      <p className="facts">
        <span>
          {text.best}: {best === null ? text.none : formatTime(best)}
        </span>
        <span>
          {text.nextIn} {left}
        </span>
      </p>
      <button type="button" className="primary" onClick={() => void game?.play({ kind: 'daily', date })}>
        {best === null ? `${text.play} (+1000 ${text.creditsUnit})` : text.again}
      </button>
      <StageRanking stage={spec.id} weather={weather} mode="arcade" daily={date} />
    </section>
  );
}

function CupList() {
  const text = useText();
  const game = useGame();
  const trophies = useGameStore((s) => s.profile.trophies);
  const car = useGameStore((s) => carById(s.profile.car).name);
  return (
    <section className="card">
      <h1>{text.cups}</h1>
      <p className="quiet">{text.cupsNote}</p>
      <ul className="cup-list">
        {CUPS.map((cup) => (
          <li key={cup.id}>
            <div>
              <strong>{cup.name}</strong>
              <span className="quiet">
                {cup.stages.map((s) => `${nameOf(s.stage)} (${text.weather[s.weather].toLowerCase()})`).join(', ')}
              </span>
              <span>
                {text.firstPrize}: {prizeOf(cup, 1)} {text.creditsUnit}
                {trophies[cup.id] ? `. ${text.bestPlace}: ${String(trophies[cup.id])}°` : ''}
              </span>
            </div>
            <button type="button" onClick={() => game?.startCup(cup.id)}>
              {text.enter}
            </button>
          </li>
        ))}
      </ul>
      <p className="quiet">
        {text.cupCar}: {car}
      </p>
    </section>
  );
}

function CupProgress({ state }: { state: CupState }) {
  const text = useText();
  const game = useGame();
  const [leaving, setLeaving] = useState(false);
  const cup = cupById(state.id);
  if (!cup) return null;
  const over = isOver(state);
  const leg = cup.stages[state.next];
  const table = standings(state);
  const place = table.findIndex((r) => r.me) + 1;
  return (
    <section className="card">
      <h1>{cup.name}</h1>
      <p className="quiet">{carById(state.car).name}</p>
      <CupStages cup={cup} state={state} />
      {state.next > 0 && (
        <ol className="standings">
          {table.map((r) => (
            <li key={r.name} aria-current={r.me || undefined}>
              <span>
                {r.me ? text.you : r.name}
                {r.trouble && <small className="slower"> {text.troubleShort[r.trouble]}</small>}
              </span>
              <span>{r === table[0] ? formatTime(r.time) : formatGap(r.time - (table[0]?.time ?? 0))}</span>
            </li>
          ))}
        </ol>
      )}
      {over && (
        <p className="record">
          {text.finalPlace}: {place}°, +{prizeOf(cup, place)} {text.creditsUnit}
        </p>
      )}
      {!over && !state.serviced && <Service state={state} />}
      {!over && state.serviced && (
        <>
          {leg && <Tyres spec={stageById(leg.stage)} weather={leg.weather} forecast={outlookOf(state)} />}
          <button type="button" className="primary" onClick={() => void game?.play({ kind: 'cup' })}>
            {text.driveStage} {state.next + 1}
          </button>
          <p className="quiet">
            {text.retriesLeft}: {state.retries}. {text.retriesNote}
          </p>
        </>
      )}
      <button type="button" className="leave" onClick={() => (over || leaving ? game?.leaveCup() : setLeaving(true))} onBlur={() => setLeaving(false)}>
        {over ? text.otherCups : leaving ? text.confirmDelete : text.leaveCup}
      </button>
    </section>
  );
}

function CupStages({ cup, state }: { cup: Cup; state: CupState }) {
  const text = useText();
  return (
    <ol className="cup-stages">
      {cup.stages.map((s, i) => {
        const time = state.times[i];
        return (
          <li key={i} aria-current={i === state.next ? 'step' : undefined}>
            <span>
              {i + 1}. {nameOf(s.stage)}, {text.weather[s.weather].toLowerCase()}
            </span>
            <span>{time === undefined ? '' : formatTime(time)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Choosing what to mend in the time allowed. */
function Service({ state }: { state: CupState }) {
  const text = useText();
  const game = useGame();
  const jobs = jobsFor(state.damage);
  const [chosen, setChosen] = useState<readonly JobId[]>([]);
  const { minutes, penalty } = lateness(state.damage, chosen);
  return (
    <div className="service">
      <h2>{text.service}</h2>
      {jobs.length === 0 && <p>{text.noDamage}</p>}
      <div className="jobs">
        {jobs.map(({ id, minutes: m }) => (
          <label key={id}>
            <input type="checkbox" checked={chosen.includes(id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, id] : chosen.filter((c) => c !== id))} />
            {text.job[id]}
            <span>{m} min</span>
          </label>
        ))}
      </div>
      {jobs.length > 0 && (
        <p className={penalty > 0 ? 'slower' : 'quiet'}>
          {minutes} / {SERVICE_MINUTES} min{penalty > 0 ? `: +${penalty} s` : ''}. {text.serviceNote}
        </p>
      )}
      <button type="button" className="primary" onClick={() => game?.service(chosen)}>
        {text.serviceDone}
      </button>
    </div>
  );
}
