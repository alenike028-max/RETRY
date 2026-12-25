import type { PartId } from '../physics/damage';
import { useGameStore } from '../state/store';
import { useText } from './context';
import { formatGap, formatTime, gearLabel, revFraction, speedKmh } from './format';
import { hintsFor } from './hints';
import { NoteIcon } from './NoteIcon';
import { NowPlaying } from './Music';
import { noteText, troubleText, weatherText } from './notes';
import { LessonCard } from './School';

const SEGMENTS = 28;
/** Fraction of maximum revs where the bar turns red. */
const RED_FROM = 0.88;

export function Hud() {
  const inside = useGameStore((s) => s.profile.view === 'cockpit');
  const inLesson = useGameStore((s) => s.lesson !== null);
  return (
    <div className={inside ? 'hud inside' : 'hud'}>
      <div className="corner">
        {inLesson ? <LessonCard /> : <Progress />}
        <KeyHints />
      </div>
      <PaceNotes />
      <Map />
      <Instruments />
      <DamageDiagram />
      <Banner />
      <Waiting />
      <SplitTime />
      <TrickPoints />
      <NowPlaying />
    </div>
  );
}

function Progress() {
  const text = useText();
  const time = useGameStore((s) => formatTime(s.time));
  const metres = useGameStore((s) => Math.floor(s.distance / 10) * 10);
  const length = useGameStore((s) => s.length);
  const surface = useGameStore((s) => s.surface);
  const weather = useGameStore((s) => s.weather);
  const km = (m: number): string => (m / 1000).toFixed(2);
  return (
    <div className="progress">
      <p className="clock">{time}</p>
      <p>
        {km(metres)}
        {Number.isFinite(length) ? ` / ${km(length)}` : ''} km
      </p>
      {Number.isFinite(length) && <progress max={length} value={Math.min(metres, length)} aria-label={text.distance} />}
      <NextGate />
      <GhostName />
      <RacePlace />
      <NearestRival />
      <StyleTotal />
      <p className="quiet">
        {text.surfaces[surface]}, {text.weather[weather].toLowerCase()}
      </p>
    </div>
  );
}

/** What the less obvious keys do. */
function KeyHints() {
  const text = useText();
  const bindings = useGameStore((s) => s.profile.bindings);
  return (
    <ul className="key-hints">
      {hintsFor(bindings).map(([id, key]) => (
        <li key={id}>
          <kbd>{key}</kbd> {text.hints[id]}
        </li>
      ))}
    </ul>
  );
}

function GhostName() {
  const text = useText();
  const name = useGameStore((s) => s.ghostOf);
  // Tenths are enough at a glance, and they flicker less.
  const gap = useGameStore((s) => (s.ghostGap === null ? null : Math.round(s.ghostGap * 10) / 10));
  if (name === null) return null;
  return (
    <p className="ghost-name">
      {text.ghost}: {name || text.ghosts.own.toLowerCase()}
      {gap !== null && <strong className={gap <= 0 ? 'faster' : 'slower'}>{`${gap <= 0 ? '−' : '+'}${Math.abs(gap).toFixed(1)}`}</strong>}
    </p>
  );
}

/** Place in a live race. */
function RacePlace() {
  const { social } = useText();
  const at = useGameStore((s) => s.place?.at);
  const of = useGameStore((s) => s.place?.of);
  if (!at) return null;
  return <p className="race-place">{social.place} <strong>{at}</strong>/{of}</p>;
}

function Waiting() {
  const { social } = useText();
  const waiting = useGameStore((s) => s.waiting && s.phase === 'countdown');
  return waiting ? <p className="race-wait" role="status">{social.waiting}</p> : null;
}

/** The closest rival on the road. */
function NearestRival() {
  const text = useText();
  const name = useGameStore((s) => s.near?.name);
  const metres = useGameStore((s) => Math.round((s.near?.gap ?? 0) / 5) * 5);
  if (!name) return null;
  return (
    <p className="next-gate rival-name">
      {metres >= 0 ? text.ahead : text.behind}: {name} <span>{Math.abs(metres)} m</span>
    </p>
  );
}

function StyleTotal() {
  const text = useText();
  const points = useGameStore((s) => s.style);
  if (points === 0) return null;
  return (
    <p>
      {text.style}: {points}
    </p>
  );
}

/** The drift or jump under way. */
function TrickPoints() {
  const text = useText();
  const kind = useGameStore((s) => s.trick?.kind);
  const points = useGameStore((s) => s.trick?.points ?? 0);
  if (!kind) return null;
  return (
    <p className="trick">
      {text.trick[kind]} <strong>+{points}</strong>
    </p>
  );
}

function NextGate() {
  const text = useText();
  const passed = useGameStore((s) => s.splits.length);
  const gates = useGameStore((s) => s.gates);
  const metres = useGameStore((s) => Math.ceil(s.toGate / 10) * 10);
  const name = passed < gates ? `${text.checkpoint} ${passed + 1}${Number.isFinite(gates) ? `/${gates}` : ''}` : text.toFinish;
  return (
    <p className="next-gate">
      {name} <span>{metres} m</span>
    </p>
  );
}

/** Time at the checkpoint just reached, against the best run. */
function SplitTime() {
  const text = useText();
  const split = useGameStore((s) => s.split);
  return (
    <div role="status">
      {split && (
        <p key={split.number} className="split">
          <span>
            {text.checkpoint} {split.number + 1}
          </span>
          <strong>{formatTime(split.time)}</strong>
          {split.gap !== null && <em className={split.gap <= 0 ? 'faster' : 'slower'}>{formatGap(split.gap)}</em>}
        </p>
      )}
    </div>
  );
}

function PaceNotes() {
  const notes = useGameStore((s) => s.notes);
  const language = useGameStore((s) => s.profile.language);
  return (
    <ol className="notes">
      {notes.map(({ note, distance }) => {
        const danger = ['jump', 'leap', 'ford', 'torrent', 'village', 'animals', 'narrow', 'hairpin', 'accident'].includes(note.kind);
        return (
          <li key={`${note.index} ${note.kind}`} className={danger ? 'danger' : ''}>
            <NoteIcon note={note} />
            <strong>{noteText(note, language)}</strong>
            <span>{Math.max(0, Math.round(distance / 10) * 10)} m</span>
          </li>
        );
      })}
    </ol>
  );
}

function Map() {
  const { path, marks } = useGameStore((s) => s.map);
  return (
    <svg className="minimap" viewBox="-190 -400 380 480" aria-hidden="true">
      <path d={path} className="casing" />
      <path d={path} />
      {marks.map((m, i) => (
        <rect key={i} x={m.x - 9} y={m.y - 9} width={18} height={18} transform={`rotate(45 ${m.x} ${m.y})`} />
      ))}
      <path d="M0 -20L13 14L0 6L-13 14Z" className="me" />
    </svg>
  );
}

function Instruments() {
  const speed = useGameStore((s) => speedKmh(s.speed));
  const gear = useGameStore((s) => gearLabel(s.gear));
  const lit = useGameStore((s) => Math.round(revFraction(s.rpm) * SEGMENTS));
  return (
    <div className="instruments">
      <p className="gear">{gear}</p>
      <div className="revs" aria-hidden="true">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <i key={i} className={`${i < lit ? 'on' : ''} ${i >= SEGMENTS * RED_FROM ? 'red' : ''}`} />
        ))}
      </div>
      <p className="speed">
        {speed}
        <small>km/h</small>
      </p>
    </div>
  );
}

/** Grey when intact, through yellow and orange to red. */
function hotness(level: number): string {
  if (level < 0.06) return 'rgb(243 241 236 / 30%)';
  return `hsl(${Math.round(52 - 52 * Math.min(1, level))} 95% 55%)`;
}

/** The car from above, front at the top. */
function DamageDiagram() {
  const text = useText();
  const { front, rear, left, right, engine, lamps, wheels, parts } = useGameStore((s) => s.health);
  const heat = useGameStore((s) => s.heat);
  const part = (id: PartId, level: number): { fill: string; className: string } => {
    const state = parts?.[id] ?? 'fixed';
    return { fill: state === 'fixed' ? hotness(level) : hotness(1), className: state };
  };
  return (
    <figure className="damage">
      <svg viewBox="0 0 100 180" role="img" aria-label={text.damage}>
        <path d="M24 14Q50 2 76 14V24H24Z" {...part('bumper_front', front)} />
        <path d="M26 27H74L71 58H29Z" {...part('hood', front * 0.9)} />
        <path d="M31 62H69L66 74H34Z" fill={hotness(Math.max(front, left, right) * 0.6)} />
        <path d="M34 77H66V122H34Z" fill={hotness(Math.max(left, right) * 0.4)} />
        <path d="M20 64H29V124H20Z" {...part('door_l', left)} />
        <path d="M71 64H80V124H71Z" {...part('door_r', right)} />
        <path d="M30 126H70L73 146H27Z" fill={hotness(rear * 0.8)} />
        <path d="M22 149H78V155H22Z" {...part('wing', rear)} />
        <path d="M24 158H76V166Q50 176 24 166Z" {...part('bumper_rear', rear)} />
        {lamps.map((works, i) => !works && <path key={i} d={`M${i === 0 ? 24 : 66} 14l10 8m0-8l-10 8`} className="cross" />)}
        {wheels.map((w, i) => {
          // Wheels are listed front left, front right, rear left, rear right.
          const [x, y] = [i % 2 === 0 ? 6 : 84, i < 2 ? 30 : 128];
          return (
            <g key={i} className={w.attached ? '' : 'gone'}>
              <rect x={x} y={y} width={10} height={24} rx={2} fill={w.flat ? hotness(0.8) : hotness(w.level)} />
              {!w.attached && <path d={`M${x - 2} ${y + 4}l14 16m0-16l-14 16`} className="cross" />}
            </g>
          );
        })}
      </svg>
      <figcaption style={{ color: engine > 0.06 ? hotness(engine) : undefined }}>
        {text.engine} {Math.round((1 - Math.min(1, engine)) * 100)}%
        {heat !== null && <span style={{ color: hotness((heat - 90) / 35) }}>{heat} °C</span>}
      </figcaption>
    </figure>
  );
}

function Banner() {
  const text = useText();
  const count = useGameStore((s) => s.count);
  const holding = useGameStore((s) => s.holding && s.phase === 'countdown');
  const notice = useGameStore((s) => s.notice);
  const pass = useGameStore((s) => s.pass);
  const language = useGameStore((s) => s.profile.language);
  const turning = useGameStore((s) => weatherText(s.weather, s.profile.language));
  return (
    <>
      <div aria-live="assertive">
        {count !== null && (
          <p key={count} className={count === 0 ? 'count go' : 'count'}>
            {count === 0 ? text.go : count}
          </p>
        )}
      </div>
      {holding && <p className="wait-green">{text.waitGreen}</p>}
      <p className={notice || pass ? 'notice shown' : 'notice'} role="status">
        {notice ? (notice === 'weather' ? turning : text.notice[notice]) : pass && ('kind' in pass ? troubleText(pass, language) : `${pass.ahead ? text.passedBy : text.passed} ${pass.name}`)}
      </p>
    </>
  );
}
