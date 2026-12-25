import { type Library, type Track, tracksOf } from './library';
import { ALBUMS, STATION_TRACKS } from './stationData';

export type StationName = keyof typeof STATION_TRACKS;

export interface Station {
  readonly id: string;
  readonly name: StationName;
  readonly tracks: readonly Track[];
}

/** Cover drawn for the game by `tools/covers`. */
function coverOf(title: string): string {
  return `/covers/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.webp`;
}

/** Free music streamed from the Internet Archive, by the artists in `stationData.ts`. */
export const STATIONS: readonly Station[] = (Object.keys(STATION_TRACKS) as StationName[]).map((name) => ({
  id: `station:${name}`,
  name,
  tracks: STATION_TRACKS[name].map(([album, title, duration, file]) => ({
    id: `radio:${album}/${file}`,
    title,
    artist: ALBUMS[album].artist,
    duration,
    file,
    size: 0,
    cover: null,
    stream: {
      url: `https://archive.org/download/${album}/${file.split('/').map(encodeURIComponent).join('/')}`,
      cover: coverOf(title),
      page: `https://archive.org/details/${album}`,
      licence: ALBUMS[album].licence,
      terms: ALBUMS[album].terms,
    },
  })),
}));

export function stationOf(list: string | null): Station | undefined {
  return STATIONS.find((s) => s.id === list);
}

/** Tracks of a station or playlist, or all of the player's own for null. */
export function listTracks(library: Library, list: string | null): readonly Track[] {
  return stationOf(list)?.tracks ?? tracksOf(library, list);
}

/** The saved list if it still exists. Otherwise the player's own songs, or the first station when there are none. */
export function startList(library: Library, saved: string | null): string | null {
  if (stationOf(saved) || library.playlists.some((p) => p.id === saved)) return saved;
  return library.tracks.length > 0 ? null : (STATIONS[0]?.id ?? null);
}
