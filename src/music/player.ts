import { useMusicStore } from '../state/music';
import { updateProfile, useGameStore } from '../state/store';
import { addToPlaylist, addTracks, duck, type Library, makeQueue, neighbour, removeTrack, type Track } from './library';
import { listTracks, startList, stationOf } from './stations';
import { MusicStorage } from './storage';
import { readTags } from './tags';

const COVER_SIZE = 320;
/** Going back later than this restarts the track instead. */
const RESTART_AFTER = 3;

const get = useMusicStore.getState;
const set = useMusicStore.setState;
const profile = () => useGameStore.getState().profile;

/** Tracks that may fail in a row before a station is considered unreachable. */
const RADIO_TRIES = 3;

/** Plays the radio, and the player's own files from copies kept in this browser. */
export class MusicPlayer {
  private readonly audio = new Audio();
  private readonly storage: Promise<MusicStorage>;
  private queue: string[] = [];
  /** Track loaded in the audio element. */
  private loaded: string | null = null;
  private level = 1;
  /** Tracks that failed in a row, so a broken playlist cannot loop forever. */
  private failures = 0;

  constructor() {
    const { audio } = this;
    audio.addEventListener('timeupdate', () => set({ position: audio.currentTime }));
    audio.addEventListener('playing', () => {
      this.failures = 0;
      set({ playing: true, problem: null });
    });
    audio.addEventListener('pause', () => set({ playing: false }));
    audio.addEventListener('ended', () => void this.skip(1));
    audio.addEventListener('error', () => {
      if (audio.src) this.failed();
    });
    this.applyVolume();
    this.storage = MusicStorage.open();
    void this.load();
    this.connectMediaKeys();
  }

  private async load(): Promise<void> {
    try {
      const library = await (await this.storage).load();
      set({ library, covers: Object.fromEntries(library.tracks.flatMap((t) => (t.cover ? [[t.id, URL.createObjectURL(t.cover)]] : []))) });
    } catch {
      set({ problem: 'storage' });
    }
    // The radio works even where nothing can be saved. Leave alone what was started meanwhile.
    if (get().current) return;
    updateProfile({ playlist: startList(get().library, profile().playlist) });
    this.cue(this.opening(profile().playlist));
  }

  // --- Playback ---

  toggle(): void {
    if (!this.audio.paused) this.audio.pause();
    else if (get().current) void this.play();
  }

  /** Plays a track, and goes on with the rest of the list it was picked from. */
  playFrom(list: string | null, id?: string): void {
    updateProfile({ playlist: list });
    const first = id ?? this.opening(list);
    if (!first) return;
    this.failures = 0;
    this.cue(first);
    if (first === this.loaded) this.audio.currentTime = 0;
    void this.play();
  }

  async skip(by: -1 | 1): Promise<void> {
    if (by === -1 && this.audio.currentTime > RESTART_AFTER) {
      this.audio.currentTime = 0;
      return;
    }
    const next = neighbour(this.queue, get().current, by);
    if (!next) return;
    if (next === this.loaded) this.audio.currentTime = 0;
    set({ current: next, position: 0 });
    await this.play();
  }

  seek(seconds: number): void {
    if (this.loaded === get().current) this.audio.currentTime = seconds;
    set({ position: seconds });
  }

  setShuffle(shuffle: boolean): void {
    updateProfile({ shuffle });
    this.refreshQueue();
  }

  setVolume(musicVolume: number): void {
    updateProfile({ musicVolume });
    this.applyVolume();
  }

  /** Call every frame with whether the co-driver is speaking. */
  update(dt: number, speaking: boolean): void {
    this.level = duck(this.level, speaking, dt);
    this.applyVolume();
  }

  /** A station starts anywhere, like a real one. */
  private opening(list: string | null): string | null {
    const tracks = listTracks(get().library, list);
    const at = profile().shuffle || stationOf(list) ? Math.floor(Math.random() * tracks.length) : 0;
    return tracks[at]?.id ?? null;
  }

  private cue(id: string | null): void {
    set({ current: id, position: 0 });
    this.refreshQueue();
  }

  private refreshQueue(): void {
    const { library, current } = get();
    const { playlist, shuffle } = profile();
    this.queue = makeQueue(listTracks(library, playlist).map((t) => t.id), current, shuffle || !!stationOf(playlist));
  }

  private async play(): Promise<void> {
    const { current, position } = get();
    if (!current) return;
    const track = this.track(current);
    if (this.loaded !== current) {
      this.audio.pause();
      const url = track?.stream?.url ?? (await this.copyOf(current));
      // Another track may have been picked while this one was being read.
      if (get().current !== current || this.loaded === current) return;
      this.unload();
      this.loaded = current;
      if (!url) return this.failed();
      this.audio.src = url;
      this.audio.currentTime = position;
    }
    this.describe(track);
    // Rejected when another call interrupts this one. Real errors reach the listener.
    await this.audio.play().catch(() => undefined);
  }

  private track(id: string): Track | undefined {
    return listTracks(get().library, profile().playlist).find((t) => t.id === id);
  }

  private async copyOf(id: string): Promise<string | null> {
    const file = await this.storage.then((s) => s.file(id)).catch(() => undefined);
    return file ? URL.createObjectURL(file) : null;
  }

  private failed(): void {
    this.failures++;
    const radio = !!stationOf(profile().playlist);
    set({ playing: false, problem: radio ? 'offline' : 'playback' });
    if (this.failures < (radio ? RADIO_TRIES : this.queue.length)) void this.skip(1);
  }

  private unload(): void {
    if (this.audio.src) URL.revokeObjectURL(this.audio.src);
    this.audio.removeAttribute('src');
    this.loaded = null;
  }

  private applyVolume(): void {
    // Squared, because loudness is not linear.
    this.audio.volume = profile().musicVolume ** 2 * this.level;
  }

  private connectMediaKeys(): void {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', () => this.toggle());
    navigator.mediaSession.setActionHandler('pause', () => this.toggle());
    navigator.mediaSession.setActionHandler('nexttrack', () => void this.skip(1));
    navigator.mediaSession.setActionHandler('previoustrack', () => void this.skip(-1));
  }

  private describe(track: Track | undefined): void {
    if (!track || !('mediaSession' in navigator)) return;
    const cover = track.stream?.cover ?? get().covers[track.id];
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist, artwork: cover ? [{ src: cover }] : [] });
  }

  // --- Library ---

  /** Applies a change to the order or the playlists, and saves it. */
  edit(change: (library: Library) => Library): void {
    const library = change(get().library);
    set({ library });
    const { playlist } = profile();
    if (!stationOf(playlist) && !library.playlists.some((p) => p.id === playlist)) updateProfile({ playlist: null });
    this.refreshQueue();
    void this.storage.then((s) => s.saveOrder(library)).catch(() => set({ problem: 'storage' }));
  }

  /** Copies files into the browser, and into a playlist when one is given. */
  async import(files: readonly File[], list: string | null): Promise<void> {
    if (get().importing || files.length === 0) return;
    set({ importing: { done: 0, total: files.length }, problem: null, rejected: 0 });
    // Asks the browser not to clear the songs when the disk fills up.
    void navigator.storage?.persist?.().catch(() => false);
    for (const [i, file] of files.entries()) {
      const same = get().library.tracks.find((t) => t.file === file.name && t.size === file.size);
      if (same) {
        if (list) this.edit((l) => addToPlaylist(l, list, same.id));
      } else {
        const track = await describeFile(file);
        if (!track) set({ rejected: get().rejected + 1, problem: 'format' });
        else {
          try {
            await (await this.storage).add(track, file);
          } catch (cause) {
            set({ problem: cause instanceof DOMException && cause.name === 'QuotaExceededError' ? 'space' : 'storage' });
            break;
          }
          if (track.cover) set({ covers: { ...get().covers, [track.id]: URL.createObjectURL(track.cover) } });
          this.edit((l) => addTracks(l, [track], list));
          if (!get().current) this.cue(track.id);
        }
      }
      set({ importing: { done: i + 1, total: files.length } });
    }
    set({ importing: null });
  }

  /** Deletes the copy in the browser. The original file is untouched. */
  remove(id: string): void {
    if (get().current === id) {
      const next = neighbour(this.queue, id, 1);
      this.audio.pause();
      this.unload();
      set({ current: next === id ? null : next, position: 0 });
    }
    this.edit((l) => removeTrack(l, id));
    const { [id]: cover, ...covers } = get().covers;
    if (cover) URL.revokeObjectURL(cover);
    set({ covers });
    void this.storage.then((s) => s.remove(id)).catch(() => set({ problem: 'storage' }));
  }
}

/** Null when the browser cannot play the file. */
async function describeFile(file: File): Promise<Track | null> {
  const [duration, tags] = await Promise.all([measure(file), readTags(file)]);
  if (duration === null) return null;
  return { id: crypto.randomUUID(), title: tags.title, artist: tags.artist, duration, file: file.name, size: file.size, cover: tags.cover && (await shrink(tags.cover)) };
}

function measure(file: File): Promise<number | null> {
  const probe = new Audio();
  probe.preload = 'metadata';
  const url = URL.createObjectURL(file);
  return new Promise<number | null>((resolve) => {
    probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) ? probe.duration : 0);
    probe.onerror = () => resolve(null);
    setTimeout(() => resolve(null), 10_000);
    probe.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/** Square thumbnail, so hundreds of covers stay light. Null when the image is damaged. */
async function shrink(cover: Blob): Promise<Blob | null> {
  try {
    const image = await createImageBitmap(cover);
    const side = Math.min(image.width, image.height);
    const size = Math.min(side, COVER_SIZE);
    const canvas = new OffscreenCanvas(size, size);
    canvas.getContext('2d')?.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    image.close();
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  } catch {
    return null;
  }
}
