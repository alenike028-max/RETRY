import { BAD_NEWS, LESSONS } from '../game/school';
import { useGameStore } from '../state/store';
import { useGame, useText } from './context';
import { handbrakeKey, taskText } from './lessons';

/** The lessons, on the career page. */
export function School() {
  const text = useText();
  const game = useGame();
  const passed = useGameStore((s) => s.profile.lessons);
  return (
    <section className="card school">
      <h1>
        {text.school} <small>{passed.length} / {LESSONS.length}</small>
      </h1>
      <p className="quiet">{text.schoolNote}</p>
      <ul>
        {LESSONS.map(({ id, credits, last }) => {
          const done = passed.includes(id);
          return (
            <li key={id} className={done ? 'done' : ''}>
              <strong>{text.lesson[id][0]}</strong>
              <span>{text.lesson[id][1]}</span>
              <button type="button" disabled={last === true && !LESSONS.every((l) => l.last === true || passed.includes(l.id))} title={last ? text.examNote : undefined} onClick={() => void game?.play({ kind: 'school', lesson: id })}>
                {done ? text.repeat : `${text.start} (+${credits} ${text.creditsUnit})`}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What to do now, while driving a lesson. */
export function LessonCard() {
  const text = useText();
  const lesson = useGameStore((s) => s.lesson);
  const news = useGameStore((s) => s.lessonNews);
  const { language, bindings } = useGameStore((s) => s.profile);
  if (!lesson) return null;
  const { id, goal, task, tasks, done, advice, left } = lesson;
  return (
    <section className="progress lesson">
      <h2>
        {text.lesson[id][0]} <small>{task + 1} / {tasks}</small>
      </h2>
      <p>{taskText(goal, handbrakeKey(bindings, language), language)}</p>
      {goal.times > 1 && (
        <p className="ticks" role="img" aria-label={`${done} / ${goal.times}`}>
          {Array.from({ length: goal.times }, (_, i) => (
            <i key={i} className={i < done ? 'on' : ''} />
          ))}
        </p>
      )}
      {advice !== null && (
        <p className="next-gate">
          {text.nextBend} <span>{advice} km/h</span>
        </p>
      )}
      {left !== null && (
        <p className="next-gate">
          {text.timeLeft} <span>{Math.ceil(left)} s</span>
        </p>
      )}
      <p role="status" className={news && BAD_NEWS.has(news) ? 'verdict slower' : 'verdict faster'}>
        {news ? text.lessonNews[news] : ''}
      </p>
    </section>
  );
}

export function LessonResults() {
  const text = useText();
  const game = useGame();
  const { event, phase, payout } = useGameStore();
  const passed = useGameStore((s) => s.profile.lessons);
  if (event.kind !== 'school') return null;
  const won = phase === 'finished';
  const next = won ? LESSONS.find((l) => !passed.includes(l.id)) : undefined;
  return (
    <main className="veil results">
      <section className="pause">
        <h1>{won ? text.lessonDone : text.retired}</h1>
        <p>{text.lesson[event.lesson][0]}</p>
        {payout && payout.credits > 0 && (
          <p className="won">
            +{payout.credits} {text.creditsUnit}
          </p>
        )}
        {won && passed.length === LESSONS.length && <p className="record">{text.graduated}</p>}
        {next && (
          <button type="button" className="primary" autoFocus onClick={() => void game?.play({ kind: 'school', lesson: next.id })}>
            {text.nextLesson}: {text.lesson[next.id][0]}
          </button>
        )}
        <button type="button" className={next ? '' : 'primary'} onClick={() => void game?.play()}>
          {text.repeat}
        </button>
        <button type="button" onClick={() => game?.openGarage('career')}>
          {text.career}
        </button>
        <button type="button" onClick={() => void game?.leaveRun()}>
          {text.menu}
        </button>
      </section>
    </main>
  );
}
