import { type CSSProperties, useEffect, useState } from 'react';
import { dayOf, untilNext } from '../../server/daily';
import { type AwardId, AWARDS, prizeFor } from '../game/awards';
import { carById } from '../game/cars';
import { bestJobs, cupById, type CupState, CUPS, isOver, type JobId, jobsFor, lateness, legsOf, newCup, outlookOf, prizeOf, SERVICE_MINUTES, standings } from '../game/cup';
import { challengeOf } from '../game/event';
import { type Leg, LEVELS, type LevelId } from '../game/legs';
import { useGameStore } from '../state/store';
import { stageById } from '../world/customStage';
import { NeedsAccount } from './Account';
import { useGame, useText } from './context';
import { formatGap, formatTime } from './format';
import { StageRanking } from './Leaderboard';
import { Knockout } from './Knockout';
import { School } from './School';
import { Choice } from './Settings';
import { StageMap } from './StageMap';
import { Tyres } from './Tyres';

export function Career() {
  const cup = useGameStore((s) => s.profile.cup);
  const guest = useGameStore((s) => s.player === null);
  if (guest) {
    return (
      <div className="career-page">
        <NeedsAccount />
        <School />
        <Awards />
      </div>
    );
  }
  // While the car is in the service park it takes the place of the first card.
  const serving = cup && !isOver(cup) && !cup.serviced;
  return (
    <div className={serving ? 'career-page serving' : 'career-page'}>
      {serving ? <div aria-hidden /> : <DailyCard />}
      {cup ? <CupProgress key={cup.next} state={cup} /> : <CupList />}
      {serving && <DailyCard />}
      <Knockout />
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
            <span>
              {text.award[id][1]}
              <PrizeName id={id} />
            </span>
            <em>{won.includes(id) ? '✓' : `+${credits}`}</em>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PrizeName({ id }: { id: AwardId }) {
  const text = useText();
  const prize = prizeFor(id);
  if (!prize) return null;
  const name = prize.kind === 'rims' ? `${text.rims} ${text.rim[prize.item]}` : `${text.graphicPrize} ${text.decalStyle[prize.item]}`;
  return (
    <b className="prize">
      {text.prize}: {name}
    </b>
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

/** Choosing how hard an event is. */
export function Difficulty({ value, onChange }: { value: LevelId; onChange: (level: LevelId) => void }) {
  const text = useText();
  return (
    <>
      <Choice label={text.difficulty} value={value} options={LEVELS.map((l) => [l, text.difficultyName[l]] as const)} onChange={onChange} />
      <p className="quiet">{text.difficultyNote[value]}</p>
    </>
  );
}

const newSeed = (): number => 1 + Math.floor(Math.random() * 1e6);

function LegText({ leg }: { leg: Leg }) {
  const text = useText();
  const { name, length } = stageById(leg.stage);
  return (
    <>
      {name}, {length / 1000} km, {text.weather[leg.weather].toLowerCase()}
      {leg.start && leg.start !== 'classic' && <em>, {text.startKind[leg.start]}</em>}
    </>
  );
}

function CupList() {
  const text = useText();
  const [level, setLevel] = useState<LevelId>('pro');
  const [seed, setSeed] = useState(newSeed);
  const game = useGame();
  const trophies = useGameStore((s) => s.profile.trophies);
  const car = useGameStore((s) => carById(s.profile.car).name);
  return (
    <section className="card">
      <h1>{text.cups}</h1>
      <p className="quiet">{text.cupsNote}</p>
      <Difficulty value={level} onChange={setLevel} />
      <button type="button" className="reroll" onClick={() => setSeed(newSeed())}>
        {text.otherStages}
      </button>
      <ul className="cup-list">
        {CUPS.map((cup) => (
          <li key={cup.id}>
            <div>
              <strong>{cup.name}</strong>
              <ol className="cup-route quiet">
                {legsOf(newCup(cup.id, 'yfour', seed, level)).map((leg) => (
                  <li key={leg.stage}>
                    <LegText leg={leg} />
                  </li>
                ))}
              </ol>
              <span>
                {text.firstPrize}: {prizeOf(cup, 1, level)} {text.creditsUnit}
                {trophies[cup.id] ? `. ${text.bestPlace}: ${String(trophies[cup.id])}°` : ''}
              </span>
            </div>
            <button type="button" onClick={() => game?.startCup(cup.id, seed, level)}>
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
  const leg = legsOf(state)[state.next];
  const table = standings(state);
  const place = table.findIndex((r) => r.me) + 1;
  return (
    <section className="card">
      <h1>{cup.name}</h1>
      <p className="quiet">
        {carById(state.car).name}
        {state.level && `, ${text.difficultyName[state.level]}`}
      </p>
      <CupStages state={state} />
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
          {text.finalPlace}: {place}°, +{prizeOf(cup, place, state.level)} {text.creditsUnit}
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

function CupStages({ state }: { state: CupState }) {
  return (
    <ol className="cup-stages">
      {legsOf(state).map((leg, i) => {
        const time = state.times[i];
        return (
          <li key={i} aria-current={i === state.next ? 'step' : undefined}>
            <span>
              {i + 1}. <LegText leg={leg} />
            </span>
            <span>{time === undefined ? '' : formatTime(time)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Real seconds that the mechanics take for each minute of work. */
const PACE = 0.22;

/** Choosing what to mend in the time allowed, then watching it done. */
function Service({ state }: { state: CupState }) {
  const text = useText();
  const game = useGame();
  const jobs = jobsFor(state.damage);
  const [chosen, setChosen] = useState<readonly JobId[]>([]);
  const [minute, setMinute] = useState<number | null>(null);
  const { minutes, penalty } = lateness(state.damage, chosen);
  const order = jobs.filter((j) => chosen.includes(j.id));
  const working = minute !== null;
  const spent = minute ?? minutes;
  /** Share of a job that is finished. */
  const progress = (id: JobId): number => {
    const before = order.slice(0, order.findIndex((j) => j.id === id)).reduce((sum, j) => sum + j.minutes, 0);
    const job = order.find((j) => j.id === id);
    return job && working ? Math.min(1, Math.max(0, (minute - before) / job.minutes)) : 0;
  };
  const done = order.filter((j) => progress(j.id) >= 1).map((j) => j.id).join();

  useEffect(() => {
    game?.showWork(done ? (done.split(',') as JobId[]) : []);
  }, [game, done]);
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => setMinute((m) => Math.min(minutes, (m ?? 0) + 0.05 / PACE)), 50);
    return () => window.clearInterval(timer);
  }, [working, minutes]);

  const left = SERVICE_MINUTES - spent;
  const clock = `${Math.floor(Math.abs(left))}:${String(Math.floor((Math.abs(left) % 1) * 60)).padStart(2, '0')}`;
  return (
    <div className="service">
      <h2>{text.service}</h2>
      {jobs.length === 0 ? (
        <p>{text.noDamage}</p>
      ) : (
        <>
          <p className={left < 0 ? 'service-clock slower' : 'service-clock'}>
            <span>{left < 0 ? text.late : text.timeLeft}</span> <strong>{clock}</strong>
          </p>
          <div className="service-bar" style={{ '--v': Math.min(1, spent / SERVICE_MINUTES) } as CSSProperties} aria-hidden />
          <div className="jobs">
            {jobs.map(({ id, minutes: m }) => (
              <label key={id} style={{ '--v': progress(id) } as CSSProperties} className={progress(id) >= 1 ? 'done' : ''}>
                <input type="checkbox" disabled={working} checked={chosen.includes(id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, id] : chosen.filter((c) => c !== id))} />
                {text.job[id]}
                <span>{progress(id) >= 1 ? '✓' : `${m} min`}</span>
              </label>
            ))}
          </div>
          <p className={penalty > 0 ? 'slower' : 'quiet'}>
            {penalty > 0 ? `+${penalty} s. ` : ''}
            {text.serviceNote}
          </p>
          {!working && (
            <button type="button" className="leave" onClick={() => setChosen(bestJobs(state.damage))}>
              {text.suggested}
            </button>
          )}
        </>
      )}
      {working || chosen.length === 0 ? (
        <button type="button" className="primary" onClick={() => game?.service(chosen)}>
          {working || jobs.length === 0 ? text.serviceDone : text.noWork}
        </button>
      ) : (
        <button type="button" className="primary" onClick={() => setMinute(0)}>
          {text.startWork}
        </button>
      )}
    </div>
  );
}
