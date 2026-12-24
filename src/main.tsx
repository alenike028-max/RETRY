import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Action } from './input/actions';
import { Game } from './game/game';
import { useGameStore } from './state/store';
import { App } from './ui/App';
import './ui/styles.css';

const root = document.getElementById('root');
const view = document.getElementById('view');
if (!root || !view) throw new Error('Missing page containers');

let game: Game | undefined;
const act = (action: Action): void => game?.act(action);

createRoot(root).render(
  <StrictMode>
    <App act={act} />
  </StrictMode>,
);

try {
  game = await Game.start(view);
  // Lets automated checks read the simulation. Stripped from production builds.
  if (import.meta.env.DEV) Object.assign(window, { retry: { game, store: useGameStore } });
} catch (cause) {
  console.error(cause);
  useGameStore.setState({ phase: 'error', error: cause instanceof Error ? cause.message : String(cause) });
}
