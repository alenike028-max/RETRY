import { type FormEvent, useEffect, useState } from 'react';
import { CARS } from '../game/cars';
import { type Board, fetchRanking, type FinishedRun, isDriverName, publishRun, type Ranking } from '../online/leaderboard';
import { updateProfile, useGameStore } from '../state/store';
import { useText } from './context';
import { formatTime } from './format';

/** A result, and what it is the answer to. An answer to an older question counts as still loading. */
interface Answer {
  readonly to: string;
  readonly ranking: Ranking | null;
}

/** The fastest drivers on a stage. */
export function StageRanking({ stage, weather, mode, daily }: Board) {
  const id = useGameStore((s) => s.profile.driverId);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const key = `${stage}:${weather}:${mode}:${daily ?? ''}`;
  useEffect(() => {
    let current = true;
    void fetchRanking({ stage, weather, mode, daily }, id).then((ranking) => {
      if (current) setAnswer({ to: key, ranking });
    });
    return () => {
      current = false;
    };
  }, [stage, weather, mode, daily, id, key]);
  return <Table board={{ stage, weather, mode }} ranking={answer?.to === key ? answer.ranking : undefined} />;
}

/** The last run sent, and the answer. */
let published: { readonly run: FinishedRun; readonly name: string; readonly answer: Promise<Ranking | null> } | null = null;

/** Publishes a finished run, once the driver has chosen a name. */
export function RunRanking({ run }: { run: FinishedRun }) {
  const text = useText();
  const name = useGameStore((s) => s.profile.driverName);
  const id = useGameStore((s) => s.profile.driverId);
  const guest = useGameStore((s) => s.player === null);
  const [renaming, setRenaming] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const key = `${name}:${String(run.time)}`;
  useEffect(() => {
    if (!name) return;
    let current = true;
    // Coming back from the replay must not send the run again.
    const sent = published?.run === run && published.name === name ? published.answer : publishRun(run, { name, id });
    published = { run, name, answer: sent };
    void sent.then((ranking) => {
      if (!ranking) published = null;
      if (current) setAnswer({ to: key, ranking });
    });
    return () => {
      current = false;
    };
  }, [run, name, id, key]);
  if (!name || renaming) {
    return (
      <section className="ranking">
        <h2>{text.ranking}</h2>
        <NameForm onDone={() => setRenaming(false)} />
      </section>
    );
  }
  return (
    <div>
      <Table board={run} ranking={answer?.to === key ? answer.ranking : undefined} />
      {guest && (
        <button type="button" className="rename" onClick={() => setRenaming(true)}>
          {text.changeName}
        </button>
      )}
    </div>
  );
}

export function NameForm({ onDone }: { onDone: () => void }) {
  const text = useText();
  const { driverName, driverId } = useGameStore((s) => s.profile);
  const [name, setName] = useState(driverName);
  const [wrong, setWrong] = useState(false);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!isDriverName(name)) {
      setWrong(true);
      return;
    }
    updateProfile({ driverName: name.trim(), driverId: driverId || crypto.randomUUID() });
    onDone();
  };
  return (
    <form className="driver-name" onSubmit={submit}>
      <label htmlFor="driver-name">{text.driverName}</label>
      <input id="driver-name" value={name} maxLength={16} autoComplete="off" aria-invalid={wrong} aria-describedby="driver-name-note" onChange={(e) => setName(e.target.value)} />
      <p id="driver-name-note" className={wrong ? 'wrong' : 'quiet'}>
        {wrong ? text.badName : text.nameNote}
      </p>
      <button type="submit" className="primary">
        {text.publish}
      </button>
    </form>
  );
}

/** `ranking` is undefined while loading, and null when there is no connection. */
function Table({ board, ranking }: { board: Board; ranking: Ranking | null | undefined }) {
  const text = useText();
  return (
    <section className="ranking" aria-live="polite" aria-busy={ranking === undefined}>
      <h2>{text.ranking}</h2>
      <p className="quiet">
        {text.weather[board.weather]}, {text.modes[board.mode]}
      </p>
      {ranking === undefined && <p className="quiet">{text.rankingLoading}</p>}
      {ranking === null && <p className="quiet">{text.rankingOffline}</p>}
      {ranking?.total === 0 && <p>{text.rankingEmpty}</p>}
      {ranking && ranking.total > 0 && (
        <ol>
          {ranking.entries.map((e, i) => (
            <li key={i} aria-current={e.me || undefined}>
              <span className="place">{i + 1}</span>
              <span className="who">
                <strong>{e.name}</strong>
                <small>{CARS.find((c) => c.id === e.car)?.name}</small>
              </span>
              <span className="time">{formatTime(e.time)}</span>
            </li>
          ))}
        </ol>
      )}
      {ranking?.rank && (
        <p className="mine">
          {text.yourPlace}: {ranking.rank} / {ranking.total}
        </p>
      )}
    </section>
  );
}
