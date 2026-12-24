import { type ReactNode, useEffect, useState } from 'react';
import { BINDING_IDS, type BindingId, keyName } from '../input/bindings';
import type { Quality } from '../state/profile';
import { useGameStore } from '../state/store';
import { useGame, useText } from './context';

const PAD: Readonly<Record<BindingId, string>> = {
  throttle: 'RT / R2', brake: 'LT / L2', left: '', right: '', handbrake: 'A / ✕', shiftDown: 'LB / L1', shiftUp: 'RB / R1', reset: 'B / ○',
  camera: 'Y / △', wipers: 'X / □', lights: 'D-pad ↑', voice: '', gearbox: '', mode: 'View / Create',
};

export function Choice<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Dialog in the middle of the screen. */
export function Sheet({ title, children }: { title: string; children: ReactNode }) {
  const text = useText();
  const game = useGame();
  return (
    <div className="veil">
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="esc" onClick={() => game?.openPanel(null)} autoFocus>
            <kbd>Esc</kbd> {text.close}
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export function ControlsPanel() {
  const text = useText();
  const game = useGame();
  const bindings = useGameStore((s) => s.profile.bindings);
  const [waiting, setWaiting] = useState<string | null>(null);
  useEffect(() => () => game?.cancelCapture(), [game]);

  const change = (id: BindingId, slot: number): void => {
    setWaiting(`${id}${slot}`);
    game?.captureKey(id, slot, () => setWaiting(null));
  };

  return (
    <Sheet title={text.controls}>
      <p className="quiet">{text.rebindHint}</p>
      <table className="bindings">
        <thead>
          <tr>
            <td />
            <th scope="col">{text.keyboard}</th>
            <th scope="col">{text.pad}</th>
          </tr>
        </thead>
        <tbody>
          {BINDING_IDS.map((id) => (
            <tr key={id}>
              <th scope="row">{text.binding[id]}</th>
              <td>
                {[0, 1].map((slot) => {
                  const code = bindings[id][slot];
                  if (!code && slot > bindings[id].length) return null;
                  const label = waiting === `${id}${slot}` ? text.press : code ? keyName(code) : '+';
                  return (
                    <button
                      key={slot}
                      type="button"
                      className={code ? 'key' : 'key empty'}
                      aria-label={`${text.binding[id]}: ${code ? keyName(code) : text.add}`}
                      onClick={() => change(id, slot)}
                    >
                      {label}
                    </button>
                  );
                })}
              </td>
              <td>{id === 'left' || id === 'right' ? text.stick : PAD[id]}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">{text.pauseKey}</th>
            <td>
              <kbd>Esc</kbd>
            </td>
            <td>Menu / Options</td>
          </tr>
        </tbody>
      </table>
      <button type="button" onClick={() => game?.resetBindings()}>
        {text.restore}
      </button>
    </Sheet>
  );
}

export function GraphicsPanel() {
  const text = useText();
  const game = useGame();
  const profile = useGameStore((s) => s.profile);
  const backend = useGameStore((s) => s.backend);
  const fps = useGameStore((s) => s.fps);
  return (
    <Sheet title={text.graphics}>
      <Choice<Quality>
        label={text.quality}
        value={profile.quality}
        options={[['low', text.qualities.low], ['medium', text.qualities.medium], ['high', text.qualities.high]]}
        onChange={(quality) => game?.changeSettings({ quality })}
      />
      <label className="choice">
        <span>{text.volume}</span>
        <input
          type="range" min={0} max={1} step={0.05} value={profile.volume}
          onChange={(e) => game?.changeSettings({ volume: Number(e.target.value) })}
        />
      </label>
      <Choice
        label={text.voice}
        value={profile.voice ? 'on' : 'off'}
        options={[['on', text.on], ['off', text.off]]}
        onChange={(v) => game?.changeSettings({ voice: v === 'on' })}
      />
      <Choice
        label={text.language}
        value={profile.language}
        options={[['it', 'Italiano'], ['en', 'English']]}
        onChange={(language) => game?.changeSettings({ language })}
      />
      <p className="quiet">
        {backend}, {fps} fps
      </p>
    </Sheet>
  );
}
