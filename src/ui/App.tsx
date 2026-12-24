import { useEffect } from 'react';
import type { Action } from '../input/actions';
import { useGameStore } from '../state/store';
import { Controls } from './Controls';
import { Hud } from './Hud';
import { STRINGS } from './i18n';

/** Interface over the 3D view. `act` sends the same commands as the keyboard. */
export function App({ act }: { act: (action: Action) => void }) {
  const phase = useGameStore((s) => s.phase);
  const error = useGameStore((s) => s.error);
  const language = useGameStore((s) => s.language);
  const showHelp = useGameStore((s) => s.showHelp);
  const text = STRINGS[language];

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  if (phase === 'loading' || phase === 'error') {
    return (
      <main className="cover" role={phase === 'error' ? 'alert' : 'status'}>
        <h1 className="wordmark">RETRY</h1>
        <p>{phase === 'error' ? text.error : text.loading}</p>
        {phase === 'error' && (
          <>
            <p className="quiet">{text.errorHint}</p>
            <code>{error}</code>
          </>
        )}
      </main>
    );
  }

  if (phase === 'running') {
    return (
      <>
        <Hud text={text} />
        {showHelp && (
          <aside className="help">
            <Controls text={text} />
          </aside>
        )}
      </>
    );
  }

  return (
    <main className="menu">
      <section className="menu-lead">
        <h1 className="wordmark">RETRY</h1>
        <p className="menu-title">{phase === 'ready' ? text.title : text.paused}</p>
        <button type="button" className="primary" autoFocus onClick={() => act('confirm')}>
          {phase === 'ready' ? text.start : text.resume}
        </button>
        <p className="quiet">{text.startHint}</p>
        <MenuToggles act={act} />
      </section>
      <Controls text={text} />
    </main>
  );
}

function MenuToggles({ act }: { act: (action: Action) => void }) {
  const mode = useGameStore((s) => s.mode);
  const automatic = useGameStore((s) => s.automatic);
  const view = useGameStore((s) => s.view);
  const language = useGameStore((s) => s.language);
  const text = STRINGS[language];
  const items: readonly [Action, string][] = [
    ['mode', text.modes[mode]],
    ['gearbox', automatic ? text.automatic : text.manual],
    ['camera', text.views[view]],
    ['language', text.controls.language],
  ];
  return (
    <div className="toggles">
      {items.map(([action, label]) => (
        <button key={action} type="button" onClick={() => act(action)}>
          {label}
        </button>
      ))}
    </div>
  );
}
