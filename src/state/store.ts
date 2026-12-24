import { create } from 'zustand';
import type { DrivingMode } from '../physics/assists';
import type { SurfaceId } from '../physics/surfaces';
import type { CameraView } from '../render/cameraRig';
import { detectLanguage, type Language } from '../ui/i18n';

export type Phase = 'loading' | 'ready' | 'running' | 'paused' | 'error';

export interface GameState {
  phase: Phase;
  error: string;
  language: Language;
  showHelp: boolean;
  mode: DrivingMode;
  automatic: boolean;
  view: CameraView;
  /** Signed, in m/s. */
  speed: number;
  gear: number;
  rpm: number;
  surface: SurfaceId;
  padConnected: boolean;
  backend: string;
  fps: number;
}

/** What the interface shows. The game writes it; React only reads it. */
export const useGameStore = create<GameState>(() => ({
  phase: 'loading',
  error: '',
  language: detectLanguage(navigator.language),
  showHelp: false,
  mode: 'arcade',
  automatic: true,
  view: 'chase',
  speed: 0,
  gear: 1,
  rpm: 0,
  surface: 'asphalt',
  padConnected: false,
  backend: '',
  fps: 0,
}));
