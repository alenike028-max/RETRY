import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react';
import { dayOf, untilNext } from '../../server/daily';
import { type AwardId, AWARDS, prizeFor } from '../game/awards';
import { carById } from '../game/cars';
import { bestJobs, type Cup, cupById, type CupState, CUPS, isOver, type JobId, jobsFor, lateness, legsOf, newCup, outlookOf, prizeOf, SERVICE_MINUTES, standings } from '../game/cup';
import { challengeOf, type GameEvent } from '../game/event';
import { ARENAS, outcome, ROUNDS } from '../game/knockout';
import { type Leg, LEVELS, type LevelId } from '../game/legs';
import { LESSONS } from '../game/school';
import { useGameStore } from '../state/store';
import { stageById } from '../world/customStage';
import type { StageSpec } from '../world/stages';
import { NeedsAccount } from './Account';
import { useGame, useText } from './context';
import { formatGap, formatTime } from './format';
import { StageRanking } from './Leaderboard';
import { Knockout } from './Knockout';
import { Scene } from './Scene';
import { sceneOf } from './scenes';
import { School } from './School';
import { Choice } from './Settings';
import { StageMap } from './StageMap';
import { Tyres } from './Tyres';

const SECTIONS = ['cup', 'knockout', 'daily', 'school', 'awards'] as const;
type Section = (typeof SECTIONS)[number];

/** The section open last, and the run after which it was chosen. */
let open: { readonly section: Section; readonly after: GameEvent | null } = { section: 'cup', after: null };

/** Coming back from a run opens the section that it belongs to. */
function sectionAfter(event: GameEvent): Section {
  const own = SECTIONS.find((s) => s === event.kind);
  if (own && open.after !== event) open = { section: own, after: event };
  return open.section;
}

export function Career() {
  const event = useGameStore((s) => s.event);
  const cup = useGameStore((s) => s.profile.cup);
  const guest = useGameStore((s) => s.player === null);
  const [section, setSection] = useState<Section>(() => sectionAfter(event));
  const choose = (next: Section): void => {
    open = { section: next, after: event };
    setSection(next);
  };
  // The car in the service park stands beside the list of jobs.
  const serving = !guest && section === 'cup' && cup && !isOver(cup) && !cup.serviced;
  const closed = guest && section !== 'school' && section !== 'awards';
  return (
    <div className="career-page">
      <SectionStrip value={section} onChange={choose} />
      <div className={serving ? 'career-detail serving' : 'career-detail'} key={section}>
        {closed ? <NeedsAccount /> : section === 'cup' ? cup ? <CupProgress key={cup.next} state={cup} /> : <CupList /> : section === 'knockout' ? <Knockout /> : section === 'daily' ? <DailyCard /> : section === 'school' ? <School /> : <Awards />}
      </div>
    </div>
  );
}

/** The five parts of the career, each with a picture and how it stands. */
function SectionStrip({ value, onChange }: { value: Section; onChange: (section: Section) => void }) {
  const text = useText();
  const { cup, knockout, daily, lessons, awards } = useGameStore((s) => s.profile);
  const guest = useGameStore((s) => s.player === null);
  const { date } = useToday();
  const challenge = challengeOf(date);
  const locked = guest ? text.withAccount : null;
  const leg = cup && !isOver(cup) ? legsOf(cup)[cup.next] : undefined;
  const heat = knockout && !outcome(knockout) ? ROUNDS[knockout.next] : undefined;
  const parts: Readonly<Record<Section, { readonly name: string; readonly state: string; readonly spec: StageSpec }>> = {
    cup: { name: text.cups, state: locked ?? (cup ? `${cupById(cup.id)?.name ?? ''}, ${Math.min(cup.next + 1, legsOf(cup).length)} / ${legsOf(cup).length}` : text.chooseCup), spec: stageById(leg?.stage ?? 'lupo') },
    knockout: { name: text.knockout, state: locked ?? (heat ? text.round[heat.id] : text.chooseKnockout), spec: ARENAS[1] ?? challenge.spec },
    daily: { name: text.daily, state: locked ?? (daily?.date === date ? `${text.best}: ${formatTime(daily.time)}` : `+1000 ${text.creditsUnit}`), spec: challenge.spec },
    school: { name: text.school, state: `${lessons.length} / ${LESSONS.length}`, spec: stageById('mulini') },
    awards: { name: text.awards, state: `${awards.length} / ${AWARDS.length}`, spec: stageById('borgo') },
  };
  return (
    <div className="career-strip" role="tablist" aria-label={text.career}>
      {SECTIONS.map((id) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}>
          <Scene spec={parts[id].spec} />
          <strong>{parts[id].name}</strong>
          <span>{parts[id].state}</span>
        </button>
      ))}
    </div>
  );
}

function Awards() {
  const text = useText();
  const won = useGameStore((s) => s.profile.awards);
  const metres = useGameStore((s) => s.profile.stats.metres);
  return (
    <section className="card awards" aria-label={text.awards}>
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
    <section className="daily" aria-label={text.daily}>
      <Scene spec={spec} className="daily-view">
        <div>
          <h1>{spec.name}</h1>
          <p>
            {spec.location}. {spec.length / 1000} km, {text.weather[weather].toLowerCase()}. {carById(car).name}, {text.standard}
          </p>
        </div>
        <footer>
          <p>
            {text.best}: <strong>{best === null ? text.none : formatTime(best)}</strong>
            <span>
              {text.nextIn} {left}
            </span>
          </p>
          <button type="button" className="primary" onClick={() => void game?.play({ kind: 'daily', date })}>
            {best === null ? `${text.play} (+1000 ${text.creditsUnit})` : text.again}
          </button>
        </footer>
      </Scene>
      <div>
        <div className="card">
          <StageMap spec={spec} />
        </div>
        <StageRanking stage={spec.id} weather={weather} mode="arcade" daily={date} />
        <p className="quiet">{text.dailyNote}</p>
      </div>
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

export const newSeed = (): number => 1 + Math.floor(Math.random() * 1e6);

/** One stage of a championship: its picture, name, and what to expect. */
function LegRow({ leg, children }: { leg: Leg; children?: ReactNode }) {
  const text = useText();
  const spec = stageById(leg.stage);
  return (
    <>
      <Scene spec={spec} className="glimpse" />
      <strong>{spec.name}</strong>
      <span className="quiet">
        {spec.length / 1000} km, {text.weather[leg.weather].toLowerCase()}
        {leg.start && leg.start !== 'classic' && <em>{text.startKind[leg.start]}</em>}
      </span>
      {children}
    </>
  );
}

function CupList() {
  const text = useText();
  const [level, setLevel] = useState<LevelId>('pro');
  const [seed, setSeed] = useState(newSeed);
  const car = useGameStore((s) => carById(s.profile.car).name);
  const posters = useMemo(() => {
    const shown = new Set<string>();
    return CUPS.map((cup) => {
      const legs = legsOf(newCup(cup.id, 'yfour', seed, level));
      const specs = legs.map((l) => stageById(l.stage));
      // No picture comes twice, if the draw allows it.
      const cover = specs.find((s) => !shown.has(sceneOf(s))) ?? stageById('mulini');
      shown.add(sceneOf(cover));
      return { cup, legs, cover };
    });
  }, [seed, level]);
  return (
    <section className="cup-choice" aria-label={text.cups}>
      <header className="card">
        <div>
          <Difficulty value={level} onChange={setLevel} />
        </div>
        <button type="button" onClick={() => setSeed(newSeed())}>
          {text.otherStages}
        </button>
      </header>
      <ul>
        {posters.map(({ cup, legs, cover }) => (
          <Poster key={cup.id} cup={cup} legs={legs} cover={cover} level={level} seed={seed} />
        ))}
      </ul>
      <p className="quiet">
        {text.cupCar}: {car}. {text.cupsNote}
      </p>
    </section>
  );
}

function Poster({ cup, legs, cover, level, seed }: { cup: Cup; legs: readonly Leg[]; cover: StageSpec; level: LevelId; seed: number }) {
  const text = useText();
  const game = useGame();
  const best = useGameStore((s) => s.profile.trophies[cup.id]);
  return (
    <li className="poster">
      <Scene spec={cover}>
        <h2>{cup.name}</h2>
        <p>
          {prizeOf(cup, 1, level).toLocaleString()} {text.creditsUnit}
          {best !== undefined && `. ${text.bestPlace}: ${best}°`}
        </p>
      </Scene>
      <ol className="legs">
        {legs.map((leg) => (
          <li key={leg.stage}>
            <LegRow leg={leg} />
          </li>
        ))}
      </ol>
      <button type="button" className="primary" onClick={() => game?.startCup(cup.id, seed, level)}>
        {text.enter}
      </button>
    </li>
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
    <section className="cup-progress" aria-label={cup.name}>
      <header>
        <h1>{cup.name}</h1>
        <p className="quiet">
          {carById(state.car).name}
          {state.level && `, ${text.difficultyName[state.level]}`}
        </p>
        <button type="button" className="leave" onClick={() => (over || leaving ? game?.leaveCup() : setLeaving(true))} onBlur={() => setLeaving(false)}>
          {over ? text.otherCups : leaving ? text.confirmDelete : text.leaveCup}
        </button>
      </header>
      <ol className="legs route">
        {legsOf(state).map((l, i) => {
          const time = state.times[i];
          return (
            <li key={i} aria-current={i === state.next ? 'step' : undefined} className={time === undefined ? '' : 'driven'}>
              <LegRow leg={l}>{time !== undefined && <b>{formatTime(time)}</b>}</LegRow>
            </li>
          );
        })}
      </ol>
      {state.next > 0 && (
        <div className="card">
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
          {over && (
            <p className="record">
              {text.finalPlace}: {place}°, +{prizeOf(cup, place, state.level)} {text.creditsUnit}
            </p>
          )}
        </div>
      )}
      {!over && (
        <div className="card">
          {!state.serviced && <Service state={state} />}
          {state.serviced && (
            <>
              {leg && <StageMap spec={stageById(leg.stage)} />}
              {leg && <Tyres spec={stageById(leg.stage)} weather={leg.weather} forecast={outlookOf(state)} />}
              <button type="button" className="primary" onClick={() => void game?.play({ kind: 'cup' })}>
                {text.driveStage} {state.next + 1}
              </button>
              <p className="quiet">
                {text.retriesLeft}: {state.retries}. {text.retriesNote}
              </p>
            </>
          )}
        </div>
      )}
    </section>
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
