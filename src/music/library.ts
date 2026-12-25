export interface Track {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  /** Seconds. */
  readonly duration: number;
  /** Original file name and size, to recognise a file added twice. */
  readonly file: string;
  readonly size: number;
  readonly cover: Blob | null;
  /** Set for radio tracks, which are played from the web. */
  readonly stream?: { readonly url: string; readonly cover: string; readonly page: string; readonly licence: string; readonly terms: string };
}

export interface Playlist {
  readonly id: string;
  readonly name: string;
  readonly tracks: readonly string[];
}

/** Every track, in the player's order, and the playlists made from them. */
export interface Library {
  readonly tracks: readonly Track[];
  readonly playlists: readonly Playlist[];
}

/** What is saved besides the tracks themselves. */
export interface LibraryOrder {
  readonly order: readonly string[];
  readonly playlists: readonly Playlist[];
}

export const EMPTY_LIBRARY: Library = { tracks: [], playlists: [] };

/** Tracks of a playlist, or all of them for null or an unknown playlist. */
export function tracksOf(library: Library, list: string | null): readonly Track[] {
  const playlist = library.playlists.find((p) => p.id === list);
  if (!playlist) return library.tracks;
  const byId = new Map(library.tracks.map((t) => [t.id, t]));
  return playlist.tracks.flatMap((id) => byId.get(id) ?? []);
}

function change(library: Library, list: string, edit: (p: Playlist) => Playlist): Library {
  return { ...library, playlists: library.playlists.map((p) => (p.id === list ? edit(p) : p)) };
}

export function addTracks(library: Library, tracks: readonly Track[], list: string | null): Library {
  const next: Library = { ...library, tracks: [...library.tracks, ...tracks] };
  return list ? tracks.reduce<Library>((l, t) => addToPlaylist(l, list, t.id), next) : next;
}

export function removeTrack(library: Library, id: string): Library {
  return {
    tracks: library.tracks.filter((t) => t.id !== id),
    playlists: library.playlists.map((p) => ({ ...p, tracks: p.tracks.filter((t) => t !== id) })),
  };
}

export function createPlaylist(library: Library, id: string, name: string): Library {
  const clean = name.trim();
  return clean ? { ...library, playlists: [...library.playlists, { id, name: clean, tracks: [] }] } : library;
}

export function renamePlaylist(library: Library, list: string, name: string): Library {
  return change(library, list, (p) => ({ ...p, name: name.trim() || p.name }));
}

export function deletePlaylist(library: Library, list: string): Library {
  return { ...library, playlists: library.playlists.filter((p) => p.id !== list) };
}

export function addToPlaylist(library: Library, list: string, id: string): Library {
  return change(library, list, (p) => (p.tracks.includes(id) ? p : { ...p, tracks: [...p.tracks, id] }));
}

export function removeFromPlaylist(library: Library, list: string, id: string): Library {
  return change(library, list, (p) => ({ ...p, tracks: p.tracks.filter((t) => t !== id) }));
}

/** Moves a track up (-1) or down (1) in a playlist, or in the full list for null. */
export function moveTrack(library: Library, list: string | null, id: string, by: -1 | 1): Library {
  const swap = <T>(items: readonly T[], from: number): readonly T[] => {
    const a = items[from];
    const b = items[from + by];
    if (a === undefined || b === undefined) return items;
    return items.map((item, i) => (i === from ? b : i === from + by ? a : item));
  };
  if (list === null) return { ...library, tracks: swap(library.tracks, library.tracks.findIndex((t) => t.id === id)) };
  return change(library, list, (p) => ({ ...p, tracks: swap(p.tracks, p.tracks.indexOf(id)) }));
}

/** Puts saved tracks back in order. Tracks missing from the order go last. */
export function restoreLibrary(tracks: readonly Track[], saved: LibraryOrder | undefined): Library {
  const place = new Map(saved?.order.map((id, i) => [id, i]));
  const known = new Set(tracks.map((t) => t.id));
  return {
    tracks: [...tracks].sort((a, b) => (place.get(a.id) ?? tracks.length) - (place.get(b.id) ?? tracks.length)),
    playlists: (saved?.playlists ?? []).map((p) => ({ ...p, tracks: p.tracks.filter((id) => known.has(id)) })),
  };
}

/** Play order. A shuffled queue starts from `first`, then visits every other track once. */
export function makeQueue(ids: readonly string[], first: string | null, shuffle: boolean, random: () => number = Math.random): string[] {
  if (!shuffle) return [...ids];
  const rest = ids.filter((id) => id !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j] as string, rest[i] as string];
  }
  return first !== null && ids.includes(first) ? [first, ...rest] : rest;
}

/** The track before or after `current`, going round at the ends. */
export function neighbour(queue: readonly string[], current: string | null, by: -1 | 1): string | null {
  const at = current === null ? -1 : queue.indexOf(current);
  if (at < 0) return queue[0] ?? null;
  return queue[(at + by + queue.length) % queue.length] ?? null;
}

const DUCKED = 0.35;

/** Lowers the music fast when somebody speaks and brings it back slowly. */
export function duck(level: number, speaking: boolean, dt: number): number {
  const target = speaking ? DUCKED : 1;
  return target + (level - target) * Math.exp(-dt * (speaking ? 9 : 2));
}
