import type { Album, Artist, Playlist, RepeatMode, Track } from '../types.ts';

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function formatCompactNumber(num: number): string {
  return new Intl.NumberFormat('en-US').format(num);
}

export function reorderList<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function buildPlaybackOrder(
  trackIds: string[],
  currentTrackId: string,
  shuffle: boolean,
  rng: () => number = Math.random,
): string[] {
  if (!shuffle || trackIds.length <= 1) return [...trackIds];
  const rest = trackIds.filter((id) => id !== currentTrackId);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return trackIds.includes(currentTrackId) ? [currentTrackId, ...rest] : rest;
}

export function computeNextTrackOutcome(params: {
  currentTrackId: string;
  playbackOrder: string[];
  userQueue: string[];
  repeatMode: RepeatMode;
  autoAdvance: boolean;
}): { nextTrackId: string | null; remainingUserQueue: string[]; shouldPlay: boolean } {
  const { currentTrackId, playbackOrder, userQueue, repeatMode, autoAdvance } = params;

  if (autoAdvance && repeatMode === 'track') {
    return { nextTrackId: currentTrackId, remainingUserQueue: userQueue, shouldPlay: true };
  }

  if (userQueue.length > 0) {
    return {
      nextTrackId: userQueue[0],
      remainingUserQueue: userQueue.slice(1),
      shouldPlay: true,
    };
  }

  if (playbackOrder.length === 0) {
    return { nextTrackId: currentTrackId, remainingUserQueue: [], shouldPlay: false };
  }

  const idx = playbackOrder.indexOf(currentTrackId);
  if (idx === -1) {
    return { nextTrackId: playbackOrder[0], remainingUserQueue: [], shouldPlay: true };
  }

  if (idx + 1 < playbackOrder.length) {
    return { nextTrackId: playbackOrder[idx + 1], remainingUserQueue: [], shouldPlay: true };
  }

  if (repeatMode === 'context' || !autoAdvance) {
    return {
      nextTrackId: playbackOrder[0],
      remainingUserQueue: [],
      shouldPlay: repeatMode !== 'off' || !autoAdvance,
    };
  }

  return { nextTrackId: playbackOrder[0], remainingUserQueue: [], shouldPlay: false };
}

export function searchCatalog(
  query: string,
  tracks: Track[],
  artists: Artist[],
  albums: Album[],
  playlists: Playlist[],
): {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { tracks: [], artists: [], albums: [], playlists: [] };
  }
  return {
    tracks: tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artistName.toLowerCase().includes(q) ||
        t.albumTitle.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q) ||
        (t.featuring && t.featuring.toLowerCase().includes(q)),
    ),
    artists: artists.filter(
      (a) => a.name.toLowerCase().includes(q) || a.genres.some((g) => g.toLowerCase().includes(q)),
    ),
    albums: albums.filter(
      (al) => al.title.toLowerCase().includes(q) || al.artistName.toLowerCase().includes(q),
    ),
    playlists: playlists.filter(
      (pl) => pl.title.toLowerCase().includes(q) || pl.description.toLowerCase().includes(q),
    ),
  };
}
