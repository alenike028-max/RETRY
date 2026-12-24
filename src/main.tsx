import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from './game/game';
import { useGameStore } from './state/store';
import { App } from './ui/App';
import './ui/styles.css';

const container = document.getElementById('root');
const view = document.getElementById('view');
if (!container || !view) throw new Error('Missing page containers');

const root = createRoot(container);
const draw = (game: Game | null): void =>
  root.render(
    <StrictMode>
      <App game={game} />
    </StrictMode>,
  );
draw(null);

try {
  const game = await Game.start(view);
  draw(game);
  // Lets automated checks read the simulation. Stripped from production builds.
  if (import.meta.env.DEV) Object.assign(window, { retry: { game, store: useGameStore } });
} catch (cause) {
  console.error(cause);
  useGameStore.setState({ phase: 'error', error: cause instanceof Error ? cause.message : String(cause) });
}
