export interface LyricLine {
  timeSec: number;
  text: string;
}

export type LyricsStatus = 'idle' | 'loading' | 'synced' | 'plain' | 'instrumental' | 'empty';

export interface TrackLyricsState {
  status: LyricsStatus;
  syncedLines: LyricLine[];
  plainLines: string[];
  source: 'lrclib' | 'cache' | 'none';
}

export type SynthPreset =
  | 'synthwave'
  | 'lofi'
  | 'house'
  | 'indie'
  | 'ambient'
  | 'jazzhop'
  | 'neosoul'
  | 'electro';

export type DrumStyle = 'four-on-floor' | 'boom-bap' | 'synth-drive' | 'minimal' | 'ambient-pulse' | 'breakbeat';

export interface Track {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  featuring?: string;
  albumId: string;
  albumTitle: string;
  durationSec: number;
  explicit?: boolean;
  plays: number;
  addedAt: string;
  color: string;
  secondaryColor: string;
  genre: string;
  bpm: number;
  rootMidi: number;
  synthPreset: SynthPreset;
  drumStyle: DrumStyle;
  chords: number[][];
  melody: number[];
  lyrics: LyricLine[];
  audioUrl?: string;
  coverUrl?: string;
  normGainDb?: number;
  isLocalFile?: boolean;
  isNasTrack?: boolean;
}

export interface NasStatus {
  enabled: boolean;
  hostname: string;
  musicDir: string;
  trackCount: number;
  freeBytes: number;
  totalBytes: number;
}

export type PlaybackDeviceType = 'local' | 'sonos' | 'cast';

export interface PlaybackDevice {
  id: string;
  name: string;
  type: PlaybackDeviceType;
  available: boolean;
}

export interface Artist {
  id: string;
  name: string;
  verified: boolean;
  monthlyListeners: number;
  followers: number;
  bio: string;
  topCity: string;
  color: string;
  secondaryColor: string;
  coverUrl?: string;
  genres: string[];
}

export interface Album {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  year: number;
  type: 'Album' | 'EP' | 'Single';
  color: string;
  secondaryColor: string;
  coverUrl?: string;
  patternSeed: number;
  trackIds: string[];
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  owner: string;
  isCustom?: boolean;
  pinned?: boolean;
  color: string;
  secondaryColor: string;
  coverUrl?: string;
  patternSeed: number;
  followersCount: number;
  trackIds: string[];
}

export type RepeatMode = 'off' | 'context' | 'track';
export type RightPanelTab = 'npv' | 'queue';
export type LibraryFilter = 'all' | 'playlists' | 'artists' | 'albums' | 'local';
export type LibrarySort = 'recents' | 'added' | 'alphabetical' | 'creator';
export type LibraryViewMode = 'list' | 'compact' | 'grid';
export type HomeFeedChip = 'all' | 'music' | 'playlists';
export type SearchCategoryChip = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';
export type ListeningStatsRange = 'week' | 'month' | 'year' | 'all';

export interface ListeningStatTrack {
  trackId: string;
  title: string;
  artistName: string;
  plays: number;
  listenedSec: number;
}

export interface ListeningStatArtist {
  artistName: string;
  plays: number;
  listenedSec: number;
}

export interface ListeningPlayEvent {
  trackId: string;
  title: string;
  artistName: string;
  listenedSec: number;
  ts: number;
}

export interface ListeningStatsSummary {
  range: ListeningStatsRange;
  totalPlays: number;
  totalSeconds: number;
  uniqueTracks: number;
  uniqueArtists: number;
  activeDays: number;
  peakHour: number;
  hourDistribution: number[];
  topTracks: ListeningStatTrack[];
  topArtists: ListeningStatArtist[];
  recentPlays: ListeningPlayEvent[];
}
