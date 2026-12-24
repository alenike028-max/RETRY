import { createContext, useContext } from 'react';
import type { Game } from '../game/game';
import { useGameStore } from '../state/store';
import { STRINGS, type Strings } from './i18n';

/** Null until the game has started. */
export const GameContext = createContext<Game | null>(null);

export function useGame(): Game | null {
  return useContext(GameContext);
}

export function useText(): Strings {
  return STRINGS[useGameStore((s) => s.profile.language)];
}
