import { describe, expect, it } from 'vitest';
import {
  addToPlaylist, addTracks, createPlaylist, deletePlaylist, duck, EMPTY_LIBRARY, type Library, makeQueue, moveTrack, neighbour, removeFromPlaylist, removeTrack, renamePlaylist,
  restoreLibrary, type Track, tracksOf,
} from '../src/music/library';

const track = (id: string): Track => ({ id, title: id, artist: '', duration: 1, file: `${id}.mp3`, size: 1, cover: null });
const ids = (library: Library, list: string | null): string[] => tracksOf(library, list).map((t) => t.id);
const three = addTracks(EMPTY_LIBRARY, ['a', 'b', 'c'].map(track), null);

describe('library', () => {
  it('puts tracks added from a playlist in that playlist too', () => {
    const l = addTracks(createPlaylist(three, 'p', ' Night '), [track('d')], 'p');
    expect(l.playlists[0]?.name).toBe('Night');
    expect(ids(l, null)).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(l, 'p')).toEqual(['d']);
  });

  it('keeps each track once per playlist', () => {
    const l = addToPlaylist(addToPlaylist(createPlaylist(three, 'p', 'P'), 'p', 'b'), 'p', 'b');
    expect(ids(l, 'p')).toEqual(['b']);
    expect(ids(removeFromPlaylist(l, 'p', 'b'), 'p')).toEqual([]);
    expect(ids(l, null)).toEqual(['a', 'b', 'c']);
  });

  it('removes a deleted track from every playlist', () => {
    const l = removeTrack(addToPlaylist(createPlaylist(three, 'p', 'P'), 'p', 'b'), 'b');
    expect(ids(l, null)).toEqual(['a', 'c']);
    expect(l.playlists[0]?.tracks).toEqual([]);
  });

  it('moves tracks within one list only, and never past its ends', () => {
    let l = createPlaylist(three, 'p', 'P');
    for (const id of ['a', 'b', 'c']) l = addToPlaylist(l, 'p', id);
    l = moveTrack(l, 'p', 'c', -1);
    expect(ids(l, 'p')).toEqual(['a', 'c', 'b']);
    expect(ids(l, null)).toEqual(['a', 'b', 'c']);
    expect(ids(moveTrack(l, null, 'a', -1), null)).toEqual(['a', 'b', 'c']);
    expect(ids(moveTrack(l, null, 'a', 1), null)).toEqual(['b', 'a', 'c']);
  });

  it('renames and deletes playlists, ignoring empty names', () => {
    const l = createPlaylist(three, 'p', 'P');
    expect(renamePlaylist(l, 'p', '  ').playlists[0]?.name).toBe('P');
    expect(renamePlaylist(l, 'p', 'Q').playlists[0]?.name).toBe('Q');
    expect(deletePlaylist(l, 'p').playlists).toEqual([]);
    expect(createPlaylist(three, 'q', ' ')).toBe(three);
  });

  it('restores the saved order and survives missing or unlisted tracks', () => {
    const saved = { order: ['c', 'gone', 'a'], playlists: [{ id: 'p', name: 'P', tracks: ['gone', 'a'] }] };
    const l = restoreLibrary(['a', 'b', 'c'].map(track), saved);
    expect(ids(l, null)).toEqual(['c', 'a', 'b']);
    expect(ids(l, 'p')).toEqual(['a']);
    expect(ids(restoreLibrary([track('a')], undefined), null)).toEqual(['a']);
  });
});

describe('queue', () => {
  it('goes round in both directions', () => {
    expect(neighbour(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(neighbour(['a', 'b', 'c'], 'a', -1)).toBe('c');
    expect(neighbour(['a', 'b'], 'gone', 1)).toBe('a');
    expect(neighbour([], 'a', 1)).toBeNull();
  });

  it('shuffles every track once, starting from the current one', () => {
    const q = makeQueue(['a', 'b', 'c', 'd'], 'c', true, () => 0.3);
    expect(q[0]).toBe('c');
    expect([...q].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(makeQueue(['a', 'b'], 'b', false)).toEqual(['a', 'b']);
  });
});

describe('ducking under the co-driver', () => {
  it('drops quickly and returns gently', () => {
    let level = 1;
    for (let i = 0; i < 20; i++) level = duck(level, true, 1 / 60);
    expect(level).toBeLessThan(0.45);
    const low = level;
    level = duck(level, false, 1 / 60);
    expect(level - low).toBeLessThan(0.05);
    for (let i = 0; i < 180; i++) level = duck(level, false, 1 / 60);
    expect(level).toBeGreaterThan(0.97);
  });
});
