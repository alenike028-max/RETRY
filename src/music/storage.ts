import { type Library, type LibraryOrder, restoreLibrary, type Track } from './library';

const ORDER = 'order';

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Storage failed'));
  });
}

/** Copies of the player's songs, kept in this browser only. Nothing is uploaded. */
export class MusicStorage {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<MusicStorage> {
    const request = indexedDB.open('retry.music', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('tracks', { keyPath: 'id' });
      // Audio is apart, so listing the tracks does not touch it.
      request.result.createObjectStore('files');
      request.result.createObjectStore('state');
    };
    return new MusicStorage(await done(request));
  }

  async load(): Promise<Library> {
    const t = this.db.transaction(['tracks', 'state']);
    const [tracks, order] = await Promise.all([
      done(t.objectStore('tracks').getAll() as IDBRequest<Track[]>),
      done(t.objectStore('state').get(ORDER) as IDBRequest<LibraryOrder | undefined>),
    ]);
    return restoreLibrary(tracks, order);
  }

  file(id: string): Promise<Blob | undefined> {
    return done(this.db.transaction('files').objectStore('files').get(id) as IDBRequest<Blob | undefined>);
  }

  add(track: Track, file: Blob): Promise<void> {
    return this.write(['tracks', 'files'], (t) => {
      t.objectStore('tracks').put(track);
      t.objectStore('files').put(file, track.id);
    });
  }

  remove(id: string): Promise<void> {
    return this.write(['tracks', 'files'], (t) => {
      t.objectStore('tracks').delete(id);
      t.objectStore('files').delete(id);
    });
  }

  saveOrder({ tracks, playlists }: Library): Promise<void> {
    const order: LibraryOrder = { order: tracks.map((t) => t.id), playlists };
    return this.write(['state'], (t) => void t.objectStore('state').put(order, ORDER));
  }

  /** Resolves once everything is on disk, and rejects when the disk quota is used up. */
  private write(stores: string[], change: (t: IDBTransaction) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction(stores, 'readwrite');
      t.oncomplete = () => resolve();
      t.onabort = () => reject(t.error ?? new Error('Storage failed'));
      change(t);
    });
  }
}
