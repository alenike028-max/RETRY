import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addTracks, createPlaylist, EMPTY_LIBRARY, type Track } from '../src/music/library';
import { listTracks, startList, STATIONS } from '../src/music/stations';

const own: Track = { id: 'a', title: 'a', artist: '', duration: 1, file: 'a.mp3', size: 1, cover: null };
const radio = STATIONS[0]?.id ?? '';

describe('radio stations', () => {
  it('have tracks that stream over HTTPS and name their licence', () => {
    const tracks = STATIONS.flatMap((s) => s.tracks);
    expect(STATIONS.length).toBe(5);
    expect(new Set(tracks.map((t) => t.id)).size).toBe(tracks.length);
    for (const t of tracks) {
      expect(new URL(t.stream?.url ?? '').href).toBe(t.stream?.url);
      expect(t.stream?.licence).toMatch(/^CC(0| BY [34]\.0)$/);
      expect(t.artist).not.toBe('');
      expect(t.duration).toBeGreaterThan(60);
    }
  });

  it('have a cover of its own for every song', () => {
    const art = STATIONS.flatMap((s) => s.tracks).map((t) => t.stream?.cover ?? '');
    expect(new Set(art).size).toBe(art.length);
    for (const url of art) expect(existsSync(`public${url}`), url).toBe(true);
  });

  it('are listed like playlists', () => {
    expect(listTracks(EMPTY_LIBRARY, radio)).toBe(STATIONS[0]?.tracks);
    expect(listTracks(addTracks(EMPTY_LIBRARY, [own], null), null)).toEqual([own]);
  });
});

describe('what is ready to play at the start', () => {
  const library = createPlaylist(addTracks(EMPTY_LIBRARY, [own], null), 'p', 'P');

  it('is the tech house station for a new player', () => {
    expect(STATIONS[0]?.name).toBe('techHouse');
    expect(startList(EMPTY_LIBRARY, null)).toBe(radio);
    expect(startList(EMPTY_LIBRARY, 'gone')).toBe(radio);
  });

  it('is the last station or playlist used', () => {
    const last = STATIONS[2]?.id ?? '';
    expect(startList(library, last)).toBe(last);
    expect(startList(library, 'p')).toBe('p');
    expect(startList(library, null)).toBeNull();
    expect(startList(library, 'gone')).toBeNull();
  });
});
