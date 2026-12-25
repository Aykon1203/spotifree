import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SpotiFreeAudioEngine } from '../audio/audioEngine';
import { ALBUMS, ARTISTS, CURATED_PLAYLISTS, TRACKS } from '../data/catalog';
import { loadSavedLocalTracks, saveLocalTrackBlob } from '../storage/localAudioDb';
import {
  Album,
  Artist,
  LibraryFilter,
  LibrarySort,
  LibraryViewMode,
  NasStatus,
  Playlist,
  RepeatMode,
  RightPanelTab,
  Track,
} from '../types';
import {
  buildPlaybackOrder,
  computeNextTrackOutcome,
  formatCompactNumber,
  formatDuration,
  searchCatalog,
} from './playerLogic';

export {
  buildPlaybackOrder,
  computeNextTrackOutcome,
  formatCompactNumber,
  formatDuration,
  searchCatalog,
};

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
  leftSidebarCollapsed: boolean;
  leftSidebarWidth: number;
  rightSidebarOpen: boolean;
  rightSidebarTab: RightPanelTab;
  currentTrackId: string;
  contextLabel: string;
  contextPath: string;
  activeDevice: string;
}

const STORAGE_KEY = 'spotifree_xpui_state_v1';

const DEFAULT_PERSISTED: PersistedState = {
  likedTrackIds: ['trk-01', 'trk-04', 'trk-07', 'trk-10', 'trk-13', 'trk-19', 'trk-22'],
  customPlaylists: [
    {
      id: 'pl-custom-1',
      title: 'Late Night Ship & Build',
      description: 'Custom mix for reverse-engineering sessions and midnight deploys.',
      owner: 'You',
      isCustom: true,
      pinned: true,
      color: '#1db954',
      secondaryColor: '#0c2918',
      patternSeed: 204,
      followersCount: 1,
      trackIds: ['trk-01', 'trk-22', 'trk-04', 'trk-10', 'trk-19'],
    },
  ],
  savedPlaylistIds: [
    'pl-discover-weekly',
    'pl-midnight-synthwave',
    'pl-lofi-coding',
    'pl-deep-house-horizon',
    'pl-indie-golden-hour',
  ],
  savedAlbumIds: ['alb-chrome-horizon', 'alb-rainy-kissaten', 'alb-voltage-mirage'],
  followedArtistIds: ['art-neon-harbor', 'art-kaori-mori', 'art-glass-arcade', 'art-velvet-transit'],
  recentSearches: ['Synthwave', 'Kaori Mori', 'Midnight Overpass', 'Deep House'],
  recentlyPlayedIds: ['trk-01', 'trk-04', 'trk-07', 'trk-22', 'trk-10', 'trk-19'],
  volume: 0.78,
  isMuted: false,
  shuffle: false,
  repeatMode: 'off',
  leftSidebarCollapsed: false,
  leftSidebarWidth: 300,
  rightSidebarOpen: true,
  rightSidebarTab: 'npv',
  currentTrackId: 'trk-01',
  contextLabel: 'Discover Weekly',
  contextPath: '/playlist/pl-discover-weekly',
  activeDevice: 'This Web Browser (SpotiFree Web Audio)',
};

function loadPersistedState(): PersistedState {
  if (typeof window === 'undefined') return DEFAULT_PERSISTED;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return { ...DEFAULT_PERSISTED, ...parsed };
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
  currentTrack: Track;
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
  activeDevice: string;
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
  removeFromQueue: (queueIndex: number) => void;
  clearQueue: () => void;
  sampleSpectrum: (target: Uint8Array<ArrayBuffer>) => boolean;

  // Library & Playlists
  likedTrackIds: string[];
  isTrackLiked: (trackId: string) => boolean;
  toggleLikeTrack: (trackId: string) => void;
  savedPlaylistIds: string[];
  toggleSavePlaylist: (playlistId: string) => void;
  savedAlbumIds: string[];
  toggleSaveAlbum: (albumId: string) => void;
  followedArtistIds: string[];
  toggleFollowArtist: (artistId: string) => void;
  createCustomPlaylist: (seedTrackId?: string) => Playlist;
  updateCustomPlaylist: (id: string, patch: { title: string; description: string; color: string }) => void;
  deleteCustomPlaylist: (id: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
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

  // Local & Raspberry Pi NAS audio tracks
  const [deviceLocalTracks, setDeviceLocalTracks] = useState<Track[]>([]);
  const [nasTracks, setNasTracks] = useState<Track[]>([]);
  const [nasStatus, setNasStatus] = useState<NasStatus | null>(null);
  const [nasSyncing, setNasSyncing] = useState<boolean>(false);
  const nasHydratedRef = useRef<boolean>(false);

  const localTracks = useMemo(
    () => (nasStatus?.enabled ? [...nasTracks, ...deviceLocalTracks] : deviceLocalTracks),
    [nasStatus?.enabled, nasTracks, deviceLocalTracks],
  );
  const allTracks = useMemo(() => [...localTracks, ...TRACKS], [localTracks]);

  // Persisted library & player states
  const [likedTrackIds, setLikedTrackIds] = useState<string[]>(initial.likedTrackIds);
  const [customPlaylists, setCustomPlaylists] = useState<Playlist[]>(initial.customPlaylists);
  const [savedPlaylistIds, setSavedPlaylistIds] = useState<string[]>(initial.savedPlaylistIds);
  const [savedAlbumIds, setSavedAlbumIds] = useState<string[]>(initial.savedAlbumIds);
  const [followedArtistIds, setFollowedArtistIds] = useState<string[]>(initial.followedArtistIds);
  const [recentSearches, setRecentSearches] = useState<string[]>(initial.recentSearches);
  const [recentlyPlayedIds, setRecentlyPlayedIds] = useState<string[]>(initial.recentlyPlayedIds);

  const [currentTrackId, setCurrentTrackId] = useState<string>(initial.currentTrackId);
  const [contextTrackIds, setContextTrackIds] = useState<string[]>(
    CURATED_PLAYLISTS[0].trackIds,
  );
  const [playbackOrder, setPlaybackOrder] = useState<string[]>(() =>
    buildPlaybackOrder(CURATED_PLAYLISTS[0].trackIds, initial.currentTrackId, initial.shuffle),
  );
  const [userQueue, setUserQueue] = useState<string[]>([]);
  const [contextLabel, setContextLabel] = useState<string>(initial.contextLabel);
  const [contextPath, setContextPath] = useState<string>(initial.contextPath);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [progressSec, setProgressSec] = useState<number>(0);
  const [volume, setVolumeState] = useState<number>(initial.volume);
  const [isMuted, setIsMuted] = useState<boolean>(initial.isMuted);
  const [shuffle, setShuffle] = useState<boolean>(initial.shuffle);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initial.repeatMode);
  const [activeDevice, setActiveDeviceState] = useState<string>(initial.activeDevice);

  // Panels & UI preferences
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState<boolean>(initial.leftSidebarCollapsed);
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(initial.leftSidebarWidth);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [librarySort, setLibrarySort] = useState<LibrarySort>('recents');
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>('list');
  const [rightSidebarOpen, setRightSidebarOpen] = useState<boolean>(initial.rightSidebarOpen);
  const [rightSidebarTab, setRightSidebarTab] = useState<RightPanelTab>(initial.rightSidebarTab);

  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [mobilePlayerOpen, setMobilePlayerOpen] = useState<boolean>(false);
  const [installModalOpen, setInstallModalOpen] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
    );
  });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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

  const allPlaylists = useMemo(
    () => [...customPlaylists, ...CURATED_PLAYLISTS],
    [customPlaylists],
  );

  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);
  const artistMap = useMemo(() => new Map(ARTISTS.map((a) => [a.id, a])), []);
  const albumMap = useMemo(() => new Map(ALBUMS.map((a) => [a.id, a])), []);
  const playlistMap = useMemo(() => new Map(allPlaylists.map((p) => [p.id, p])), [allPlaylists]);

  const currentTrack = useMemo(
    () => trackMap.get(currentTrackId) || allTracks[0],
    [trackMap, currentTrackId, allTracks],
  );

  const effectiveVolume = isMuted ? 0 : volume;

  // Persist to localStorage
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
      leftSidebarCollapsed,
      leftSidebarWidth,
      rightSidebarOpen,
      rightSidebarTab,
      currentTrackId: currentTrack.id,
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
    leftSidebarCollapsed,
    leftSidebarWidth,
    rightSidebarOpen,
    rightSidebarTab,
    currentTrack.id,
    contextLabel,
    contextPath,
    activeDevice,
  ]);

  // Sync URL hash
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetHash = `#${currentPath}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [currentPath]);

  const navigate = useCallback(
    (path: string) => {
      if (path === currentPath) return;
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        return [...sliced, path];
      });
      setHistoryIdx((idx) => idx + 1);
      if (!path.startsWith('/search')) {
        // Preserve search query in background unless navigating specifically to /search
      }
    },
    [currentPath, historyIdx],
  );

  const goBack = useCallback(() => {
    setHistoryIdx((idx) => Math.max(0, idx - 1));
  }, []);

  const goForward = useCallback(() => {
    setHistoryIdx((idx) => Math.min(history.length - 1, idx + 1));
  }, [history.length]);

  const setSearchQuery = useCallback(
    (q: string) => {
      setSearchQueryState(q);
      const target = q.trim() ? `/search/${encodeURIComponent(q)}` : '/search';
      if (currentPath.startsWith('/search')) {
        setHistory((prev) => {
          const copy = [...prev];
          copy[historyIdx] = target;
          return copy;
        });
      } else {
        navigate(target);
      }
    },
    [currentPath, historyIdx, navigate],
  );

  // Sync volume to audio engine
  useEffect(() => {
    engineRef.current?.setVolume(effectiveVolume);
  }, [effectiveVolume]);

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
      artistId: 'art-neon-harbor',
      artistName: raw.artistName,
      albumId: 'alb-chrome-horizon',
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
      lyrics: [
        { timeSec: 0, text: `♪ Streaming from Raspberry Pi NAS: ${raw.fileName}` },
        { timeSec: 8, text: '100% ad-free direct HTTP 206 audio stream from your microSD library' },
      ],
      audioUrl: raw.audioUrl,
      coverUrl: raw.coverUrl,
      isLocalFile: true,
      isNasTrack: true,
    }),
    [],
  );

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
            setNasTracks(td.tracks.map(mapNasTrack));
          }
        }

        if (active && stateRes.ok) {
          const sd = await stateRes.json();
          if (sd.exists && sd.state) {
            if (Array.isArray(sd.state.likedTrackIds)) setLikedTrackIds(sd.state.likedTrackIds);
            if (Array.isArray(sd.state.customPlaylists)) setCustomPlaylists(sd.state.customPlaylists);
            if (Array.isArray(sd.state.savedPlaylistIds)) setSavedPlaylistIds(sd.state.savedPlaylistIds);
            if (Array.isArray(sd.state.savedAlbumIds)) setSavedAlbumIds(sd.state.savedAlbumIds);
            if (Array.isArray(sd.state.followedArtistIds)) setFollowedArtistIds(sd.state.followedArtistIds);
          }
        }
        nasHydratedRef.current = true;
      } catch {
        // Running as pure static web app without Pi NAS backend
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

  // Load initial track into engine without autoplay
  useEffect(() => {
    engineRef.current?.loadTrack(currentTrack, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll playback progress smoothly while playing
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      if (engineRef.current) {
        setProgressSec(engineRef.current.getCurrentTime());
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  const recordPlayed = useCallback((trackId: string) => {
    setRecentlyPlayedIds((prev) => [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 16));
  }, []);

  const advanceTrack = useCallback(
    (autoAdvance: boolean) => {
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
      engineRef.current?.loadTrack(next, outcome.shouldPlay);
      setIsPlaying(outcome.shouldPlay);
    },
    [currentTrack, playbackOrder, userQueue, repeatMode, trackMap, recordPlayed],
  );

  useEffect(() => {
    engineRef.current?.setOnEnded(() => {
      advanceTrack(true);
    });
  }, [advanceTrack]);

  const playTrack = useCallback(
    (trackId: string, newContextIds?: string[], newContextLabel?: string, newContextPath?: string) => {
      const target = trackMap.get(trackId);
      if (!target) return;

      if (target.id === currentTrack.id && !newContextIds) {
        if (isPlaying) {
          engineRef.current?.pause();
          setIsPlaying(false);
        } else {
          engineRef.current?.play();
          setIsPlaying(true);
        }
        return;
      }

      const baseIds = newContextIds && newContextIds.length > 0 ? newContextIds : contextTrackIds;
      setContextTrackIds(baseIds);
      setPlaybackOrder(buildPlaybackOrder(baseIds, trackId, shuffle));
      if (newContextLabel) setContextLabel(newContextLabel);
      if (newContextPath) setContextPath(newContextPath);

      setCurrentTrackId(target.id);
      setProgressSec(0);
      recordPlayed(target.id);
      engineRef.current?.loadTrack(target, true);
      setIsPlaying(true);
    },
    [trackMap, currentTrack.id, isPlaying, contextTrackIds, shuffle, recordPlayed],
  );

  const togglePlayPause = useCallback(() => {
    if (isPlaying) {
      engineRef.current?.pause();
      setIsPlaying(false);
    } else {
      engineRef.current?.loadTrack(currentTrack, true);
      setIsPlaying(true);
    }
  }, [isPlaying, currentTrack]);

  const skipNext = useCallback(() => {
    advanceTrack(false);
  }, [advanceTrack]);

  const skipPrevious = useCallback(() => {
    const nowSec = engineRef.current?.getCurrentTime() ?? progressSec;
    if (nowSec > 3) {
      engineRef.current?.seek(0);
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
    engineRef.current?.loadTrack(prevTrack, isPlaying);
  }, [progressSec, playbackOrder, currentTrack, trackMap, recordPlayed, isPlaying]);

  const seekTo = useCallback((sec: number) => {
    engineRef.current?.seek(sec);
    setProgressSec(sec);
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      setPlaybackOrder(buildPlaybackOrder(contextTrackIds, currentTrack.id, next));
      showToast(next ? 'Shuffle turned on' : 'Shuffle turned off');
      return next;
    });
  }, [contextTrackIds, currentTrack.id, showToast]);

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
        return exists ? prev.filter((id) => id !== trackId) : [trackId, ...prev];
      });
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
    (seedTrackId?: string): Playlist => {
      const nextNum = customPlaylists.length + 1;
      const palette = ['#1db954', '#7c3aed', '#db2777', '#2563eb', '#d97724', '#0d9488'];
      const color = palette[nextNum % palette.length];
      const newPl: Playlist = {
        id: `pl-custom-${Date.now()}`,
        title: `My Playlist #${nextNum}`,
        description: 'Created in SpotiFree. Click the title or pencil icon to edit details.',
        owner: 'You',
        isCustom: true,
        color,
        secondaryColor: '#161616',
        patternSeed: 300 + nextNum * 7,
        followersCount: 1,
        trackIds: seedTrackId ? [seedTrackId] : [],
      };
      setCustomPlaylists((prev) => [newPl, ...prev]);
      showToast(`Created "${newPl.title}"`);
      navigate(`/playlist/${newPl.id}`);
      return newPl;
    },
    [customPlaylists.length, showToast, navigate],
  );

  const updateCustomPlaylist = useCallback(
    (id: string, patch: { title: string; description: string; color: string }) => {
      setCustomPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === id
            ? {
                ...pl,
                title: patch.title.trim() || pl.title,
                description: patch.description,
                color: patch.color || pl.color,
              }
            : pl,
        ),
      );
      showToast('Playlist details saved');
    },
    [showToast],
  );

  const deleteCustomPlaylist = useCallback(
    (id: string) => {
      setCustomPlaylists((prev) => prev.filter((pl) => pl.id !== id));
      showToast('Deleted playlist');
      if (currentPath === `/playlist/${id}`) {
        navigate('/');
      }
    },
    [currentPath, navigate, showToast],
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setCustomPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (pl.trackIds.includes(trackId)) return pl;
          return { ...pl, trackIds: [...pl.trackIds, trackId] };
        }),
      );
      const pl = playlistMap.get(playlistId);
      showToast(pl ? `Added to "${pl.title}"` : 'Added to playlist');
    },
    [playlistMap, showToast],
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

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setCustomPlaylists((prev) =>
      prev.map((pl) => (pl.id === playlistId ? { ...pl, pinned: !pl.pinned } : pl)),
    );
  }, []);

  const importLocalFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files).filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name),
      );
      if (arr.length === 0) {
        showToast('Please select audio files (.mp3, .wav, .ogg, .flac, .m4a)');
        return;
      }

      // If connected to Raspberry Pi NAS, upload directly to ~/Music on the Pi so PC & Phone share them!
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
              const artistName = parts.length > 1 ? parts[0].trim() : 'Local Files';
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
                  artistId: 'art-neon-harbor',
                  artistName,
                  albumId: 'alb-chrome-horizon',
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
                  lyrics: [
                    { timeSec: 0, text: `♪ Playing local audio file: ${file.name}` },
                    { timeSec: 8, text: 'Stored offline in SpotiFree IndexedDB device storage' },
                  ],
                  audioUrl: url,
                  isLocalFile: true,
                });
              };
              probe.addEventListener('loadedmetadata', () => finish(probe.duration), { once: true });
              probe.addEventListener('error', () => finish(180), { once: true });
            }),
        ),
      );

      setDeviceLocalTracks((prev) => [...created, ...prev]);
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

  const setActiveDevice = useCallback(
    (device: string) => {
      setActiveDeviceState(device);
      showToast(`Playback output switched to ${device}`);
    },
    [showToast],
  );

  const upcomingContextIds = useMemo(() => {
    const idx = playbackOrder.indexOf(currentTrack.id);
    if (idx === -1) return playbackOrder;
    return playbackOrder.slice(idx + 1);
  }, [playbackOrder, currentTrack.id]);

  const sampleSpectrum = useCallback((target: Uint8Array<ArrayBuffer>) => {
    return engineRef.current?.getFrequencyBins(target) ?? false;
  }, []);

  // Sync phone lock-screen & Bluetooth headset controls via Media Session API
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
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
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setPositionState?.({
        duration: Math.max(1, currentTrack.durationSec),
        playbackRate: 1,
        position: Math.min(currentTrack.durationSec, Math.max(0, progressSec)),
      });
    } catch {
      // Ignore position state errors
    }
  }, [currentTrack.durationSec, progressSec]);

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
        toggleLikeTrack(currentTrack.id);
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
    currentTrack.id,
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
    artists: ARTISTS,
    albums: ALBUMS,
    allPlaylists,
    getTrack: (id) => trackMap.get(id),
    getArtist: (id) => artistMap.get(id),
    getAlbum: (id) => albumMap.get(id),
    getPlaylist: (id) => playlistMap.get(id),
    importLocalFiles,

    currentTrack,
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
    activeDevice,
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
    removeFromQueue,
    clearQueue,
    sampleSpectrum,

    likedTrackIds,
    isTrackLiked,
    toggleLikeTrack,
    savedPlaylistIds,
    toggleSavePlaylist,
    savedAlbumIds,
    toggleSaveAlbum,
    followedArtistIds,
    toggleFollowArtist,
    createCustomPlaylist,
    updateCustomPlaylist,
    deleteCustomPlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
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
