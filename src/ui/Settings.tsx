import { useEffect, useState } from 'react';
import { BINDING_IDS, type BindingId, keyName } from '../input/bindings';
import type { Quality } from '../state/profile';
import { useGameStore } from '../state/store';
import { useGame, useText } from './context';
import { AccountPage } from './Account';
import { Credits } from './Credits';
import { SETTINGS_PAGES } from './hints';
import { MusicPage } from './Music';

const PAD: Readonly<Record<BindingId, string>> = {
  throttle: 'RT / R2', brake: 'LT / L2', left: '', right: '', handbrake: 'A / ✕', shiftDown: 'LB / L1', shiftUp: 'RB / R1', reset: 'B / ○',
  camera: 'Y / △', wipers: 'X / □', lights: 'D-pad ↑', voice: '', gearbox: '', mode: 'View / Create', restart: 'D-pad ↓',
  musicToggle: '', musicPrevious: 'D-pad ←', musicNext: 'D-pad →',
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

const PAGES = { controls: Controls, general: General, music: MusicPage, account: AccountPage, credits: Credits } as const;

/** Everything behind the cog, one tab at a time. */
export function Settings({ page }: { page: keyof typeof PAGES }) {
  const text = useText();
  const game = useGame();
  const Page = PAGES[page];
  return (
    <div className="veil">
      <section className="sheet" role="dialog" aria-modal="true" aria-label={text.settings}>
        <header>
          <h2>{text.settings}</h2>
          <div role="tablist" className="tabs">
            {SETTINGS_PAGES.map((id) => (
              <button key={id} type="button" role="tab" aria-selected={page === id} onClick={() => game?.openPanel(id)}>
                {text[id]}
              </button>
            ))}
          </div>
          <button type="button" className="esc" onClick={() => game?.openPanel(null)} autoFocus>
            <kbd>Esc</kbd> {text.close}
          </button>
        </header>
        <div role="tabpanel" key={page}>
          <Page />
        </div>
      </section>
    </div>
  );
}

export function SettingsButton() {
  const text = useText();
  const game = useGame();
  const teeth = Array.from({ length: 8 }, (_, i) => `rotate(${i * 45} 12 12)`);
  return (
    <button type="button" className="cog" aria-label={text.settings} title={text.settings} onClick={() => game?.openPanel(SETTINGS_PAGES[0])}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="6.6" />
        <circle cx="12" cy="12" r="2.5" />
        {teeth.map((t) => (
          <path key={t} d="M10.6 5.6L11 2.8H13L13.4 5.6" transform={t} />
        ))}
      </svg>
    </button>
  );
}

function Controls() {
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
    <>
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
            <th scope="row">{text.mouseLook}</th>
            <td colSpan={2}>{text.mouseLookKey}</td>
          </tr>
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
    </>
  );
}

function General() {
  const text = useText();
  const game = useGame();
  const profile = useGameStore((s) => s.profile);
  const backend = useGameStore((s) => s.backend);
  const fps = useGameStore((s) => s.fps);
  return (
    <>
      <Choice<Quality>
        label={text.quality}
        value={profile.quality}
        options={[['low', text.qualities.low], ['medium', text.qualities.medium], ['high', text.qualities.high]]}
        onChange={(quality) => game?.changeSettings({ quality })}
      />
      <Choice
        label={text.gearbox}
        value={profile.automatic ? 'auto' : 'manual'}
        options={[['auto', text.automatic], ['manual', text.manual]]}
        onChange={(v) => game?.changeSettings({ automatic: v === 'auto' })}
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
    </>
  );
}
