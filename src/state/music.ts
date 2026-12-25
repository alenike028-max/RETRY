import { create } from 'zustand';
import { EMPTY_LIBRARY, type Library } from '../music/library';

export type MusicProblem = 'storage' | 'space' | 'format' | 'playback' | 'offline';

export interface MusicState {
  library: Library;
  /** Track being played or ready to play. */
  current: string | null;
  playing: boolean;
  /** Seconds into the track. */
  position: number;
  /** Object URLs of the covers, by track. */
  covers: Readonly<Record<string, string>>;
  importing: { readonly done: number; readonly total: number } | null;
  problem: MusicProblem | null;
  /** Files the browser could not read in the last import. */
  rejected: number;
}

/** What the music interface shows. `MusicPlayer` writes it; React only reads it. */
export const useMusicStore = create<MusicState>(() => ({
  library: EMPTY_LIBRARY,
  current: null,
  playing: false,
  position: 0,
  covers: {},
  importing: null,
  problem: null,
  rejected: 0,
}));
