import { useMemo } from 'react';
import type { Stretch } from '../game/lost';
import { useGameStore } from '../state/store';
import { START_INDEX } from '../world/route';
import type { StageSpec } from '../world/stages';
import { formatGap } from './format';
import { useText } from './context';
import { noteText } from './notes';
import { PaintedMap } from './StageMap';

/** Seconds that count as a difference worth showing. */
const SMALL = 0.05;

const toneOf = (change: number): string => (change > SMALL ? 'slower' : change < -SMALL ? 'faster' : 'even');

/** Where the run was won and lost against the ghost. */
export function LostTime({ spec, stretches }: { spec: StageSpec; stretches: readonly Stretch[] }) {
  const text = useText();
  const language = useGameStore((s) => s.profile.language);
  const pieces = useMemo(() => stretches.map(({ from, to, change }) => ({ from, to, tone: toneOf(change) })), [stretches]);
  const most = Math.max(SMALL, ...stretches.map((s) => Math.abs(s.change)));
  const worst = stretches.reduce((a, b) => (b.change > a.change ? b : a));
  const km = (index: number): string => ((index - START_INDEX) / 1000).toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <section className="lost">
      <h2>{text.lostTitle}</h2>
      <PaintedMap spec={spec} pieces={pieces} />
      <ol>
        {stretches.map((s) => (
          <li key={s.from} className={s === worst && s.change > SMALL ? 'worst' : ''}>
            <span className="km">{km(s.from)}–{km(s.to)}</span>
            <span className="bend">{s.note ? noteText(s.note, language) : text.fastPart}</span>
            <i className={toneOf(s.change)} style={{ width: `${(Math.abs(s.change) / most) * 100}%` }} />
            <em className={toneOf(s.change)}>{formatGap(s.change)}</em>
          </li>
        ))}
      </ol>
      <p className="quiet small">{text.lostNote}</p>
    </section>
  );
}
