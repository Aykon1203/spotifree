export interface LyricLine {
  timeSec: number;
  text: string;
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
  patternSeed: number;
  followersCount: number;
  trackIds: string[];
}

export interface BrowseCategory {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  genreMatch: string;
  featuredTrackId: string;
}

export interface FriendActivityItem {
  id: string;
  friendName: string;
  initials: string;
  avatarColor: string;
  trackId: string;
  contextName: string;
  contextPath: string;
  timeAgo: string;
}

export interface WhatsNewItem {
  id: string;
  title: string;
  subtitle: string;
  type: 'Album' | 'Single' | 'Playlist';
  targetPath: string;
  releaseLabel: string;
  color: string;
  secondaryColor: string;
  patternSeed: number;
  isUnread?: boolean;
}

export type RepeatMode = 'off' | 'context' | 'track';
export type RightPanelTab = 'npv' | 'queue' | 'friends';
export type LibraryFilter = 'all' | 'playlists' | 'artists' | 'albums' | 'local';
export type LibrarySort = 'recents' | 'added' | 'alphabetical' | 'creator';
export type LibraryViewMode = 'list' | 'compact' | 'grid';
export type HomeFeedChip = 'all' | 'music' | 'originals';
export type SearchCategoryChip = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';
