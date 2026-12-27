import type { NasStatus, TrackLyricsState } from '../types';

const SNAPSHOT_KEY = 'spotifree_library_snapshot_v1';
const DB_NAME = 'spotifree_offline_v1';
const DB_VERSION = 1;
const LYRICS_STORE = 'lyrics_cache';
const AUDIO_STORE = 'offline_audio';
const MAX_CACHED_LYRICS = 500;

export interface RawNasTrackSnapshot {
  id: string;
  title: string;
  artistName: string;
  albumTitle: string;
  durationSec: number;
  addedAt: string;
  color: string;
  secondaryColor: string;
  fileName: string;
  audioUrl: string;
  coverUrl?: string;
  normGainDb?: number;
}

export interface LibrarySnapshot {
  status: NasStatus;
  tracks: RawNasTrackSnapshot[];
  cachedAt: number;
}

export function loadLibrarySnapshot(): LibrarySnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LibrarySnapshot>;
    if (!parsed.status || !Array.isArray(parsed.tracks)) return null;
    return {
      status: parsed.status,
      tracks: parsed.tracks,
      cachedAt: Number(parsed.cachedAt || 0),
    };
  } catch {
    return null;
  }
}

export function saveLibrarySnapshot(status: NasStatus, tracks: RawNasTrackSnapshot[]): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: LibrarySnapshot = {
      status,
      tracks,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(LYRICS_STORE)) {
            db.createObjectStore(LYRICS_STORE, { keyPath: 'trackId' });
          }
          if (!db.objectStoreNames.contains(AUDIO_STORE)) {
            db.createObjectStore(AUDIO_STORE, { keyPath: 'trackId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

interface StoredLyricsRecord {
  trackId: string;
  state: TrackLyricsState;
  savedAt: number;
}

export async function loadPersistedLyrics(trackId: string): Promise<TrackLyricsState | null> {
  const db = await openOfflineDb();
  if (!db || !trackId) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LYRICS_STORE, 'readonly');
      const req = tx.objectStore(LYRICS_STORE).get(trackId);
      req.onsuccess = () => {
        const rec = req.result as StoredLyricsRecord | undefined;
        if (rec && rec.state) {
          resolve({ ...rec.state, source: 'cache' });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePersistedLyrics(trackId: string, state: TrackLyricsState): Promise<void> {
  const db = await openOfflineDb();
  if (!db || !trackId) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LYRICS_STORE, 'readwrite');
      const store = tx.objectStore(LYRICS_STORE);
      store.put({ trackId, state, savedAt: Date.now() } satisfies StoredLyricsRecord);

      // Trim oldest entries if we exceed MAX_CACHED_LYRICS
      const countReq = store.count();
      countReq.onsuccess = () => {
        if (countReq.result > MAX_CACHED_LYRICS) {
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const rows = (allReq.result || []) as StoredLyricsRecord[];
            rows.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
            const excess = rows.length - MAX_CACHED_LYRICS;
            for (let i = 0; i < excess; i++) {
              store.delete(rows[i].trackId);
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deletePersistedLyrics(trackId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db || !trackId) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LYRICS_STORE, 'readwrite');
      tx.objectStore(LYRICS_STORE).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

interface StoredOfflineAudioRecord {
  trackId: string;
  blob: Blob;
  savedAt: number;
}

export async function listWebDownloadedTrackIds(): Promise<string[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).getAllKeys();
      req.onsuccess = () => {
        resolve(((req.result || []) as string[]).map(String));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveWebOfflineAudio(trackId: string, blob: Blob): Promise<void> {
  const db = await openOfflineDb();
  if (!db || !trackId) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).put({
        trackId,
        blob,
        savedAt: Date.now(),
      } satisfies StoredOfflineAudioRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getWebOfflineAudioBlob(trackId: string): Promise<Blob | null> {
  const db = await openOfflineDb();
  if (!db || !trackId) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).get(trackId);
      req.onsuccess = () => {
        const rec = req.result as StoredOfflineAudioRecord | undefined;
        resolve(rec?.blob || null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function removeWebOfflineAudio(trackId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db || !trackId) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
