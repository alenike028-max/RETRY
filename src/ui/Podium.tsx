import { cupById, standings } from '../game/cup';
import { useGameStore } from '../state/store';
import { formatGap, formatTime } from './format';
import { useGame, useText } from './context';

/** Second, first, and third, as they stand on the steps. */
const ORDER = [2, 0, 1] as const;

export function Podium() {
  const text = useText();
  const game = useGame();
  const { cup, setups } = useGameStore((s) => s.profile);
  const payout = useGameStore((s) => s.payout);
  if (!cup) return null;
  const table = standings(cup);
  const me = setups[cup.car].name || text.you;
  return (
    <main className="podium">
      <header>
        <p>{text.podium}</p>
        <h1>{cupById(cup.id)?.name}</h1>
      </header>
      <section>
        <ol>
          {ORDER.map((i) => {
            const r = table[i];
            return (
              r && (
                <li key={i} className={r.me ? 'me' : ''}>
                  <strong>{i + 1}</strong>
                  <span>{r.me ? me : r.name}</span>
                  <em>{i === 0 ? formatTime(r.time) : formatGap(r.time - (table[0]?.time ?? 0))}</em>
                </li>
              )
            );
          })}
        </ol>
        {payout?.place && (
          <p>
            {text.finalPlace}: <strong>{payout.place}°</strong>, +{payout.prize} {text.creditsUnit}
          </p>
        )}
        <button type="button" className="primary" autoFocus onClick={() => game?.endCeremony()}>
          {text.goOn}
        </button>
      </section>
    </main>
  );
}
