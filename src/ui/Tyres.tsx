import type { Change, Forecast } from '../game/forecast';
import { adviceFor, COMPOUNDS } from '../game/tyres';
import { useGameStore } from '../state/store';
import type { StageSpec } from '../world/stages';
import type { WeatherId } from '../world/weather';
import { useGame, useText } from './context';

/** The forecast, if the weather may turn, and the tyres to start on. */
export function Tyres({ spec, weather, forecast }: { spec: StageSpec; weather: WeatherId | null; forecast: Forecast | null }) {
  const text = useText();
  const game = useGame();
  const compound = useGameStore((s) => s.profile.compound);
  // The engineer only knows what the forecast says.
  const expected: Change | null = forecast && forecast.chance >= 0.6 ? { to: forecast.to, at: 0.45 } : null;
  const advice = weather ? adviceFor(spec, weather, expected) : null;
  return (
    <div className="tyres">
      {forecast && (
        <p className="forecast">
          {text.forecast}: {text.weather[forecast.to].toLowerCase()} {Math.round(forecast.chance * 100)}%
        </p>
      )}
      <h2>{text.compound}</h2>
      <div className="options">
        {COMPOUNDS.map((c) => (
          <button key={c} type="button" aria-pressed={compound === c} onClick={() => game?.chooseTyres(c)}>
            {text.compounds[c][0]}
          </button>
        ))}
      </div>
      <p className="quiet small">
        {text.compounds[compound][1]}
        {advice && ` ${text.advice}: ${text.compounds[advice][0]?.toLowerCase() ?? ''}.`}
      </p>
    </div>
  );
}
