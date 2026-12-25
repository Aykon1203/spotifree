import type { Track } from '../types';

const DB_NAME = 'spotifree_local_audio_v1';
const STORE_NAME = 'audio_tracks';
const DB_VERSION = 1;

interface StoredLocalAudioRecord {
  id: string;
  title: string;
  artistName: string;
  fileName: string;
  durationSec: number;
  addedAt: string;
  blob: Blob;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'unknown'
  );
}

function openAudioDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function recordToTrack(rec: StoredLocalAudioRecord): Track {
  const url = URL.createObjectURL(rec.blob);
  return {
    id: rec.id,
    title: rec.title,
    artistId: `artist-${slugify(rec.artistName)}`,
    artistName: rec.artistName,
    albumId: 'album-local-files',
    albumTitle: 'Local Files',
    durationSec: rec.durationSec,
    plays: 1,
    addedAt: rec.addedAt,
    color: '#006450',
    secondaryColor: '#0a261e',
    genre: 'Local',
    bpm: 120,
    rootMidi: 60,
    synthPreset: 'indie',
    drumStyle: 'minimal',
    chords: [[0, 4, 7]],
    melody: [0, 4, 7, 12],
    lyrics: [],
    audioUrl: url,
    isLocalFile: true,
  };
}

export async function saveLocalTrackBlob(params: {
  id: string;
  title: string;
  artistName: string;
  fileName: string;
  durationSec: number;
  addedAt: string;
  blob: Blob;
}): Promise<void> {
  const db = await openAudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(params satisfies StoredLocalAudioRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadSavedLocalTracks(): Promise<Track[]> {
  const db = await openAudioDb();
  if (!db) return [];
  return new Promise<Track[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as StoredLocalAudioRecord[];
        resolve(rows.map(recordToTrack));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function clearSavedLocalTracks(): Promise<void> {
  const db = await openAudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
