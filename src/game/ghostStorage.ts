import type { CarId } from './cars';

export interface SavedGhost {
  readonly car: CarId;
  readonly time: number;
  readonly frames: readonly number[];
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Storage failed'));
  });
}

let opened: Promise<IDBDatabase> | null = null;

function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  opened ??= (() => {
    const request = indexedDB.open('retry.ghosts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('ghosts');
    return done(request);
  })();
  return opened.then((db) => db.transaction('ghosts', mode).objectStore('ghosts'));
}

/** The player's best run, or null. Private windows may refuse storage: then there is no ghost. */
export async function loadGhost(key: string): Promise<SavedGhost | null> {
  try {
    return (await done((await store('readonly')).get(key) as IDBRequest<SavedGhost | undefined>)) ?? null;
  } catch {
    return null;
  }
}

/** Keeps a run if it is the fastest. Ghosts of past challenges are dropped. */
export async function saveGhost(key: string, ghost: SavedGhost): Promise<void> {
  try {
    const old = await loadGhost(key);
    if (old && old.time <= ghost.time) return;
    const ghosts = await store('readwrite');
    ghosts.put(ghost, key);
    if (!key.startsWith('daily:')) return;
    for (const other of await done(ghosts.getAllKeys())) if (typeof other === 'string' && other.startsWith('daily:') && other !== key) ghosts.delete(other);
  } catch {
    // The run still counts, without a ghost.
  }
}
