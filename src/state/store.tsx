import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SpotiFreeAudioEngine } from '../audio/audioEngine';
import {
  EQ_BANDS,
  EQ_PRESETS,
  type EqPresetId,
  clampEqGain,
  getPresetGains,
} from '../audio/eqPresets';
import { loadSavedLocalTracks, saveLocalTrackBlob } from '../storage/localAudioDb';
import {
  deletePersistedLyrics,
  listWebDownloadedTrackIds,
  loadLibrarySnapshot,
  loadPersistedLyrics,
  removeWebOfflineAudio,
  saveLibrarySnapshot,
  savePersistedLyrics,
  saveWebOfflineAudio,
  type RawNasTrackSnapshot,
} from '../storage/offlineCache';
import {
  Album,
  Artist,
  LibraryFilter,
  LibrarySort,
  LibraryViewMode,
  ListeningPlayEvent,
  ListeningStatsRange,
  ListeningStatsSummary,
  NasStatus,
  PlaybackDevice,
  Playlist,
  RepeatMode,
  RightPanelTab,
  Track,
  TrackLyricsState,
} from '../types';
import { parseLrc, splitPlainLyrics } from './lyricsLogic';
import {
  aggregateLocalStats,
  clampCrossfadeSec,
  partitionDuplicateTrackIds,
} from './statsLogic';
import {
  getAndroidBridge,
  isNativeAndroidApp,
  resolveAbsoluteUrl,
  setNativeCastingActive,
  type NativeAndroidEventPayload,
  type NativeAndroidEventType,
} from '../native/androidBridge';
import {
  buildPlaybackOrder,
  computeNextTrackOutcome,
  formatCompactNumber,
  formatDuration,
  reorderList,
  searchCatalog,
} from './playerLogic';

export {
  buildPlaybackOrder,
  computeNextTrackOutcome,
  formatCompactNumber,
  formatDuration,
  reorderList,
  searchCatalog,
};

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'unknown'
  );
}

function isLegacyMockId(id: string): boolean {
  return (
    id.startsWith('trk-') ||
    id.startsWith('art-') ||
    id.startsWith('alb-') ||
    id === 'pl-discover-weekly' ||
    id === 'pl-midnight-synthwave' ||
    id === 'pl-lofi-coding' ||
    id === 'pl-deep-house-horizon' ||
    id === 'pl-indie-golden-hour' ||
    id === 'pl-velvet-soul-jazz' ||
    id === 'pl-top-global'
  );
}

function sanitizeCustomPlaylists(playlists: Playlist[]): Playlist[] {
  return playlists
    .filter((pl) => !(pl.id === 'pl-custom-1' && pl.title === 'Late Night Ship & Build'))
    .map((pl) => ({
      ...pl,
      trackIds: (pl.trackIds || []).filter((tid) => !isLegacyMockId(tid)),
    }));
}

interface PersistedState {
  likedTrackIds: string[];
  customPlaylists: Playlist[];
  savedPlaylistIds: string[];
  savedAlbumIds: string[];
  followedArtistIds: string[];
  recentSearches: string[];
  recentlyPlayedIds: string[];
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  eqEnabled?: boolean;
  eqPreset?: EqPresetId;
  eqBands?: number[];
  normalizeVolume?: boolean;
  crossfadeSec?: number;
  leftSidebarCollapsed: boolean;
  leftSidebarWidth: number;
  rightSidebarOpen: boolean;
  rightSidebarTab: RightPanelTab;
  currentTrackId: string;
  userQueue?: string[];
  contextTrackIds?: string[];
  playbackOrder?: string[];
  contextLabel: string;
  contextPath: string;
  activeDevice: string;
}

const STORAGE_KEY = 'spotifree_xpui_state_v1';
const PLAYBACK_POS_KEY = 'spotifree_playback_pos_v1';
const LOCAL_STATS_KEY = 'spotifree_local_stats_v1';

function loadLocalPlayEvents(): ListeningPlayEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ListeningPlayEvent[]) : [];
  } catch {
    return [];
  }
}

function appendLocalPlayEvent(ev: ListeningPlayEvent): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadLocalPlayEvents();
    existing.push(ev);
    const trimmed = existing.length > 2000 ? existing.slice(-2000) : existing;
    window.localStorage.setItem(LOCAL_STATS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors
  }
}

interface SavedPlaybackPosition {
  trackId: string;
  positionSec: number;
}

function loadSavedPlaybackPosition(): SavedPlaybackPosition | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PLAYBACK_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPlaybackPosition>;
    if (
      typeof parsed.trackId === 'string' &&
      parsed.trackId &&
      typeof parsed.positionSec === 'number' &&
      Number.isFinite(parsed.positionSec) &&
      parsed.positionSec > 0
    ) {
      return { trackId: parsed.trackId, positionSec: parsed.positionSec };
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

function savePlaybackPositionNow(trackId: string, positionSec: number): void {
  if (typeof window === 'undefined' || !trackId) return;
  try {
    const safeSec = Number.isFinite(positionSec) && positionSec > 0 ? Math.round(positionSec * 10) / 10 : 0;
    window.localStorage.setItem(
      PLAYBACK_POS_KEY,
      JSON.stringify({ trackId, positionSec: safeSec }),
    );
  } catch {
    // Ignore quota errors
  }
}

const DEFAULT_PERSISTED: PersistedState = {
  likedTrackIds: [],
  customPlaylists: [],
  savedPlaylistIds: [],
  savedAlbumIds: [],
  followedArtistIds: [],
  recentSearches: [],
  recentlyPlayedIds: [],
  volume: 0.78,
  isMuted: false,
  shuffle: false,
  repeatMode: 'off',
  eqEnabled: false,
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0],
  normalizeVolume: true,
  crossfadeSec: 0,
  leftSidebarCollapsed: false,
  leftSidebarWidth: 300,
  rightSidebarOpen: true,
  rightSidebarTab: 'npv',
  currentTrackId: '',
  userQueue: [],
  contextTrackIds: [],
  playbackOrder: [],
  contextLabel: 'Your Library',
  contextPath: '/collection/local-files',
  activeDevice: 'This Web Browser (SpotiFree Audio)',
};

function loadPersistedState(): PersistedState {
  if (typeof window === 'undefined') return DEFAULT_PERSISTED;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const merged: PersistedState = { ...DEFAULT_PERSISTED, ...parsed };
    const safeTab: RightPanelTab = merged.rightSidebarTab === 'queue' ? 'queue' : 'npv';
    return {
      ...merged,
      rightSidebarTab: safeTab,
      likedTrackIds: (merged.likedTrackIds || []).filter((id) => !isLegacyMockId(id)),
      customPlaylists: sanitizeCustomPlaylists(merged.customPlaylists || []),
      savedPlaylistIds: (merged.savedPlaylistIds || []).filter((id) => !isLegacyMockId(id)),
      savedAlbumIds: (merged.savedAlbumIds || []).filter((id) => !isLegacyMockId(id)),
      followedArtistIds: (merged.followedArtistIds || []).filter((id) => !isLegacyMockId(id)),
      recentlyPlayedIds: (merged.recentlyPlayedIds || []).filter((id) => !isLegacyMockId(id)),
      recentSearches: (merged.recentSearches || []).filter(
        (q) => !['Synthwave', 'Kaori Mori', 'Midnight Overpass', 'Deep House'].includes(q),
      ),
      currentTrackId: isLegacyMockId(merged.currentTrackId || '') ? '' : merged.currentTrackId || '',
      userQueue: (merged.userQueue || []).filter((id) => !isLegacyMockId(id)),
      contextTrackIds: (merged.contextTrackIds || []).filter((id) => !isLegacyMockId(id)),
      playbackOrder: (merged.playbackOrder || []).filter((id) => !isLegacyMockId(id)),
      contextPath:
        merged.contextPath && merged.contextPath.includes('pl-discover-weekly')
          ? '/collection/local-files'
          : merged.contextPath || '/collection/local-files',
      contextLabel:
        merged.contextLabel === 'Discover Weekly' ? 'Your Library' : merged.contextLabel || 'Your Library',
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

export interface SpotiFreeContextValue {
  // Routing
  currentPath: string;
  canGoBack: boolean;
  canGoForward: boolean;
  navigate: (path: string) => void;
  goBack: () => void;
  goForward: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;

  // Catalog + Local / Pi NAS Files
  allTracks: Track[];
  localTracks: Track[];
  nasStatus: NasStatus | null;
  nasSyncing: boolean;
  rescanNas: () => Promise<void>;
  artists: Artist[];
  albums: Album[];
  allPlaylists: Playlist[];
  getTrack: (id: string) => Track | undefined;
  getArtist: (id: string) => Artist | undefined;
  getAlbum: (id: string) => Album | undefined;
  getPlaylist: (id: string) => Playlist | undefined;
  importLocalFiles: (files: FileList | File[]) => Promise<void>;

  // Playback
  currentTrack: Track | null;
  currentTrackLyrics: TrackLyricsState;
  refreshCurrentTrackLyrics: () => void;
  isPlaying: boolean;
  progressSec: number;
  volume: number;
  isMuted: boolean;
  effectiveVolume: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  contextLabel: string;
  contextPath: string;
  userQueue: string[];
  upcomingContextIds: string[];
  recentlyPlayedIds: string[];
  devices: PlaybackDevice[];
  activeDeviceId: string;
  activeDevice: string;
  devicesRefreshing: boolean;
  transferringDeviceId: string | null;
  refreshDevices: (forceScan?: boolean) => Promise<void>;
  transferPlayback: (targetId: string) => Promise<void>;
  setActiveDevice: (device: string) => void;
  playTrack: (trackId: string, contextIds?: string[], contextLabel?: string, contextPath?: string) => void;
  togglePlayPause: () => void;
  skipNext: () => void;
  skipPrevious: () => void;
  seekTo: (sec: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  addToQueue: (trackId: string) => void;
  addTracksToQueue: (trackIds: string[]) => void;
  playNext: (trackId: string) => void;
  playTracksNext: (trackIds: string[]) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  removeFromQueue: (queueIndex: number) => void;
  clearQueue: () => void;
  sampleSpectrum: (target: Uint8Array<ArrayBuffer>) => boolean;

  // Equalizer & Audio Enhancements
  eqEnabled: boolean;
  eqPreset: EqPresetId;
  eqBands: number[];
  eqModalOpen: boolean;
  setEqModalOpen: (open: boolean) => void;
  setEqEnabled: (enabled: boolean) => void;
  selectEqPreset: (preset: EqPresetId) => void;
  setEqBandGain: (bandIndex: number, gainDb: number) => void;
  resetEq: () => void;
  normalizeVolume: boolean;
  setNormalizeVolume: (enabled: boolean) => void;
  crossfadeSec: number;
  setCrossfadeSec: (sec: number) => void;

  // Duplicate Playlist Add Confirmation
  pendingDuplicateAdd: {
    playlistId: string;
    playlistTitle: string;
    trackIds: string[];
    duplicateIds: string[];
    newIds: string[];
  } | null;
  resolveDuplicateAdd: (choice: 'cancel' | 'new-only' | 'add-all') => void;

  // Listening Stats & SpotiFree Wrapped
  wrappedModalOpen: boolean;
  setWrappedModalOpen: (open: boolean) => void;
  fetchListeningStats: (range: ListeningStatsRange) => Promise<ListeningStatsSummary>;

  // Offline Downloads
  downloadedTrackIds: string[];
  downloadingTrackIds: string[];
  isTrackDownloaded: (trackId: string) => boolean;
  isTrackDownloading: (trackId: string) => boolean;
  areAllTracksDownloaded: (trackIds: string[]) => boolean;
  downloadTrack: (trackId: string) => Promise<void>;
  downloadTracks: (trackIds: string[], label?: string) => Promise<void>;
  removeDownloadedTrack: (trackId: string) => Promise<void>;
  removeDownloadedTracks: (trackIds: string[], label?: string) => Promise<void>;

  // Library & Playlists
  likedTrackIds: string[];
  isTrackLiked: (trackId: string) => boolean;
  toggleLikeTrack: (trackId: string) => void;
  setTracksLiked: (trackIds: string[], liked: boolean) => void;
  savedPlaylistIds: string[];
  toggleSavePlaylist: (playlistId: string) => void;
  savedAlbumIds: string[];
  toggleSaveAlbum: (albumId: string) => void;
  followedArtistIds: string[];
  toggleFollowArtist: (artistId: string) => void;
  createCustomPlaylist: (seedTrackIds?: string | string[]) => Playlist;
  updateCustomPlaylist: (
    id: string,
    patch: { title: string; description: string; color: string; coverUrl?: string | null },
  ) => void;
  uploadPlaylistCover: (playlistId: string, file: File) => Promise<string | null>;
  deleteCustomPlaylist: (id: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  addTracksToPlaylist: (playlistId: string, trackIds: string[]) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  removeTracksFromPlaylist: (playlistId: string, trackIds: string[]) => void;
  togglePinPlaylist: (playlistId: string) => void;

  // Recent searches
  recentSearches: string[];
  recordRecentSearch: (term: string) => void;
  removeRecentSearch: (term: string) => void;
  clearRecentSearches: () => void;

  // Layout & Panels
  leftSidebarCollapsed: boolean;
  setLeftSidebarCollapsed: (collapsed: boolean) => void;
  leftSidebarWidth: number;
  setLeftSidebarWidth: (width: number) => void;
  libraryFilter: LibraryFilter;
  setLibraryFilter: (f: LibraryFilter) => void;
  librarySort: LibrarySort;
  setLibrarySort: (s: LibrarySort) => void;
  libraryViewMode: LibraryViewMode;
  setLibraryViewMode: (m: LibraryViewMode) => void;
  rightSidebarOpen: boolean;
  setRightSidebarOpen: (open: boolean) => void;
  rightSidebarTab: RightPanelTab;
  setRightSidebarTab: (tab: RightPanelTab) => void;
  openRightPanel: (tab: RightPanelTab) => void;

  // Modals, Mobile Sheet, PWA Install & Toasts
  editingPlaylistId: string | null;
  setEditingPlaylistId: (id: string | null) => void;
  deletingPlaylistId: string | null;
  setDeletingPlaylistId: (id: string | null) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
  mobilePlayerOpen: boolean;
  setMobilePlayerOpen: (open: boolean) => void;
  canInstallPwa: boolean;
  isStandalonePwa: boolean;
  installModalOpen: boolean;
  setInstallModalOpen: (open: boolean) => void;
  triggerPwaInstall: () => Promise<void>;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const SpotiFreeContext = createContext<SpotiFreeContextValue | null>(null);

export const SpotiFreeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = useMemo(() => loadPersistedState(), []);

  // Navigation history stack
  const initialHash =
    typeof window !== 'undefined' && window.location.hash.startsWith('#/')
      ? window.location.hash.slice(1)
      : '/';
  const [history, setHistory] = useState<string[]>([initialHash]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);
  const currentPath = history[historyIdx] || '/';

  const [searchQuery, setSearchQueryState] = useState<string>(() =>
    currentPath.startsWith('/search/') ? decodeURIComponent(currentPath.slice('/search/'.length)) : '',
  );

  // Real local & Raspberry Pi NAS audio tracks only (no mock catalog!)
  const initialSnapshot = useMemo(() => loadLibrarySnapshot(), []);
  const [deviceLocalTracks, setDeviceLocalTracks] = useState<Track[]>([]);
  const [nasTracks, setNasTracks] = useState<Track[]>([]);
  const [nasStatus, setNasStatus] = useState<NasStatus | null>(() =>
    initialSnapshot?.status?.enabled ? initialSnapshot.status : null,
  );
  const [nasSyncing, setNasSyncing] = useState<boolean>(false);
  const [nasBootDone, setNasBootDone] = useState<boolean>(false);
  const nasHydratedRef = useRef<boolean>(false);

  // Offline downloads state (native Android app storage or web IndexedDB)
  const [downloadedTrackIds, setDownloadedTrackIds] = useState<string[]>(() => {
    const bridge = getAndroidBridge();
    if (bridge?.getDownloadedTrackIds) {
      try {
        const parsed = JSON.parse(bridge.getDownloadedTrackIds());
        if (Array.isArray(parsed)) return parsed.map(String);
      } catch {
        // Ignore parse error
      }
    }
    return [];
  });
  const [downloadingTrackIds, setDownloadingTrackIds] = useState<string[]>([]);
  const pendingNativeDownloadsRef = useRef<Map<string, (ok: boolean) => void>>(new Map());

  const localTracks = useMemo(
    () => (nasStatus?.enabled ? [...nasTracks, ...deviceLocalTracks] : deviceLocalTracks),
    [nasStatus?.enabled, nasTracks, deviceLocalTracks],
  );
  const allTracks = localTracks;

  // Dynamically derive real Artists & Albums from the user's tracks
  const artists = useMemo<Artist[]>(() => {
    const byId = new Map<string, Artist>();
    for (const t of allTracks) {
      if (!byId.has(t.artistId)) {
        byId.set(t.artistId, {
          id: t.artistId,
          name: t.artistName,
          verified: false,
          monthlyListeners: 0,
          followers: 0,
          bio: '',
          topCity: '',
          color: t.color,
          secondaryColor: t.secondaryColor,
          coverUrl: t.coverUrl,
          genres: t.genre ? [t.genre] : [],
        });
      } else {
        const existing = byId.get(t.artistId)!;
        if (!existing.coverUrl && t.coverUrl) {
          existing.coverUrl = t.coverUrl;
        }
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allTracks]);

  const albums = useMemo<Album[]>(() => {
    const byId = new Map<string, Album>();
    allTracks.forEach((t, idx) => {
      const existing = byId.get(t.albumId);
      if (!existing) {
        byId.set(t.albumId, {
          id: t.albumId,
          title: t.albumTitle,
          artistId: t.artistId,
          artistName: t.artistName,
          year: Number(t.addedAt.slice(0, 4)) || new Date().getFullYear(),
          type: 'Album',
          color: t.color,
          secondaryColor: t.secondaryColor,
          coverUrl: t.coverUrl,
          patternSeed: 20 + idx * 7,
          trackIds: [t.id],
        });
      } else {
        existing.trackIds.push(t.id);
        if (!existing.coverUrl && t.coverUrl) {
          existing.coverUrl = t.coverUrl;
        }
      }
    });
    return Array.from(byId.values()).sort((a, b) => a.title.localeCompare(b.title));
  }, [allTracks]);

  // Persisted library & player states
  const [likedTrackIds, setLikedTrackIds] = useState<string[]>(initial.likedTrackIds);
  const [customPlaylists, setCustomPlaylists] = useState<Playlist[]>(initial.customPlaylists);
  const [savedPlaylistIds, setSavedPlaylistIds] = useState<string[]>(initial.savedPlaylistIds);
  const [savedAlbumIds, setSavedAlbumIds] = useState<string[]>(initial.savedAlbumIds);
  const [followedArtistIds, setFollowedArtistIds] = useState<string[]>(initial.followedArtistIds);
  const [recentSearches, setRecentSearches] = useState<string[]>(initial.recentSearches);
  const [recentlyPlayedIds, setRecentlyPlayedIds] = useState<string[]>(initial.recentlyPlayedIds);

  const [currentTrackId, setCurrentTrackId] = useState<string>(initial.currentTrackId);
  const [contextTrackIds, setContextTrackIds] = useState<string[]>(initial.contextTrackIds || []);
  const [playbackOrder, setPlaybackOrder] = useState<string[]>(initial.playbackOrder || []);
  const [userQueue, setUserQueue] = useState<string[]>(initial.userQueue || []);
  const [contextLabel, setContextLabel] = useState<string>(initial.contextLabel);
  const [contextPath, setContextPath] = useState<string>(initial.contextPath);

  const savedPosInitial = useMemo(() => loadSavedPlaybackPosition(), []);
  const restoredPosAppliedRef = useRef<boolean>(false);
  const latestPosRef = useRef<{ trackId: string; positionSec: number }>({
    trackId: initial.currentTrackId,
    positionSec:
      savedPosInitial && savedPosInitial.trackId === initial.currentTrackId
        ? savedPosInitial.positionSec
        : 0,
  });

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [progressSec, setProgressSec] = useState<number>(() =>
    savedPosInitial && savedPosInitial.trackId === initial.currentTrackId
      ? savedPosInitial.positionSec
      : 0,
  );
  const [volume, setVolumeState] = useState<number>(initial.volume);
  const [isMuted, setIsMuted] = useState<boolean>(initial.isMuted);
  const [shuffle, setShuffle] = useState<boolean>(initial.shuffle);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initial.repeatMode);
  const [eqEnabled, setEqEnabledState] = useState<boolean>(Boolean(initial.eqEnabled));
  const [eqPreset, setEqPreset] = useState<EqPresetId>(initial.eqPreset || 'flat');
  const [eqBands, setEqBands] = useState<number[]>(() =>
    Array.isArray(initial.eqBands) && initial.eqBands.length === EQ_BANDS.length
      ? initial.eqBands.map((v) => clampEqGain(Number(v)))
      : [0, 0, 0, 0, 0],
  );
  const [normalizeVolume, setNormalizeVolumeState] = useState<boolean>(
    initial.normalizeVolume !== undefined ? Boolean(initial.normalizeVolume) : true,
  );
  const [crossfadeSec, setCrossfadeSecState] = useState<number>(() =>
    clampCrossfadeSec(Number(initial.crossfadeSec || 0)),
  );
  const [pendingDuplicateAdd, setPendingDuplicateAdd] = useState<{
    playlistId: string;
    playlistTitle: string;
    trackIds: string[];
    duplicateIds: string[];
    newIds: string[];
  } | null>(null);
  const [wrappedModalOpen, setWrappedModalOpen] = useState<boolean>(false);
  const playStatsSessionRef = useRef<{
    trackId: string;
    accumSec: number;
    logged: boolean;
    lastMs: number;
  }>({ trackId: '', accumSec: 0, logged: false, lastMs: 0 });
  const [eqModalOpen, setEqModalOpenState] = useState<boolean>(false);
  const eqModalOpenRef = useRef<boolean>(false);
  eqModalOpenRef.current = eqModalOpen;
  const [devices, setDevices] = useState<PlaybackDevice[]>([
    { id: 'local', name: 'This phone', type: 'local', available: true },
  ]);
  const [activeDeviceId, setActiveDeviceId] = useState<string>('local');
  const [devicesRefreshing, setDevicesRefreshing] = useState<boolean>(false);
  const [transferringDeviceId, setTransferringDeviceId] = useState<string | null>(null);
  const remoteVolumeTimerRef = useRef<number | null>(null);
  const remoteSeekTimerRef = useRef<number | null>(null);
  const lastRemoteTickRef = useRef<number>(0);

  const activeDevice = useMemo(() => {
    const match = devices.find((d) => d.id === activeDeviceId);
    return match ? match.name : 'This phone';
  }, [devices, activeDeviceId]);

  // Panels & UI preferences
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState<boolean>(initial.leftSidebarCollapsed);
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(initial.leftSidebarWidth);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [librarySort, setLibrarySort] = useState<LibrarySort>('recents');
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>('list');
  const [rightSidebarOpen, setRightSidebarOpen] = useState<boolean>(initial.rightSidebarOpen);
  const [rightSidebarTab, setRightSidebarTab] = useState<RightPanelTab>(initial.rightSidebarTab);

  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [deletingPlaylistId, setDeletingPlaylistId] = useState<string | null>(null);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [mobilePlayerOpen, setMobilePlayerOpenState] = useState<boolean>(false);
  const mobilePlayerOpenRef = useRef<boolean>(false);
  const historyRef = useRef<string[]>(history);
  const historyIdxRef = useRef<number>(historyIdx);
  const skipNextOverlayPopRef = useRef<boolean>(false);
  historyRef.current = history;
  historyIdxRef.current = historyIdx;
  mobilePlayerOpenRef.current = mobilePlayerOpen;
  const [installModalOpen, setInstallModalOpen] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      isNativeAndroidApp() ||
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
    );
  });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const lyricsCacheRef = useRef<Map<string, TrackLyricsState>>(new Map());
  const [lyricsReloadNonce, setLyricsReloadNonce] = useState<number>(0);
  const [currentTrackLyrics, setCurrentTrackLyrics] = useState<TrackLyricsState>({
    status: 'idle',
    syncedLines: [],
    plainLines: [],
    source: 'none',
  });

  const engineRef = useRef<SpotiFreeAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new SpotiFreeAudioEngine();
  }

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  }, []);

  const allPlaylists = customPlaylists;

  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);
  const artistMap = useMemo(() => new Map(artists.map((a) => [a.id, a])), [artists]);
  const albumMap = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const playlistMap = useMemo(() => new Map(allPlaylists.map((p) => [p.id, p])), [allPlaylists]);

  const currentTrack = useMemo<Track | null>(
    () => (currentTrackId ? trackMap.get(currentTrackId) : undefined) || allTracks[0] || null,
    [trackMap, currentTrackId, allTracks],
  );

  // Keep latest trackId + positionSec in ref for instant save on background/close,
  // and preload saved timestamp into the audio engine once the saved track hydrates.
  useEffect(() => {
    const tid = currentTrack?.id || currentTrackId;
    if (tid) {
      latestPosRef.current = { trackId: tid, positionSec: progressSec };
    }
  }, [currentTrack?.id, currentTrackId, progressSec]);

  useEffect(() => {
    if (restoredPosAppliedRef.current || !currentTrack) return;
    if (
      savedPosInitial &&
      savedPosInitial.trackId === currentTrack.id &&
      savedPosInitial.positionSec > 0
    ) {
      const clamped =
        currentTrack.durationSec > 0
          ? Math.min(Math.max(0, currentTrack.durationSec - 1), savedPosInitial.positionSec)
          : savedPosInitial.positionSec;
      restoredPosAppliedRef.current = true;
      setProgressSec(clamped);
      engineRef.current?.loadTrack(currentTrack, false, clamped);
    } else if (currentTrack) {
      restoredPosAppliedRef.current = true;
    }
  }, [currentTrack, savedPosInitial]);

  // Periodically save playback timestamp while playing (1x/sec) + immediately on pause/background/close
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const flushNow = () => {
      if (!restoredPosAppliedRef.current) return;
      const tid = latestPosRef.current.trackId;
      if (!tid) return;
      const liveSec =
        isPlaying && activeDeviceId === 'local' && engineRef.current
          ? engineRef.current.getCurrentTime()
          : latestPosRef.current.positionSec;
      savePlaybackPositionNow(tid, liveSec);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };

    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    let intervalId: number | null = null;
    if (isPlaying) {
      intervalId = window.setInterval(flushNow, 1000);
    } else {
      flushNow();
    }

    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [isPlaying, activeDeviceId]);

  // Reconcile persisted per-device queue & context once NAS & local tracks finish loading
  useEffect(() => {
    if (!nasBootDone || allTracks.length === 0) return;

    setUserQueue((prev) => {
      const next = prev.filter((id) => trackMap.has(id));
      return next.length === prev.length ? prev : next;
    });

    setContextTrackIds((prev) => {
      const valid = prev.filter((id) => trackMap.has(id));
      if (valid.length > 0) {
        return valid.length === prev.length ? prev : valid;
      }
      return allTracks.map((t) => t.id);
    });

    setPlaybackOrder((prev) => {
      const valid = prev.filter((id) => trackMap.has(id));
      if (valid.length > 0) {
        return valid.length === prev.length ? prev : valid;
      }
      const ids = allTracks.map((t) => t.id);
      const headId = currentTrack ? currentTrack.id : ids[0];
      return buildPlaybackOrder(ids, headId, shuffle);
    });
  }, [nasBootDone, allTracks, trackMap, currentTrack, shuffle]);

  const effectiveVolume = isMuted ? 0 : volume;

  // Persist per-device state (including queue & playback order) to localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const payload: PersistedState = {
      likedTrackIds,
      customPlaylists,
      savedPlaylistIds,
      savedAlbumIds,
      followedArtistIds,
      recentSearches,
      recentlyPlayedIds,
      volume,
      isMuted,
      shuffle,
      repeatMode,
      eqEnabled,
      eqPreset,
      eqBands,
      normalizeVolume,
      crossfadeSec,
      leftSidebarCollapsed,
      leftSidebarWidth,
      rightSidebarOpen,
      rightSidebarTab,
      currentTrackId: currentTrack?.id || currentTrackId || '',
      userQueue,
      contextTrackIds,
      playbackOrder,
      contextLabel,
      contextPath,
      activeDevice,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    likedTrackIds,
    customPlaylists,
    savedPlaylistIds,
    savedAlbumIds,
    followedArtistIds,
    recentSearches,
    recentlyPlayedIds,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    eqEnabled,
    eqPreset,
    eqBands,
    normalizeVolume,
    crossfadeSec,
    leftSidebarCollapsed,
    leftSidebarWidth,
    rightSidebarOpen,
    rightSidebarTab,
    currentTrack?.id,
    currentTrackId,
    userQueue,
    contextTrackIds,
    playbackOrder,
    contextLabel,
    contextPath,
    activeDevice,
  ]);

  // Initialize browser History API stack & listen to Android / browser Back & Forward (popstate)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const startPath = historyRef.current[historyIdxRef.current] || '/';
    window.history.replaceState(
      { sfType: 'route', idx: historyIdxRef.current, path: startPath },
      '',
      `#${startPath}`,
    );

    const onPopState = (e: PopStateEvent) => {
      if (skipNextOverlayPopRef.current) {
        skipNextOverlayPopRef.current = false;
        return;
      }

      setEditingPlaylistId(null);
      setDeletingPlaylistId(null);
      setShortcutsModalOpen(false);
      setInstallModalOpen(false);
      setEqModalOpenState(false);

      const st = e.state as
        | { sfType?: string; overlay?: string; idx?: number; path?: string }
        | null;

      if (st?.sfType === 'overlay') {
        if (st.overlay === 'eq-modal') {
          setEqModalOpenState(true);
        } else {
          setMobilePlayerOpenState(st.overlay === 'mobile-player');
        }
        if (typeof st.idx === 'number' && st.idx >= 0 && st.idx < historyRef.current.length) {
          setHistoryIdx(st.idx);
        }
        return;
      }

      setMobilePlayerOpenState(false);

      if (st?.sfType === 'route' && typeof st.idx === 'number') {
        if (st.idx >= 0 && st.idx < historyRef.current.length) {
          setHistoryIdx(st.idx);
          const target = historyRef.current[st.idx] || '/';
          if (target.startsWith('/search/')) {
            setSearchQueryState(decodeURIComponent(target.slice('/search/'.length)));
          } else if (target === '/search') {
            setSearchQueryState('');
          }
          return;
        }
        if (typeof st.path === 'string') {
          setHistory([st.path]);
          setHistoryIdx(0);
          return;
        }
      }

      const hashPath = window.location.hash.startsWith('#/')
        ? window.location.hash.slice(1)
        : '/';
      const foundIdx = historyRef.current.lastIndexOf(hashPath);
      if (foundIdx >= 0) {
        setHistoryIdx(foundIdx);
      } else {
        setHistory((prev) => [...prev.slice(0, historyIdxRef.current + 1), hashPath]);
        setHistoryIdx(historyIdxRef.current + 1);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const setEqModalOpen = useCallback((open: boolean) => {
    if (typeof window === 'undefined') {
      setEqModalOpenState(open);
      return;
    }
    if (open) {
      if (!eqModalOpenRef.current) {
        setEqModalOpenState(true);
        const curPath = historyRef.current[historyIdxRef.current] || '/';
        const nextState = {
          sfType: 'overlay',
          overlay: 'eq-modal',
          idx: historyIdxRef.current,
          path: curPath,
        };
        const st = window.history.state as { sfType?: string; overlay?: string } | null;
        if (st?.sfType === 'overlay' && st?.overlay === 'track-sheet') {
          window.history.replaceState(nextState, '', `#${curPath}`);
        } else {
          window.history.pushState(nextState, '', `#${curPath}`);
        }
      }
    } else {
      setEqModalOpenState(false);
      const st = window.history.state as { sfType?: string; overlay?: string } | null;
      if (st?.sfType === 'overlay' && st?.overlay === 'eq-modal') {
        skipNextOverlayPopRef.current = true;
        window.history.back();
      }
    }
  }, []);

  const setMobilePlayerOpen = useCallback((open: boolean) => {
    if (typeof window === 'undefined') {
      setMobilePlayerOpenState(open);
      return;
    }
    if (open) {
      if (!mobilePlayerOpenRef.current) {
        setMobilePlayerOpenState(true);
        const curPath = historyRef.current[historyIdxRef.current] || '/';
        window.history.pushState(
          {
            sfType: 'overlay',
            overlay: 'mobile-player',
            idx: historyIdxRef.current,
            path: curPath,
          },
          '',
          `#${curPath}`,
        );
      }
    } else {
      setMobilePlayerOpenState(false);
      const st = window.history.state as { sfType?: string; overlay?: string } | null;
      if (st?.sfType === 'overlay' && st?.overlay === 'mobile-player') {
        skipNextOverlayPopRef.current = true;
        window.history.back();
      }
    }
  }, []);

  const navigate = useCallback(
    (path: string) => {
      const curPath = historyRef.current[historyIdxRef.current] || '/';
      if (path === curPath) {
        if (mobilePlayerOpenRef.current) {
          setMobilePlayerOpen(false);
        }
        return;
      }

      const nextIdx = historyIdxRef.current + 1;
      const nextHistory = [...historyRef.current.slice(0, nextIdx), path];
      historyRef.current = nextHistory;
      historyIdxRef.current = nextIdx;
      setHistory(nextHistory);
      setHistoryIdx(nextIdx);
      setMobilePlayerOpenState(false);

      if (typeof window !== 'undefined') {
        const st = window.history.state as { sfType?: string } | null;
        if (st?.sfType === 'overlay') {
          window.history.replaceState({ sfType: 'route', idx: nextIdx, path }, '', `#${path}`);
        } else {
          window.history.pushState({ sfType: 'route', idx: nextIdx, path }, '', `#${path}`);
        }
      }
    },
    [setMobilePlayerOpen],
  );

  const goBack = useCallback(() => {
    if (historyIdxRef.current <= 0) return;
    if (typeof window !== 'undefined') {
      window.history.back();
    } else {
      setHistoryIdx((idx) => Math.max(0, idx - 1));
    }
  }, []);

  const goForward = useCallback(() => {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    if (typeof window !== 'undefined') {
      window.history.forward();
    } else {
      setHistoryIdx((idx) => Math.min(historyRef.current.length - 1, idx + 1));
    }
  }, []);

  const setSearchQuery = useCallback(
    (q: string) => {
      setSearchQueryState(q);
      const target = q.trim() ? `/search/${encodeURIComponent(q)}` : '/search';
      const curPath = historyRef.current[historyIdxRef.current] || '/';
      if (curPath.startsWith('/search')) {
        const idx = historyIdxRef.current;
        const copy = [...historyRef.current];
        copy[idx] = target;
        historyRef.current = copy;
        setHistory(copy);
        if (typeof window !== 'undefined') {
          window.history.replaceState({ sfType: 'route', idx, path: target }, '', `#${target}`);
        }
      } else {
        navigate(target);
      }
    },
    [navigate],
  );

  // Keep local audio engine volume synced (muted whenever an external speaker is active)
  useEffect(() => {
    engineRef.current?.setVolume(activeDeviceId === 'local' ? effectiveVolume : 0);
  }, [effectiveVolume, activeDeviceId]);

  const scheduleRemoteVolume = useCallback(
    (targetId: string, nextVol: number) => {
      if (targetId === 'local') return;
      if (remoteVolumeTimerRef.current !== null) {
        window.clearTimeout(remoteVolumeTimerRef.current);
      }
      remoteVolumeTimerRef.current = window.setTimeout(() => {
        remoteVolumeTimerRef.current = null;
        void fetch('/api/playback/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetId,
            action: 'volume',
            value: Math.max(0, Math.min(1, nextVol)),
          }),
        })
          .then(async (res) => {
            if (!res.ok) {
              const data = (await res.json().catch(() => ({}))) as { error?: string };
              showToast(data.error || 'Could not adjust speaker volume');
            }
          })
          .catch(() => {
            showToast('Speaker unreachable');
          });
      }, 90);
    },
    [showToast],
  );

  const scheduleRemoteSeek = useCallback(
    (targetId: string, sec: number) => {
      if (targetId === 'local') return;
      if (remoteSeekTimerRef.current !== null) {
        window.clearTimeout(remoteSeekTimerRef.current);
      }
      remoteSeekTimerRef.current = window.setTimeout(() => {
        remoteSeekTimerRef.current = null;
        void fetch('/api/playback/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetId,
            action: 'seek',
            value: Math.max(0, sec),
          }),
        })
          .then(async (res) => {
            if (!res.ok) {
              const data = (await res.json().catch(() => ({}))) as { error?: string };
              showToast(data.error || 'Speaker seek failed');
            }
          })
          .catch(() => {
            showToast('Speaker unreachable');
          });
      }, 120);
    },
    [showToast],
  );

  useEffect(() => {
    return () => {
      if (remoteVolumeTimerRef.current !== null) {
        window.clearTimeout(remoteVolumeTimerRef.current);
      }
      if (remoteSeekTimerRef.current !== null) {
        window.clearTimeout(remoteSeekTimerRef.current);
      }
    };
  }, []);

  const refreshDevices = useCallback(async (forceScan = false) => {
    setDevicesRefreshing(true);
    try {
      const url = forceScan ? '/api/devices?refresh=1' : '/api/devices';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        devices?: PlaybackDevice[];
        activeDeviceId?: string;
      };
      if (Array.isArray(data.devices) && data.devices.length > 0) {
        setDevices(data.devices);
      }
      if (forceScan) {
        window.setTimeout(() => {
          void fetch('/api/devices', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((next: { devices?: PlaybackDevice[] } | null) => {
              if (next && Array.isArray(next.devices) && next.devices.length > 0) {
                setDevices(next.devices);
              }
            })
            .catch(() => {});
        }, 4200);
      }
    } catch {
      // Static mode without Pi backend; keep local device only
    } finally {
      setDevicesRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshDevices(false);
  }, [refreshDevices]);

  const sendRemoteTransfer = useCallback(
    async (
      targetId: string,
      trackId: string,
      positionSec: number,
    ): Promise<{ ok: boolean; volume?: number | null }> => {
      if (remoteSeekTimerRef.current !== null) {
        window.clearTimeout(remoteSeekTimerRef.current);
        remoteSeekTimerRef.current = null;
      }
      try {
        const res = await fetch('/api/playback/transfer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetId, trackId, positionSec }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          volume?: number | null;
          error?: string;
        };
        if (!res.ok) {
          showToast(data.error || 'Could not transfer playback to speaker');
          return { ok: false };
        }
        return { ok: true, volume: typeof data.volume === 'number' ? data.volume : null };
      } catch {
        showToast('Could not reach SpotiFree server for device transfer');
        return { ok: false };
      }
    },
    [showToast],
  );

  const sendRemoteControl = useCallback(
    async (
      targetId: string,
      action: 'play' | 'pause' | 'seek' | 'next' | 'prev' | 'volume',
      value?: number,
    ): Promise<boolean> => {
      try {
        const res = await fetch('/api/playback/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetId, action, value }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok) {
          showToast(data.error || `Speaker ${action} failed`);
          return false;
        }
        return true;
      } catch {
        showToast('Speaker is unreachable');
        return false;
      }
    },
    [showToast],
  );

  useEffect(() => {
    engineRef.current?.setEqualizer(eqEnabled, eqBands);
  }, [eqEnabled, eqBands]);

  useEffect(() => {
    engineRef.current?.setVolumeNormalization(normalizeVolume);
  }, [normalizeVolume]);

  useEffect(() => {
    engineRef.current?.setCrossfadeSec(crossfadeSec);
  }, [crossfadeSec]);

  const setNormalizeVolume = useCallback(
    (enabled: boolean) => {
      setNormalizeVolumeState(enabled);
      showToast(enabled ? 'Volume normalization enabled' : 'Volume normalization turned off');
    },
    [showToast],
  );

  const setCrossfadeSec = useCallback((sec: number) => {
    setCrossfadeSecState(clampCrossfadeSec(sec));
  }, []);

  const setEqEnabled = useCallback(
    (enabled: boolean) => {
      setEqEnabledState(enabled);
      showToast(enabled ? 'Equalizer enabled' : 'Equalizer turned off');
    },
    [showToast],
  );

  const selectEqPreset = useCallback(
    (preset: EqPresetId) => {
      if (preset === 'custom') {
        setEqPreset('custom');
        setEqEnabledState(true);
        return;
      }
      const gains = getPresetGains(preset);
      setEqPreset(preset);
      setEqBands(gains);
      setEqEnabledState(preset !== 'flat');
      const found = EQ_PRESETS.find((p) => p.id === preset);
      if (found) showToast(`Equalizer: ${found.label}`);
    },
    [showToast],
  );

  const setEqBandGain = useCallback((bandIndex: number, gainDb: number) => {
    setEqEnabledState(true);
    setEqPreset('custom');
    setEqBands((prev) => prev.map((v, i) => (i === bandIndex ? clampEqGain(gainDb) : v)));
  }, []);

  const resetEq = useCallback(() => {
    setEqPreset('flat');
    setEqBands([0, 0, 0, 0, 0]);
    setEqEnabledState(false);
    showToast('Equalizer reset to Flat');
  }, [showToast]);

  // Helper to convert Pi NAS JSON track record into full Track shape
  const mapNasTrack = useCallback(
    (raw: {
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
    }): Track => ({
      id: raw.id,
      title: raw.title,
      artistId: `artist-${slugify(raw.artistName)}`,
      artistName: raw.artistName,
      albumId: `album-${slugify(raw.albumTitle)}`,
      albumTitle: raw.albumTitle,
      durationSec: raw.durationSec || 180,
      plays: 1,
      addedAt: raw.addedAt || new Date().toISOString().slice(0, 10),
      color: raw.color || '#006450',
      secondaryColor: raw.secondaryColor || '#0a261e',
      genre: 'Pi NAS',
      bpm: 120,
      rootMidi: 60,
      synthPreset: 'indie',
      drumStyle: 'minimal',
      chords: [[0, 4, 7]],
      melody: [0, 4, 7, 12],
      lyrics: [],
      audioUrl: raw.audioUrl,
      coverUrl: raw.coverUrl,
      normGainDb: typeof (raw as RawNasTrackSnapshot).normGainDb === 'number'
        ? (raw as RawNasTrackSnapshot).normGainDb
        : 0,
      isLocalFile: true,
      isNasTrack: true,
    }),
    [],
  );

  // Hydrate instant library snapshot on mount (0ms startup + offline browsing)
  useEffect(() => {
    if (initialSnapshot?.tracks?.length) {
      setNasTracks(initialSnapshot.tracks.map(mapNasTrack));
    }
  }, [initialSnapshot, mapNasTrack]);

  // Hydrate web IndexedDB downloaded track IDs (when running outside Android APK)
  useEffect(() => {
    if (isNativeAndroidApp()) return;
    let active = true;
    void listWebDownloadedTrackIds().then((ids) => {
      if (active && ids.length > 0) {
        setDownloadedTrackIds(ids);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Restore persisted IndexedDB local audio tracks on startup
  useEffect(() => {
    let active = true;
    void loadSavedLocalTracks().then((restored) => {
      if (active && restored.length > 0) {
        setDeviceLocalTracks(restored);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Auto-detect Raspberry Pi NAS server, load shared tracks, and hydrate synced library state
  useEffect(() => {
    let active = true;
    async function initNas() {
      try {
        const res = await fetch('/api/nas/status', { cache: 'no-store' });
        if (!res.ok) return;
        const status = (await res.json()) as NasStatus;
        if (!active || !status.enabled) return;
        setNasStatus(status);

        const [tracksRes, stateRes] = await Promise.all([
          fetch('/api/nas/tracks', { cache: 'no-store' }),
          fetch('/api/nas/state', { cache: 'no-store' }),
        ]);

        if (active && tracksRes.ok) {
          const td = await tracksRes.json();
          if (Array.isArray(td.tracks)) {
            const rawTracks = td.tracks as RawNasTrackSnapshot[];
            setNasTracks(rawTracks.map(mapNasTrack));
            saveLibrarySnapshot(status, rawTracks);
          }
        }

        if (active && stateRes.ok) {
          const sd = await stateRes.json();
          if (sd.exists && sd.state) {
            if (Array.isArray(sd.state.likedTrackIds)) {
              setLikedTrackIds(sd.state.likedTrackIds.filter((id: string) => !isLegacyMockId(id)));
            }
            if (Array.isArray(sd.state.customPlaylists)) {
              setCustomPlaylists(sanitizeCustomPlaylists(sd.state.customPlaylists));
            }
            if (Array.isArray(sd.state.savedPlaylistIds)) {
              setSavedPlaylistIds(
                sd.state.savedPlaylistIds.filter((id: string) => !isLegacyMockId(id)),
              );
            }
            if (Array.isArray(sd.state.savedAlbumIds)) {
              setSavedAlbumIds(sd.state.savedAlbumIds.filter((id: string) => !isLegacyMockId(id)));
            }
            if (Array.isArray(sd.state.followedArtistIds)) {
              setFollowedArtistIds(
                sd.state.followedArtistIds.filter((id: string) => !isLegacyMockId(id)),
              );
            }
          }
        }
        nasHydratedRef.current = true;
      } catch {
        // Running as pure static web app without Pi NAS backend
      } finally {
        if (active) setNasBootDone(true);
      }
    }
    void initNas();
    return () => {
      active = false;
    };
  }, [mapNasTrack]);

  // Sync playlists & liked songs back to Raspberry Pi NAS whenever modified
  useEffect(() => {
    if (!nasStatus?.enabled || !nasHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void fetch('/api/nas/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          likedTrackIds,
          customPlaylists,
          savedPlaylistIds,
          savedAlbumIds,
          followedArtistIds,
          updatedAt: new Date().toISOString(),
        }),
      }).catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    nasStatus?.enabled,
    likedTrackIds,
    customPlaylists,
    savedPlaylistIds,
    savedAlbumIds,
    followedArtistIds,
  ]);

  const rescanNas = useCallback(async () => {
    if (!nasStatus?.enabled) return;
    setNasSyncing(true);
    try {
      const res = await fetch('/api/nas/rescan', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        const mapped = Array.isArray(data.tracks) ? data.tracks.map(mapNasTrack) : [];
        setNasTracks(mapped);
        setNasStatus((prev) =>
          prev
            ? {
                ...prev,
                trackCount: mapped.length,
                freeBytes: data.freeBytes ?? prev.freeBytes,
                totalBytes: data.totalBytes ?? prev.totalBytes,
              }
            : prev,
        );
        showToast(`Rescanned Pi NAS: ${mapped.length} tracks indexed`);
      }
    } catch {
      showToast('Could not reach Pi NAS server');
    } finally {
      setNasSyncing(false);
    }
  }, [nasStatus?.enabled, mapNasTrack, showToast]);

  // Capture PWA beforeinstallprompt for 1-tap Android WebAPK / Desktop app install
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsStandalonePwa(true);
      setInstallModalOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const triggerPwaInstall = useCallback(async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
      }
      return;
    }
    setInstallModalOpen(true);
  }, [deferredInstallPrompt]);

  // Poll playback progress while visible (pause high-frequency UI timer when app is backgrounded
  // so Android/iOS doesn't throttle or kill the background audio process for high CPU usage)
  useEffect(() => {
    if (!isPlaying) return;
    if (activeDeviceId === 'local') {
      let id: number | null = null;
      const syncNow = () => {
        if (engineRef.current) {
          setProgressSec(engineRef.current.getCurrentTime());
        }
      };
      const startTimer = () => {
        if (id !== null) return;
        syncNow();
        id = window.setInterval(syncNow, 150);
      };
      const stopTimer = () => {
        if (id !== null) {
          window.clearInterval(id);
          id = null;
        }
      };
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          startTimer();
        } else {
          stopTimer();
        }
      };
      if (document.visibilityState === 'visible') {
        startTimer();
      }
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        stopTimer();
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }

    lastRemoteTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const delta = (now - lastRemoteTickRef.current) / 1000;
      lastRemoteTickRef.current = now;
      setProgressSec((prev) => prev + delta);
    }, 250);
    return () => window.clearInterval(id);
  }, [isPlaying, activeDeviceId]);

  const recordPlayed = useCallback((trackId: string) => {
    setRecentlyPlayedIds((prev) => [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 16));
  }, []);

  const advanceTrack = useCallback(
    (autoAdvance: boolean) => {
      if (!currentTrack) return;
      const outcome = computeNextTrackOutcome({
        currentTrackId: currentTrack.id,
        playbackOrder,
        userQueue,
        repeatMode,
        autoAdvance,
      });

      setUserQueue(outcome.remainingUserQueue);
      if (!outcome.nextTrackId) return;

      const next = trackMap.get(outcome.nextTrackId) || currentTrack;
      setCurrentTrackId(next.id);
      setProgressSec(0);
      recordPlayed(next.id);

      if (activeDeviceId !== 'local') {
        engineRef.current?.pause();
        setIsPlaying(outcome.shouldPlay);
        if (outcome.shouldPlay) {
          void sendRemoteTransfer(activeDeviceId, next.id, 0);
        } else {
          void sendRemoteControl(activeDeviceId, 'pause');
        }
        return;
      }

      engineRef.current?.loadTrack(next, outcome.shouldPlay);
      setIsPlaying(outcome.shouldPlay);
    },
    [
      currentTrack,
      playbackOrder,
      userQueue,
      repeatMode,
      trackMap,
      recordPlayed,
      activeDeviceId,
      sendRemoteTransfer,
      sendRemoteControl,
    ],
  );

  // Auto-advance remote speaker when estimated playback reaches end of track
  useEffect(() => {
    if (
      activeDeviceId !== 'local' &&
      isPlaying &&
      currentTrack &&
      currentTrack.durationSec > 0 &&
      progressSec >= currentTrack.durationSec
    ) {
      advanceTrack(true);
    }
  }, [activeDeviceId, isPlaying, progressSec, currentTrack, advanceTrack]);

  useEffect(() => {
    engineRef.current?.setOnEnded(() => {
      if (activeDeviceId === 'local') {
        advanceTrack(true);
      }
    });
    engineRef.current?.setOnPlayStateChange((playing) => {
      if (activeDeviceId === 'local') {
        setIsPlaying(playing);
      }
    });
    engineRef.current?.setOnCrossfadeTransition((nextTrack) => {
      if (activeDeviceId === 'local') {
        setUserQueue((prev) => (prev[0] === nextTrack.id ? prev.slice(1) : prev));
        setCurrentTrackId(nextTrack.id);
        setProgressSec(0);
        setIsPlaying(true);
        recordPlayed(nextTrack.id);
        savePlaybackPositionNow(nextTrack.id, 0);
      }
    });
  }, [advanceTrack, activeDeviceId, recordPlayed]);

  // Track real play time & log to Pi listening stats once ≥30s (or ≥50% of short tracks, min 10s)
  useEffect(() => {
    if (!currentTrack || !isPlaying) {
      playStatsSessionRef.current.lastMs = 0;
      return;
    }
    if (playStatsSessionRef.current.trackId !== currentTrack.id) {
      playStatsSessionRef.current = {
        trackId: currentTrack.id,
        accumSec: 0,
        logged: false,
        lastMs: Date.now(),
      };
    } else {
      playStatsSessionRef.current.lastMs = Date.now();
    }

    const thresholdSec = Math.max(10, Math.min(30, Math.round((currentTrack.durationSec || 60) * 0.5)));
    const timer = window.setInterval(() => {
      const s = playStatsSessionRef.current;
      if (s.trackId !== currentTrack.id) return;
      const now = Date.now();
      const deltaSec = s.lastMs > 0 ? Math.min(5, (now - s.lastMs) / 1000) : 1;
      s.lastMs = now;
      s.accumSec += deltaSec;

      if (!s.logged && s.accumSec >= thresholdSec) {
        s.logged = true;
        const listenedSec = Math.round(
          currentTrack.durationSec > 0 ? Math.max(s.accumSec, currentTrack.durationSec) : s.accumSec,
        );
        const ev: ListeningPlayEvent = {
          trackId: currentTrack.id,
          title: currentTrack.title,
          artistName: currentTrack.artistName,
          listenedSec,
          ts: Date.now(),
        };
        appendLocalPlayEvent(ev);
        if (nasStatus?.enabled) {
          void fetch('/api/nas/stats/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(ev),
          }).catch(() => {});
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [currentTrack, isPlaying, nasStatus?.enabled]);

  // Sync browsable library snapshot to Android Auto (when running inside Android APK)
  useEffect(() => {
    const bridge = getAndroidBridge();
    if (!bridge?.syncAutoLibrary || allTracks.length === 0) return;
    try {
      const payload = {
        tracks: allTracks
          .filter((t) => t.audioUrl && !t.audioUrl.startsWith('blob:'))
          .map((t) => ({
            id: t.id,
            title: t.title,
            artist: t.artistName,
            album: t.albumTitle,
            url: resolveAbsoluteUrl(t.audioUrl),
            coverUrl: resolveAbsoluteUrl(t.coverUrl),
            durationSec: t.durationSec || 0,
            normGainDb: typeof t.normGainDb === 'number' ? t.normGainDb : 0,
          })),
        likedTrackIds,
        downloadedTrackIds,
        playlists: customPlaylists.map((pl) => ({
          id: pl.id,
          title: pl.title,
          trackIds: pl.trackIds,
        })),
      };
      bridge.syncAutoLibrary(JSON.stringify(payload));
    } catch {
      // Non-fatal
    }
  }, [allTracks, likedTrackIds, downloadedTrackIds, customPlaylists]);

  const fetchListeningStats = useCallback(
    async (range: ListeningStatsRange): Promise<ListeningStatsSummary> => {
      if (nasStatus?.enabled) {
        try {
          const res = await fetch(`/api/nas/stats?range=${encodeURIComponent(range)}`, {
            cache: 'no-store',
          });
          if (res.ok) {
            return (await res.json()) as ListeningStatsSummary;
          }
        } catch {
          // Fall back to local events when offline
        }
      }
      return aggregateLocalStats(loadLocalPlayEvents(), range);
    },
    [nasStatus?.enabled],
  );

  // Keep native Android APK casting flag, repeat mode, and pre-queued next track in sync
  useEffect(() => {
    setNativeCastingActive(activeDeviceId !== 'local');
  }, [activeDeviceId]);

  useEffect(() => {
    engineRef.current?.setRepeatTrack(repeatMode === 'track');
  }, [repeatMode]);

  useEffect(() => {
    if (activeDeviceId !== 'local' || !currentTrack || repeatMode === 'track') {
      engineRef.current?.setNextTrack(null);
      return;
    }
    const outcome = computeNextTrackOutcome({
      currentTrackId: currentTrack.id,
      playbackOrder,
      userQueue,
      repeatMode,
      autoAdvance: true,
    });
    const nextTrack =
      outcome.shouldPlay && outcome.nextTrackId && outcome.nextTrackId !== currentTrack.id
        ? trackMap.get(outcome.nextTrackId) || null
        : null;
    engineRef.current?.setNextTrack(nextTrack);
  }, [activeDeviceId, currentTrack, playbackOrder, userQueue, repeatMode, trackMap]);

  const playTrack = useCallback(
    (trackId: string, newContextIds?: string[], newContextLabel?: string, newContextPath?: string) => {
      const target = trackMap.get(trackId);
      if (!target) return;

      if (currentTrack && target.id === currentTrack.id && !newContextIds) {
        if (activeDeviceId !== 'local') {
          engineRef.current?.pause();
          const nextPlaying = !isPlaying;
          setIsPlaying(nextPlaying);
          void sendRemoteControl(activeDeviceId, nextPlaying ? 'play' : 'pause');
          return;
        }
        if (isPlaying) {
          engineRef.current?.pause();
          setIsPlaying(false);
          savePlaybackPositionNow(target.id, engineRef.current?.getCurrentTime() ?? progressSec);
        } else {
          engineRef.current?.loadTrack(target, true, progressSec);
          setIsPlaying(true);
        }
        return;
      }

      const baseIds =
        newContextIds && newContextIds.length > 0
          ? newContextIds
          : contextTrackIds.length > 0
            ? contextTrackIds
            : allTracks.map((t) => t.id);
      setContextTrackIds(baseIds);
      setPlaybackOrder(buildPlaybackOrder(baseIds, trackId, shuffle));
      if (newContextLabel) setContextLabel(newContextLabel);
      if (newContextPath) setContextPath(newContextPath);

      setCurrentTrackId(target.id);
      setProgressSec(0);
      savePlaybackPositionNow(target.id, 0);
      recordPlayed(target.id);

      if (activeDeviceId !== 'local') {
        engineRef.current?.pause();
        setIsPlaying(true);
        void sendRemoteTransfer(activeDeviceId, target.id, 0);
        return;
      }

      engineRef.current?.loadTrack(target, true, 0);
      setIsPlaying(true);
    },
    [
      trackMap,
      currentTrack,
      isPlaying,
      progressSec,
      contextTrackIds,
      allTracks,
      shuffle,
      recordPlayed,
      activeDeviceId,
      sendRemoteControl,
      sendRemoteTransfer,
    ],
  );

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    if (activeDeviceId !== 'local') {
      engineRef.current?.pause();
      const nextPlaying = !isPlaying;
      setIsPlaying(nextPlaying);
      savePlaybackPositionNow(currentTrack.id, progressSec);
      void sendRemoteControl(activeDeviceId, nextPlaying ? 'play' : 'pause');
      return;
    }
    if (isPlaying) {
      engineRef.current?.pause();
      setIsPlaying(false);
      savePlaybackPositionNow(currentTrack.id, engineRef.current?.getCurrentTime() ?? progressSec);
    } else {
      engineRef.current?.loadTrack(currentTrack, true, progressSec);
      setIsPlaying(true);
    }
  }, [isPlaying, currentTrack, progressSec, activeDeviceId, sendRemoteControl]);

  const skipNext = useCallback(() => {
    advanceTrack(false);
  }, [advanceTrack]);

  const skipPrevious = useCallback(() => {
    if (!currentTrack) return;
    const nowSec =
      activeDeviceId === 'local'
        ? engineRef.current?.getCurrentTime() ?? progressSec
        : progressSec;
    if (nowSec > 3) {
      if (activeDeviceId !== 'local') {
        void sendRemoteControl(activeDeviceId, 'seek', 0);
      } else {
        engineRef.current?.seek(0);
      }
      setProgressSec(0);
      return;
    }
    const idx = playbackOrder.indexOf(currentTrack.id);
    const prevId =
      idx > 0
        ? playbackOrder[idx - 1]
        : playbackOrder.length > 0
          ? playbackOrder[playbackOrder.length - 1]
          : currentTrack.id;
    const prevTrack = trackMap.get(prevId) || currentTrack;
    setCurrentTrackId(prevTrack.id);
    setProgressSec(0);
    recordPlayed(prevTrack.id);
    if (activeDeviceId !== 'local') {
      engineRef.current?.pause();
      if (isPlaying) {
        void sendRemoteTransfer(activeDeviceId, prevTrack.id, 0);
      }
      return;
    }
    engineRef.current?.loadTrack(prevTrack, isPlaying);
  }, [
    progressSec,
    playbackOrder,
    currentTrack,
    trackMap,
    recordPlayed,
    isPlaying,
    activeDeviceId,
    sendRemoteControl,
    sendRemoteTransfer,
  ]);

  const seekTo = useCallback(
    (sec: number) => {
      if (!currentTrack) return;
      setProgressSec(sec);
      savePlaybackPositionNow(currentTrack.id, sec);
      if (activeDeviceId !== 'local') {
        scheduleRemoteSeek(activeDeviceId, sec);
        return;
      }
      engineRef.current?.seek(sec);
    },
    [currentTrack, activeDeviceId, scheduleRemoteSeek],
  );

  const setVolume = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(1, vol));
      setVolumeState(clamped);
      if (clamped > 0) setIsMuted(false);
      if (activeDeviceId !== 'local') {
        scheduleRemoteVolume(activeDeviceId, clamped);
      }
    },
    [activeDeviceId, scheduleRemoteVolume],
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prevMuted) => {
      const nextMuted = !prevMuted;
      if (activeDeviceId !== 'local') {
        scheduleRemoteVolume(activeDeviceId, nextMuted ? 0 : volume);
      }
      return nextMuted;
    });
  }, [activeDeviceId, volume, scheduleRemoteVolume]);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      if (currentTrack) {
        setPlaybackOrder(buildPlaybackOrder(contextTrackIds, currentTrack.id, next));
      }
      showToast(next ? 'Shuffle turned on' : 'Shuffle turned off');
      return next;
    });
  }, [contextTrackIds, currentTrack, showToast]);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      const next: RepeatMode = prev === 'off' ? 'context' : prev === 'context' ? 'track' : 'off';
      showToast(
        next === 'context'
          ? 'Repeat context enabled'
          : next === 'track'
            ? 'Repeat current track enabled'
            : 'Repeat turned off',
      );
      return next;
    });
  }, [showToast]);

  const addToQueue = useCallback(
    (trackId: string) => {
      const trk = trackMap.get(trackId);
      setUserQueue((prev) => [...prev, trackId]);
      showToast(trk ? `Added "${trk.title}" to Queue` : 'Added to Queue');
    },
    [trackMap, showToast],
  );

  const addTracksToQueue = useCallback(
    (trackIds: string[]) => {
      if (trackIds.length === 0) return;
      if (trackIds.length === 1) {
        addToQueue(trackIds[0]);
        return;
      }
      setUserQueue((prev) => [...prev, ...trackIds]);
      showToast(`Added ${trackIds.length} songs to Queue`);
    },
    [addToQueue, showToast],
  );

  const playNext = useCallback(
    (trackId: string) => {
      const trk = trackMap.get(trackId);
      setUserQueue((prev) => [trackId, ...prev]);
      showToast(trk ? `Playing "${trk.title}" next` : 'Playing next');
    },
    [trackMap, showToast],
  );

  const playTracksNext = useCallback(
    (trackIds: string[]) => {
      if (trackIds.length === 0) return;
      if (trackIds.length === 1) {
        playNext(trackIds[0]);
        return;
      }
      setUserQueue((prev) => [...trackIds, ...prev]);
      showToast(`Playing ${trackIds.length} songs next`);
    },
    [playNext, showToast],
  );

  const reorderQueue = useCallback((fromIndex: number, toIndex: number) => {
    setUserQueue((prev) => reorderList(prev, fromIndex, toIndex));
  }, []);

  const removeFromQueue = useCallback((queueIndex: number) => {
    setUserQueue((prev) => prev.filter((_, i) => i !== queueIndex));
  }, []);

  const clearQueue = useCallback(() => {
    setUserQueue([]);
    showToast('Cleared Next in Queue');
  }, [showToast]);

  const isTrackLiked = useCallback(
    (trackId: string) => likedTrackIds.includes(trackId),
    [likedTrackIds],
  );

  const toggleLikeTrack = useCallback(
    (trackId: string) => {
      setLikedTrackIds((prev) => {
        const exists = prev.includes(trackId);
        showToast(exists ? 'Removed from Liked Songs' : 'Added to Liked Songs');
        return exists ? prev.filter((id) => id !== trackId) : [...prev, trackId];
      });
    },
    [showToast],
  );

  const setTracksLiked = useCallback(
    (trackIds: string[], liked: boolean) => {
      if (trackIds.length === 0) return;
      const idSet = new Set(trackIds);
      setLikedTrackIds((prev) => {
        if (liked) {
          const toAdd = trackIds.filter((id) => !prev.includes(id));
          return [...prev, ...toAdd];
        }
        return prev.filter((id) => !idSet.has(id));
      });
      showToast(
        liked
          ? `Saved ${trackIds.length} ${trackIds.length === 1 ? 'song' : 'songs'} to Liked Songs`
          : `Removed ${trackIds.length} ${trackIds.length === 1 ? 'song' : 'songs'} from Liked Songs`,
      );
    },
    [showToast],
  );

  const toggleSavePlaylist = useCallback(
    (playlistId: string) => {
      setSavedPlaylistIds((prev) => {
        const exists = prev.includes(playlistId);
        showToast(exists ? 'Removed from Your Library' : 'Saved to Your Library');
        return exists ? prev.filter((id) => id !== playlistId) : [playlistId, ...prev];
      });
    },
    [showToast],
  );

  const toggleSaveAlbum = useCallback(
    (albumId: string) => {
      setSavedAlbumIds((prev) => {
        const exists = prev.includes(albumId);
        showToast(exists ? 'Removed album from Your Library' : 'Saved album to Your Library');
        return exists ? prev.filter((id) => id !== albumId) : [albumId, ...prev];
      });
    },
    [showToast],
  );

  const toggleFollowArtist = useCallback(
    (artistId: string) => {
      setFollowedArtistIds((prev) => {
        const exists = prev.includes(artistId);
        showToast(exists ? 'Unfollowed artist' : 'Following artist');
        return exists ? prev.filter((id) => id !== artistId) : [artistId, ...prev];
      });
    },
    [showToast],
  );

  const createCustomPlaylist = useCallback(
    (seedTrackIds?: string | string[]): Playlist => {
      const nextNum = customPlaylists.length + 1;
      const palette = ['#1db954', '#7c3aed', '#db2777', '#2563eb', '#d97724', '#0d9488'];
      const color = palette[nextNum % palette.length];
      const initialTracks = Array.isArray(seedTrackIds)
        ? Array.from(new Set(seedTrackIds))
        : seedTrackIds
          ? [seedTrackIds]
          : [];
      const newPl: Playlist = {
        id: `pl-custom-${Date.now()}`,
        title: `My Playlist #${nextNum}`,
        description: '',
        owner: 'You',
        isCustom: true,
        color,
        secondaryColor: '#161616',
        patternSeed: 300 + nextNum * 7,
        followersCount: 1,
        trackIds: initialTracks,
      };
      setCustomPlaylists((prev) => [newPl, ...prev]);
      showToast(
        initialTracks.length > 1
          ? `Created "${newPl.title}" with ${initialTracks.length} songs`
          : `Created "${newPl.title}"`,
      );
      navigate(`/playlist/${newPl.id}`);
      return newPl;
    },
    [customPlaylists.length, showToast, navigate],
  );

  const updateCustomPlaylist = useCallback(
    (
      id: string,
      patch: { title: string; description: string; color: string; coverUrl?: string | null },
    ) => {
      if (patch.coverUrl === null && nasStatus?.enabled) {
        void fetch(`/api/nas/playlist-cover/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
      setCustomPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== id) return pl;
          const nextCoverUrl =
            patch.coverUrl === undefined ? pl.coverUrl : patch.coverUrl || undefined;
          return {
            ...pl,
            title: patch.title.trim() || pl.title,
            description: patch.description,
            color: patch.color || pl.color,
            coverUrl: nextCoverUrl,
          };
        }),
      );
      showToast('Playlist details saved');
    },
    [nasStatus?.enabled, showToast],
  );

  const uploadPlaylistCover = useCallback(
    async (playlistId: string, file: File): Promise<string | null> => {
      try {
        // Center-crop and resize image into a crisp 512x512 JPEG
        const squareBlob = await new Promise<Blob>((resolve, reject) => {
          const img = new Image();
          const objUrl = URL.createObjectURL(file);
          img.onload = () => {
            URL.revokeObjectURL(objUrl);
            const size = 512;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(file);
              return;
            }
            const minDim = Math.min(img.naturalWidth || size, img.naturalHeight || size);
            const sx = Math.max(0, ((img.naturalWidth || size) - minDim) / 2);
            const sy = Math.max(0, ((img.naturalHeight || size) - minDim) / 2);
            ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
            canvas.toBlob(
              (blob) => {
                if (blob) resolve(blob);
                else resolve(file);
              },
              'image/jpeg',
              0.86,
            );
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            reject(new Error('Invalid image'));
          };
          img.src = objUrl;
        });

        if (nasStatus?.enabled) {
          const res = await fetch(`/api/nas/playlist-cover/${encodeURIComponent(playlistId)}`, {
            method: 'PUT',
            headers: { 'Content-Type': squareBlob.type || 'image/jpeg' },
            body: squareBlob,
          });
          if (res.ok) {
            const data = (await res.json()) as { coverUrl?: string };
            if (data.coverUrl) return data.coverUrl;
          }
        }

        // Offline / local fallback: store compact base64 data URL
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Read failed'));
          reader.readAsDataURL(squareBlob);
        });
        return dataUrl || null;
      } catch {
        showToast('Could not read selected image');
        return null;
      }
    },
    [nasStatus?.enabled, showToast],
  );

  const deleteCustomPlaylist = useCallback(
    (id: string) => {
      if (nasStatus?.enabled) {
        void fetch(`/api/nas/playlist-cover/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
      setCustomPlaylists((prev) => prev.filter((pl) => pl.id !== id));
      setDeletingPlaylistId(null);
      showToast('Deleted playlist');
      if (currentPath === `/playlist/${id}`) {
        navigate('/');
      }
    },
    [currentPath, nasStatus?.enabled, navigate, showToast],
  );

  const appendTracksToPlaylistForce = useCallback(
    (playlistId: string, idsToAppend: string[]) => {
      if (idsToAppend.length === 0) return;
      setCustomPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId ? { ...pl, trackIds: [...pl.trackIds, ...idsToAppend] } : pl,
        ),
      );
      const pl = playlistMap.get(playlistId);
      showToast(
        idsToAppend.length === 1
          ? pl
            ? `Added to "${pl.title}"`
            : 'Added to playlist'
          : pl
            ? `Added ${idsToAppend.length} songs to "${pl.title}"`
            : `Added ${idsToAppend.length} songs to playlist`,
      );
    },
    [playlistMap, showToast],
  );

  const addTracksToPlaylist = useCallback(
    (playlistId: string, trackIds: string[]) => {
      if (trackIds.length === 0) return;
      const pl = playlistMap.get(playlistId);
      if (!pl) return;
      const { duplicates, uniqueNew } = partitionDuplicateTrackIds(pl.trackIds, trackIds);
      if (duplicates.length > 0) {
        setPendingDuplicateAdd({
          playlistId,
          playlistTitle: pl.title,
          trackIds,
          duplicateIds: duplicates,
          newIds: uniqueNew,
        });
        return;
      }
      appendTracksToPlaylistForce(playlistId, uniqueNew);
    },
    [playlistMap, appendTracksToPlaylistForce],
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      addTracksToPlaylist(playlistId, [trackId]);
    },
    [addTracksToPlaylist],
  );

  const resolveDuplicateAdd = useCallback(
    (choice: 'cancel' | 'new-only' | 'add-all') => {
      const pending = pendingDuplicateAdd;
      setPendingDuplicateAdd(null);
      if (!pending || choice === 'cancel') return;
      if (choice === 'new-only') {
        if (pending.newIds.length > 0) {
          appendTracksToPlaylistForce(pending.playlistId, pending.newIds);
        }
      } else {
        appendTracksToPlaylistForce(pending.playlistId, pending.trackIds);
      }
    },
    [pendingDuplicateAdd, appendTracksToPlaylistForce],
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setCustomPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) } : pl,
        ),
      );
      showToast('Removed track from playlist');
    },
    [showToast],
  );

  const removeTracksFromPlaylist = useCallback(
    (playlistId: string, trackIds: string[]) => {
      if (trackIds.length === 0) return;
      if (trackIds.length === 1) {
        removeTrackFromPlaylist(playlistId, trackIds[0]);
        return;
      }
      const removeSet = new Set(trackIds);
      setCustomPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId
            ? { ...pl, trackIds: pl.trackIds.filter((id) => !removeSet.has(id)) }
            : pl,
        ),
      );
      showToast(`Removed ${trackIds.length} songs from playlist`);
    },
    [removeTrackFromPlaylist, showToast],
  );

  const togglePinPlaylist = useCallback(
    (playlistId: string) => {
      const target = playlistMap.get(playlistId);
      const nextPinned = !target?.pinned;
      setCustomPlaylists((prev) =>
        prev.map((pl) => (pl.id === playlistId ? { ...pl, pinned: !pl.pinned } : pl)),
      );
      if (target) {
        showToast(nextPinned ? `Pinned "${target.title}"` : `Unpinned "${target.title}"`);
      }
    },
    [playlistMap, showToast],
  );

  const importLocalFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files).filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name),
      );
      if (arr.length === 0) {
        showToast('Please select audio files (.mp3, .wav, .ogg, .flac, .m4a)');
        return;
      }

      if (nasStatus?.enabled) {
        setNasSyncing(true);
        let uploadedCount = 0;
        let lastFree = nasStatus.freeBytes;
        let lastTotal = nasStatus.totalBytes;

        for (let i = 0; i < arr.length; i++) {
          const file = arr[i];
          showToast(`Uploading ${i + 1}/${arr.length} to Pi NAS: ${file.name}`);
          try {
            const res = await fetch('/api/nas/upload', {
              method: 'POST',
              headers: { 'X-File-Name': encodeURIComponent(file.name) },
              body: file,
            });
            if (res.ok) {
              const data = await res.json();
              uploadedCount++;
              if (typeof data.freeBytes === 'number') lastFree = data.freeBytes;
              if (typeof data.totalBytes === 'number') lastTotal = data.totalBytes;
            }
          } catch {
            // Continue uploading remaining files
          }
        }

        try {
          const tracksRes = await fetch('/api/nas/tracks', { cache: 'no-store' });
          if (tracksRes.ok) {
            const td = await tracksRes.json();
            const mapped = Array.isArray(td.tracks) ? td.tracks.map(mapNasTrack) : [];
            setNasTracks(mapped);
            setNasStatus((prev) =>
              prev
                ? { ...prev, trackCount: mapped.length, freeBytes: lastFree, totalBytes: lastTotal }
                : prev,
            );
          }
        } catch {
          // Ignore refresh error
        } finally {
          setNasSyncing(false);
        }

        showToast(
          uploadedCount > 0
            ? `Saved ${uploadedCount} ${uploadedCount === 1 ? 'track' : 'tracks'} to Pi NAS (visible on PC & phone!)`
            : 'Upload to Pi NAS failed',
        );
        navigate('/collection/local-files');
        return;
      }

      const created: Track[] = await Promise.all(
        arr.map(
          (file, idx) =>
            new Promise<Track>((resolve) => {
              const url = URL.createObjectURL(file);
              const cleanName = file.name.replace(/\.[^/.]+$/, '');
              const parts = cleanName.includes(' - ') ? cleanName.split(' - ') : ['Local Artist', cleanName];
              const artistName = parts.length > 1 ? parts[0].trim() : 'Local Artist';
              const title = (parts.length > 1 ? parts.slice(1).join(' - ') : parts[0]).trim();

              const probe = new Audio(url);
              const finish = (dur: number) => {
                const trackDuration = Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 180;
                const trackId = `local-${Date.now()}-${idx}`;
                const addedDate = new Date().toISOString().slice(0, 10);
                void saveLocalTrackBlob({
                  id: trackId,
                  title,
                  artistName,
                  fileName: file.name,
                  durationSec: trackDuration,
                  addedAt: addedDate,
                  blob: file,
                });
                resolve({
                  id: trackId,
                  title,
                  artistId: `artist-${slugify(artistName)}`,
                  artistName,
                  albumId: 'album-local-files',
                  albumTitle: 'Local Files',
                  durationSec: trackDuration,
                  plays: 1,
                  addedAt: addedDate,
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
                });
              };
              probe.addEventListener('loadedmetadata', () => finish(probe.duration), { once: true });
              probe.addEventListener('error', () => finish(180), { once: true });
            }),
        ),
      );

      setDeviceLocalTracks((prev) => [...prev, ...created]);
      showToast(`Imported ${created.length} local audio ${created.length === 1 ? 'track' : 'tracks'}`);
      navigate('/collection/local-files');
    },
    [nasStatus, mapNasTrack, navigate, showToast],
  );

  const recordRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 8));
  }, []);

  const removeRecentSearch = useCallback((term: string) => {
    setRecentSearches((prev) => prev.filter((x) => x !== term));
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
  }, []);

  const openRightPanel = useCallback(
    (tab: RightPanelTab) => {
      if (rightSidebarOpen && rightSidebarTab === tab) {
        setRightSidebarOpen(false);
      } else {
        setRightSidebarTab(tab);
        setRightSidebarOpen(true);
      }
    },
    [rightSidebarOpen, rightSidebarTab],
  );

  const transferPlayback = useCallback(
    async (targetId: string) => {
      if (targetId === activeDeviceId) return;

      const targetDevice = devices.find((d) => d.id === targetId);
      const pos =
        activeDeviceId === 'local'
          ? engineRef.current?.getCurrentTime() ?? progressSec
          : progressSec;

      setTransferringDeviceId(targetId);
      try {
        if (targetId === 'local') {
          await sendRemoteTransfer('local', currentTrack?.id || '', pos);
          setActiveDeviceId('local');
          engineRef.current?.setVolume(effectiveVolume);
          if (currentTrack) {
            engineRef.current?.loadTrack(currentTrack, false);
            if (pos > 0.5) {
              engineRef.current?.seek(pos);
            }
            if (isPlaying) {
              engineRef.current?.play();
            }
          }
          setProgressSec(pos);
          showToast('Playback switched to This phone');
          return;
        }

        if (!currentTrack) {
          showToast('Pick a song first before transferring to a speaker');
          return;
        }

        engineRef.current?.pause();
        engineRef.current?.setVolume(0);

        const result = await sendRemoteTransfer(targetId, currentTrack.id, pos);
        if (result.ok) {
          setActiveDeviceId(targetId);
          setProgressSec(pos);
          setIsPlaying(true);
          if (typeof result.volume === 'number') {
            setVolumeState(result.volume);
            setIsMuted(result.volume <= 0);
          }
          showToast(`Playing on ${targetDevice?.name || targetId}`);
        } else if (activeDeviceId === 'local') {
          engineRef.current?.setVolume(effectiveVolume);
        }
      } finally {
        setTransferringDeviceId(null);
      }
    },
    [
      activeDeviceId,
      devices,
      progressSec,
      currentTrack,
      effectiveVolume,
      isPlaying,
      sendRemoteTransfer,
      showToast,
    ],
  );

  const setActiveDevice = useCallback(
    (deviceIdOrName: string) => {
      const byId = devices.find((d) => d.id === deviceIdOrName);
      const byName = devices.find((d) => d.name === deviceIdOrName);
      const targetId = byId?.id || byName?.id || 'local';
      void transferPlayback(targetId);
    },
    [devices, transferPlayback],
  );

  const upcomingContextIds = useMemo(() => {
    if (!currentTrack) return [];
    const idx = playbackOrder.indexOf(currentTrack.id);
    if (idx === -1) return playbackOrder;
    return playbackOrder.slice(idx + 1);
  }, [playbackOrder, currentTrack]);

  const sampleSpectrum = useCallback((target: Uint8Array<ArrayBuffer>) => {
    return engineRef.current?.getFrequencyBins(target) ?? false;
  }, []);

  const refreshCurrentTrackLyrics = useCallback(() => {
    if (!currentTrack) return;
    lyricsCacheRef.current.delete(currentTrack.id);
    void deletePersistedLyrics(currentTrack.id);
    setLyricsReloadNonce((n) => n + 1);
  }, [currentTrack]);

  const fetchAndCacheLyrics = useCallback(
    async (
      track: Track,
      opts?: { forceRefresh?: boolean; signal?: AbortSignal },
    ): Promise<TrackLyricsState> => {
      const forceRefresh = Boolean(opts?.forceRefresh);
      if (!forceRefresh) {
        const mem = lyricsCacheRef.current.get(track.id);
        if (mem) return mem;
        const persisted = await loadPersistedLyrics(track.id);
        if (persisted) {
          lyricsCacheRef.current.set(track.id, persisted);
          return persisted;
        }
      }

      const params = new URLSearchParams({
        track_id: track.id,
        track_name: track.title,
      });
      if (track.artistName) {
        params.set('artist_name', track.artistName);
      }
      if (
        track.albumTitle &&
        track.albumTitle !== 'Pi NAS Storage' &&
        track.albumTitle !== 'Local Files'
      ) {
        params.set('album_name', track.albumTitle);
      }
      if (track.durationSec > 0) {
        params.set('duration', String(Math.round(track.durationSec)));
      }
      if (forceRefresh) {
        params.set('refresh', '1');
      }

      const res = await fetch(`/api/lyrics?${params.toString()}`, {
        signal: opts?.signal,
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        found?: boolean;
        syncedLyrics?: string | null;
        plainLyrics?: string | null;
        instrumental?: boolean;
        source?: string;
      };

      const src: TrackLyricsState['source'] =
        data.source === 'cache' || data.source === 'cache-miss'
          ? 'cache'
          : data.source === 'lrclib' || data.source === 'lrclib-miss'
            ? 'lrclib'
            : 'none';

      const syncedLines = parseLrc(data.syncedLyrics);
      const plainLines = splitPlainLyrics(data.plainLyrics);

      let nextState: TrackLyricsState;
      if (syncedLines.length > 0) {
        nextState = { status: 'synced', syncedLines, plainLines, source: src };
      } else if (plainLines.length > 0) {
        nextState = { status: 'plain', syncedLines: [], plainLines, source: src };
      } else if (data.instrumental) {
        nextState = { status: 'instrumental', syncedLines: [], plainLines: [], source: src };
      } else {
        nextState = { status: 'empty', syncedLines: [], plainLines: [], source: src };
      }

      if (data.source !== 'error') {
        lyricsCacheRef.current.set(track.id, nextState);
        void savePersistedLyrics(track.id, nextState);
      }
      return nextState;
    },
    [],
  );

  // Offline download management (Android native storage or web IndexedDB)
  const downloadedSet = useMemo(() => new Set(downloadedTrackIds), [downloadedTrackIds]);
  const downloadingSet = useMemo(() => new Set(downloadingTrackIds), [downloadingTrackIds]);

  const isTrackDownloaded = useCallback(
    (trackId: string) => downloadedSet.has(trackId),
    [downloadedSet],
  );

  const isTrackDownloading = useCallback(
    (trackId: string) => downloadingSet.has(trackId),
    [downloadingSet],
  );

  const areAllTracksDownloaded = useCallback(
    (trackIds: string[]) => trackIds.length > 0 && trackIds.every((id) => downloadedSet.has(id)),
    [downloadedSet],
  );

  const downloadSingleTrackInternal = useCallback(
    async (track: Track): Promise<boolean> => {
      if (!track.audioUrl || track.audioUrl.startsWith('blob:')) return false;

      // Warm cover thumbnails into Service Worker cover cache + persist lyrics offline
      if (track.coverUrl) {
        const sep = track.coverUrl.includes('?') ? '&' : '?';
        void fetch(`${track.coverUrl}${sep}size=sm`).catch(() => {});
        void fetch(`${track.coverUrl}${sep}size=md`).catch(() => {});
      }
      void fetchAndCacheLyrics(track).catch(() => {});

      const bridge = getAndroidBridge();
      if (bridge?.downloadTrack) {
        const absUrl = resolveAbsoluteUrl(track.audioUrl);
        return await new Promise<boolean>((resolve) => {
          const timeoutId = window.setTimeout(() => {
            pendingNativeDownloadsRef.current.delete(track.id);
            resolve(false);
          }, 120_000);
          pendingNativeDownloadsRef.current.set(track.id, (ok) => {
            window.clearTimeout(timeoutId);
            resolve(ok);
          });
          bridge.downloadTrack!(track.id, absUrl);
        });
      }

      // Web browser fallback: store audio blob in IndexedDB
      try {
        const res = await fetch(track.audioUrl);
        if (!res.ok) return false;
        const blob = await res.blob();
        await saveWebOfflineAudio(track.id, blob);
        engineRef.current?.setOfflineBlobUrl(track.id, blob);
        return true;
      } catch {
        return false;
      }
    },
    [fetchAndCacheLyrics],
  );

  const downloadTracks = useCallback(
    async (trackIds: string[], label?: string) => {
      const uniqueIds = Array.from(new Set(trackIds));
      const targets = uniqueIds
        .map((id) => trackMap.get(id))
        .filter(
          (t): t is Track =>
            Boolean(t && t.audioUrl && !t.audioUrl.startsWith('blob:') && !downloadedSet.has(t.id)),
        );

      if (targets.length === 0) {
        showToast(label ? `"${label}" is already downloaded` : 'Already downloaded');
        return;
      }

      const targetIds = targets.map((t) => t.id);
      setDownloadingTrackIds((prev) => Array.from(new Set([...prev, ...targetIds])));
      showToast(
        targets.length === 1
          ? `Downloading "${targets[0].title}"…`
          : label
            ? `Downloading "${label}" (${targets.length} songs)…`
            : `Downloading ${targets.length} songs…`,
      );

      let succeeded = 0;
      // Download 2 tracks at a time to keep Pi responsive
      let cursor = 0;
      const worker = async () => {
        while (cursor < targets.length) {
          const idx = cursor++;
          const trk = targets[idx];
          const ok = await downloadSingleTrackInternal(trk);
          setDownloadingTrackIds((prev) => prev.filter((id) => id !== trk.id));
          if (ok) {
            succeeded++;
            setDownloadedTrackIds((prev) => (prev.includes(trk.id) ? prev : [...prev, trk.id]));
          }
        }
      };

      await Promise.all([worker(), targets.length > 1 ? worker() : Promise.resolve()]);

      if (succeeded === targets.length) {
        showToast(
          targets.length === 1
            ? `Downloaded "${targets[0].title}"`
            : label
              ? `Downloaded "${label}" (${succeeded} songs)`
              : `Downloaded ${succeeded} songs`,
        );
      } else if (succeeded > 0) {
        showToast(`Downloaded ${succeeded}/${targets.length} songs`);
      } else {
        showToast('Download failed — check connection to your Pi');
      }
    },
    [trackMap, downloadedSet, downloadSingleTrackInternal, showToast],
  );

  const downloadTrack = useCallback(
    async (trackId: string) => {
      await downloadTracks([trackId]);
    },
    [downloadTracks],
  );

  const removeDownloadedTracks = useCallback(
    async (trackIds: string[], label?: string) => {
      const uniqueIds = Array.from(new Set(trackIds)).filter((id) => downloadedSet.has(id));
      if (uniqueIds.length === 0) return;

      const bridge = getAndroidBridge();
      for (const id of uniqueIds) {
        if (bridge?.removeDownloadedTrack) {
          bridge.removeDownloadedTrack(id);
        } else {
          await removeWebOfflineAudio(id);
          engineRef.current?.setOfflineBlobUrl(id, null);
        }
      }
      const removeSet = new Set(uniqueIds);
      setDownloadedTrackIds((prev) => prev.filter((id) => !removeSet.has(id)));
      showToast(
        label
          ? `Removed downloads for "${label}"`
          : uniqueIds.length === 1
            ? 'Removed download'
            : `Removed ${uniqueIds.length} downloads`,
      );
    },
    [downloadedSet, showToast],
  );

  const removeDownloadedTrack = useCallback(
    async (trackId: string) => {
      await removeDownloadedTracks([trackId]);
    },
    [removeDownloadedTracks],
  );

  // Fetch synced/plain lyrics via RAM -> persistent IndexedDB -> /api/lyrics
  useEffect(() => {
    if (!currentTrack) {
      setCurrentTrackLyrics({
        status: 'idle',
        syncedLines: [],
        plainLines: [],
        source: 'none',
      });
      return;
    }

    const forceRefresh = lyricsReloadNonce > 0 && !lyricsCacheRef.current.has(currentTrack.id);
    const cached = lyricsCacheRef.current.get(currentTrack.id);
    if (cached) {
      setCurrentTrackLyrics(cached);
      return;
    }

    const controller = new AbortController();
    setCurrentTrackLyrics({
      status: 'loading',
      syncedLines: [],
      plainLines: [],
      source: 'none',
    });

    void fetchAndCacheLyrics(currentTrack, { forceRefresh, signal: controller.signal })
      .then((nextState) => {
        if (!controller.signal.aborted) {
          setCurrentTrackLyrics(nextState);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCurrentTrackLyrics({
          status: 'empty',
          syncedLines: [],
          plainLines: [],
          source: 'none',
        });
      });

    return () => {
      controller.abort();
    };
  }, [currentTrack, lyricsReloadNonce, fetchAndCacheLyrics]);

  // Sync phone lock-screen & Bluetooth headset controls via Media Session API
  useEffect(() => {
    if (!isNativeAndroidApp() || typeof window === 'undefined') return;

    window.__spotifreeNativeEvent = (
      type: NativeAndroidEventType,
      detail: NativeAndroidEventPayload,
    ) => {
      if (type === 'playState' && typeof detail?.playing === 'boolean') {
        if (activeDeviceId === 'local') {
          setIsPlaying(detail.playing);
        }
      } else if (type === 'trackTransition' && detail?.trackId) {
        if (activeDeviceId === 'local') {
          const next = trackMap.get(detail.trackId);
          if (next) {
            engineRef.current?.syncNativeTrack(next);
            setUserQueue((prev) => (prev[0] === next.id ? prev.slice(1) : prev));
            setCurrentTrackId(next.id);
            setProgressSec(0);
            setIsPlaying(true);
            recordPlayed(next.id);
            savePlaybackPositionNow(next.id, 0);
          }
        }
      } else if (type === 'trackEnded') {
        if (activeDeviceId === 'local') {
          advanceTrack(true);
        }
      } else if (type === 'remoteNext') {
        skipNext();
      } else if (type === 'remotePrev') {
        skipPrevious();
      } else if (type === 'volumeStep' && typeof detail?.delta === 'number') {
        if (activeDeviceId !== 'local') {
          const nextVol = Math.max(
            0,
            Math.min(1, Math.round((effectiveVolume + detail.delta) * 100) / 100),
          );
          setVolume(nextVol);
          showToast(`${activeDevice}: ${Math.round(nextVol * 100)}%`);
        }
      } else if (type === 'downloadProgress' && detail?.trackId) {
        const resolver = pendingNativeDownloadsRef.current.get(detail.trackId);
        if (resolver) {
          pendingNativeDownloadsRef.current.delete(detail.trackId);
          resolver(detail.status === 'done');
        }
      }
    };

    window.__spotifreeHandleBack = () => {
      if (editingPlaylistId) {
        setEditingPlaylistId(null);
        return true;
      }
      if (deletingPlaylistId) {
        setDeletingPlaylistId(null);
        return true;
      }
      if (pendingDuplicateAdd) {
        setPendingDuplicateAdd(null);
        return true;
      }
      if (wrappedModalOpen) {
        setWrappedModalOpen(false);
        return true;
      }
      if (shortcutsModalOpen) {
        setShortcutsModalOpen(false);
        return true;
      }
      if (installModalOpen) {
        setInstallModalOpen(false);
        return true;
      }
      const st = window.history.state as { sfType?: string } | null;
      if (st?.sfType === 'overlay' || eqModalOpenRef.current || mobilePlayerOpenRef.current) {
        window.history.back();
        return true;
      }
      if (historyIdxRef.current > 0) {
        window.history.back();
        return true;
      }
      return false;
    };

    return () => {
      window.__spotifreeNativeEvent = undefined;
      window.__spotifreeHandleBack = undefined;
    };
  }, [
    activeDeviceId,
    activeDevice,
    effectiveVolume,
    setVolume,
    showToast,
    trackMap,
    recordPlayed,
    advanceTrack,
    skipNext,
    skipPrevious,
    editingPlaylistId,
    deletingPlaylistId,
    pendingDuplicateAdd,
    wrappedModalOpen,
    shortcutsModalOpen,
    installModalOpen,
  ]);

  useEffect(() => {
    if (isNativeAndroidApp()) return;
    if (!currentTrack || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.featuring
          ? `${currentTrack.artistName}, ${currentTrack.featuring}`
          : currentTrack.artistName,
        album: currentTrack.albumTitle,
        artwork: currentTrack.coverUrl
          ? [{ src: currentTrack.coverUrl, sizes: '512x512', type: 'image/jpeg' }]
          : [
              { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            ],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => {
        if (!isPlaying) togglePlayPause();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (isPlaying) togglePlayPause();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => skipPrevious());
      navigator.mediaSession.setActionHandler('nexttrack', () => skipNext());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekTo(details.seekTime);
        }
      });
    } catch {
      // Ignore unsupported MediaSession actions
    }
  }, [currentTrack, isPlaying, togglePlayPause, skipPrevious, skipNext, seekTo]);

  useEffect(() => {
    if (!currentTrack || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setPositionState?.({
        duration: Math.max(1, currentTrack.durationSec),
        playbackRate: 1,
        position: Math.min(currentTrack.durationSec, Math.max(0, progressSec)),
      });
    } catch {
      // Ignore position state errors
    }
  }, [currentTrack, progressSec]);

  // Global keyboard shortcuts (Space, M, L, S, R, N, P, ?, Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const searchEl = document.getElementById('global-search-input') as HTMLInputElement | null;
        searchEl?.focus();
        return;
      }

      if (inInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'l' || e.key === 'L') {
        if (currentTrack) toggleLikeTrack(currentTrack.id);
      } else if (e.key === 's' || e.key === 'S') {
        toggleShuffle();
      } else if (e.key === 'r' || e.key === 'R') {
        cycleRepeatMode();
      } else if (e.key === 'n' || (e.shiftKey && e.key === 'ArrowRight')) {
        skipNext();
      } else if (e.key === 'p' || (e.shiftKey && e.key === 'ArrowLeft')) {
        skipPrevious();
      } else if (e.key === '?') {
        setShortcutsModalOpen((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlayPause,
    toggleMute,
    toggleLikeTrack,
    currentTrack,
    toggleShuffle,
    cycleRepeatMode,
    skipNext,
    skipPrevious,
  ]);

  const value: SpotiFreeContextValue = {
    currentPath,
    canGoBack: historyIdx > 0,
    canGoForward: historyIdx < history.length - 1,
    navigate,
    goBack,
    goForward,
    searchQuery,
    setSearchQuery,

    allTracks,
    localTracks,
    nasStatus,
    nasSyncing,
    rescanNas,
    artists,
    albums,
    allPlaylists,
    getTrack: (id) => trackMap.get(id),
    getArtist: (id) => artistMap.get(id),
    getAlbum: (id) => albumMap.get(id),
    getPlaylist: (id) => playlistMap.get(id),
    importLocalFiles,

    currentTrack,
    currentTrackLyrics,
    refreshCurrentTrackLyrics,
    isPlaying,
    progressSec,
    volume,
    isMuted,
    effectiveVolume,
    shuffle,
    repeatMode,
    contextLabel,
    contextPath,
    userQueue,
    upcomingContextIds,
    recentlyPlayedIds,
    devices,
    activeDeviceId,
    activeDevice,
    devicesRefreshing,
    transferringDeviceId,
    refreshDevices,
    transferPlayback,
    setActiveDevice,
    playTrack,
    togglePlayPause,
    skipNext,
    skipPrevious,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
    addToQueue,
    addTracksToQueue,
    playNext,
    playTracksNext,
    reorderQueue,
    removeFromQueue,
    clearQueue,
    sampleSpectrum,

    eqEnabled,
    eqPreset,
    eqBands,
    eqModalOpen,
    setEqModalOpen,
    setEqEnabled,
    selectEqPreset,
    setEqBandGain,
    resetEq,
    normalizeVolume,
    setNormalizeVolume,
    crossfadeSec,
    setCrossfadeSec,
    pendingDuplicateAdd,
    resolveDuplicateAdd,
    wrappedModalOpen,
    setWrappedModalOpen,
    fetchListeningStats,

    downloadedTrackIds,
    downloadingTrackIds,
    isTrackDownloaded,
    isTrackDownloading,
    areAllTracksDownloaded,
    downloadTrack,
    downloadTracks,
    removeDownloadedTrack,
    removeDownloadedTracks,

    likedTrackIds,
    isTrackLiked,
    toggleLikeTrack,
    setTracksLiked,
    savedPlaylistIds,
    toggleSavePlaylist,
    savedAlbumIds,
    toggleSaveAlbum,
    followedArtistIds,
    toggleFollowArtist,
    createCustomPlaylist,
    updateCustomPlaylist,
    uploadPlaylistCover,
    deleteCustomPlaylist,
    addTrackToPlaylist,
    addTracksToPlaylist,
    removeTrackFromPlaylist,
    removeTracksFromPlaylist,
    togglePinPlaylist,

    recentSearches,
    recordRecentSearch,
    removeRecentSearch,
    clearRecentSearches,

    leftSidebarCollapsed,
    setLeftSidebarCollapsed,
    leftSidebarWidth,
    setLeftSidebarWidth,
    libraryFilter,
    setLibraryFilter,
    librarySort,
    setLibrarySort,
    libraryViewMode,
    setLibraryViewMode,
    rightSidebarOpen,
    setRightSidebarOpen,
    rightSidebarTab,
    setRightSidebarTab,
    openRightPanel,

    editingPlaylistId,
    setEditingPlaylistId,
    deletingPlaylistId,
    setDeletingPlaylistId,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    mobilePlayerOpen,
    setMobilePlayerOpen,
    canInstallPwa: deferredInstallPrompt !== null,
    isStandalonePwa,
    installModalOpen,
    setInstallModalOpen,
    triggerPwaInstall,
    toastMessage,
    showToast,
  };

  return <SpotiFreeContext.Provider value={value}>{children}</SpotiFreeContext.Provider>;
};

export function useSpotiFree(): SpotiFreeContextValue {
  const ctx = useContext(SpotiFreeContext);
  if (!ctx) throw new Error('useSpotiFree must be used inside SpotiFreeProvider');
  return ctx;
}
