import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CoverArt, MosaicTile, resolvePlaylistCover } from './CoverArt';
import {
  CloseIcon,
  DownloadIcon,
  EditPencilIcon,
  FolderIcon,
  LikedCheckIcon,
  PauseIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  ShuffleIcon,
} from './Icons';
import { TrackTable } from './TrackTable';
import { SwipeToQueueRow } from './SwipeToQueueRow';
import { TrackOptionsSheet } from './TrackOptionsSheet';
import { getActiveLyricIndex } from '../state/lyricsLogic';
import { formatHourLabel } from '../state/statsLogic';
import { formatDuration, searchCatalog, useSpotiFree } from '../state/store';
import {
  HomeFeedChip,
  ListeningStatsRange,
  ListeningStatsSummary,
  SearchCategoryChip,
  Track,
} from '../types';

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

export const MainView: React.FC = () => {
  const {
    currentPath,
    navigate,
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
    getTrack,
    getArtist,
    getAlbum,
    getPlaylist,
    currentTrack,
    currentTrackLyrics,
    refreshCurrentTrackLyrics,
    isPlaying,
    progressSec,
    contextPath,
    playTrack,
    togglePlayPause,
    seekTo,
    shuffle,
    toggleShuffle,
    likedTrackIds,
    isTrackLiked,
    toggleLikeTrack,
    savedPlaylistIds,
    toggleSavePlaylist,
    savedAlbumIds,
    toggleSaveAlbum,
    followedArtistIds,
    toggleFollowArtist,
    recentlyPlayedIds,
    recentSearches,
    recordRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    setEditingPlaylistId,
    setDeletingPlaylistId,
    createCustomPlaylist,
    addTrackToPlaylist,
    togglePinPlaylist,
    addToQueue,
    importLocalFiles,
    areAllTracksDownloaded,
    isTrackDownloading,
    downloadTracks,
    removeDownloadedTracks,
    setWrappedModalOpen,
    fetchListeningStats,
  } = useSpotiFree();

  const [homeChip, setHomeChip] = useState<HomeFeedChip>('all');
  const [searchChip, setSearchChip] = useState<SearchCategoryChip>('all');
  const [statsRange, setStatsRange] = useState<ListeningStatsRange>('month');
  const [statsData, setStatsData] = useState<ListeningStatsSummary | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [hoveredAccent, setHoveredAccent] = useState<string | null>(null);
  const [scrolledPastHero, setScrolledPastHero] = useState(false);
  const [optionsTrack, setOptionsTrack] = useState<Track | null>(null);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const localDropInputRef = useRef<HTMLInputElement | null>(null);
  const homeUploadInputRef = useRef<HTMLInputElement | null>(null);

  // Reset scroll position and local filter when route changes
  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
    setPlaylistFilter('');
    setScrolledPastHero(false);
  }, [currentPath]);

  // Load listening stats whenever user opens /profile or switches range
  useEffect(() => {
    if (currentPath !== '/profile') return;
    let active = true;
    setStatsLoading(true);
    void fetchListeningStats(statsRange)
      .then((summary) => {
        if (active) setStatsData(summary);
      })
      .finally(() => {
        if (active) setStatsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentPath, statsRange, fetchListeningStats]);

  const activeLyricIdx = useMemo(
    () =>
      currentTrackLyrics.status === 'synced'
        ? getActiveLyricIndex(currentTrackLyrics.syncedLines, progressSec)
        : -1,
    [currentTrackLyrics.status, currentTrackLyrics.syncedLines, progressSec],
  );

  // Auto-scroll active lyric line into center view only when the active line changes
  useEffect(() => {
    if (
      currentPath === '/lyrics' &&
      currentTrack &&
      currentTrackLyrics.status === 'synced' &&
      activeLyricIdx >= 0 &&
      activeLyricRef.current
    ) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [currentPath, currentTrack?.id, currentTrackLyrics.status, activeLyricIdx]);

  // Determine dynamic header color for ambient gradient
  const ambientColor = useMemo(() => {
    if (hoveredAccent && currentPath === '/') return hoveredAccent;
    if (currentPath === '/collection/tracks') return '#5038a0';
    if (currentPath === '/collection/local-files') return '#006450';
    if (currentPath.startsWith('/playlist/')) {
      return getPlaylist(currentPath.slice('/playlist/'.length))?.color || '#3b2667';
    }
    if (currentPath.startsWith('/album/')) {
      return getAlbum(currentPath.slice('/album/'.length))?.color || '#2d46b9';
    }
    if (currentPath.startsWith('/artist/')) {
      return getArtist(currentPath.slice('/artist/'.length))?.color || '#1e3264';
    }
    if (currentPath === '/lyrics') return currentTrack?.color || '#1db954';
    if (currentPath === '/profile') return '#1db954';
    return currentTrack?.color || '#006450';
  }, [hoveredAccent, currentPath, getPlaylist, getAlbum, getArtist, currentTrack?.color]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrolledPastHero(e.currentTarget.scrollTop > 220);
  };

  // --- 1. LYRICS ROUTE (/lyrics) ---
  if (currentPath === '/lyrics') {
    if (!currentTrack) {
      return (
        <main
          className="main-view main-view--lyrics"
          data-testid="lyrics-container"
          style={{
            background: 'linear-gradient(180deg, #006450 0%, #121212 85%)',
          }}
        >
          <div className="lyrics-scroll" ref={mainScrollRef}>
            <div className="lyrics-empty-state">
              <p className="lyrics-empty-state__title">Play a song to view lyrics</p>
              <p className="lyrics-empty-state__sub">
                Synced lyrics are fetched from LRCLIB by song title and cached locally on your Pi.
              </p>
              <button
                type="button"
                className="pill-action-btn"
                onClick={() => navigate('/collection/local-files')}
              >
                Open {nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files'}
              </button>
            </div>
          </div>
        </main>
      );
    }

    const eyebrowText =
      currentTrackLyrics.status === 'synced'
        ? 'Time-Synced Lyrics • Click any line to seek'
        : currentTrackLyrics.status === 'plain'
          ? 'Plain Lyrics (unsynced)'
          : currentTrackLyrics.status === 'loading'
            ? 'Searching LRCLIB & local Pi cache…'
            : 'Lyrics';

    const sourceLabel =
      currentTrackLyrics.source === 'cache'
        ? 'Cached locally on your Raspberry Pi (via LRCLIB)'
        : currentTrackLyrics.source === 'lrclib'
          ? 'Lyrics provided by LRCLIB & cached locally'
          : 'No lyrics source available';

    const hasRealAlbum =
      currentTrack.albumTitle !== 'Pi NAS Storage' && currentTrack.albumTitle !== 'Local Files';

    return (
      <main
        className="main-view main-view--lyrics"
        data-testid="lyrics-container"
        style={{
          background: `linear-gradient(180deg, ${currentTrack.color} 0%, ${currentTrack.secondaryColor} 85%, #121212 100%)`,
        }}
      >
        <div className="lyrics-topbar">
          <div className="lyrics-topbar__meta">
            <span className="lyrics-eyebrow">{eyebrowText}</span>
            <h2>
              {currentTrack.title} — {currentTrack.artistName}
            </h2>
          </div>
          <button
            type="button"
            className="pill-action-btn"
            onClick={() =>
              navigate(hasRealAlbum ? `/album/${currentTrack.albumId}` : '/collection/local-files')
            }
          >
            {hasRealAlbum ? 'View Album' : 'Back to Library'}
          </button>
        </div>

        <div className="lyrics-scroll" ref={mainScrollRef}>
          {currentTrackLyrics.status === 'loading' && (
            <div className="lyrics-empty-state">
              <p className="lyrics-empty-state__title">Looking up lyrics…</p>
              <p className="lyrics-empty-state__sub">
                Checking local cache and LRCLIB for {currentTrack.title}
              </p>
            </div>
          )}

          {currentTrackLyrics.status === 'synced' && (
            <>
              <div className="lyrics-lines">
                {currentTrackLyrics.syncedLines.map((line, idx) => {
                  const state =
                    idx === activeLyricIdx
                      ? 'is-active'
                      : activeLyricIdx >= 0 && idx < activeLyricIdx
                        ? 'is-past'
                        : 'is-upcoming';
                  return (
                    <button
                      key={`${line.timeSec}-${idx}`}
                      ref={idx === activeLyricIdx ? activeLyricRef : null}
                      type="button"
                      data-testid="lyrics-line-always-visible"
                      className={`lyric-line ${state}`}
                      onClick={() => {
                        seekTo(line.timeSec);
                        if (!isPlaying) togglePlayPause();
                      }}
                    >
                      {line.text}
                    </button>
                  );
                })}
              </div>
              <p className="lyrics-credit">{sourceLabel}</p>
            </>
          )}

          {currentTrackLyrics.status === 'plain' && (
            <>
              <div className="lyrics-lines lyrics-lines--plain">
                {currentTrackLyrics.plainLines.map((line, idx) =>
                  line === '' ? (
                    <div key={idx} className="lyric-spacer" aria-hidden="true" />
                  ) : (
                    <p
                      key={idx}
                      data-testid="lyrics-line-always-visible"
                      className="lyric-line lyric-line--plain"
                    >
                      {line}
                    </p>
                  ),
                )}
              </div>
              <p className="lyrics-credit">{sourceLabel}</p>
            </>
          )}

          {currentTrackLyrics.status === 'instrumental' && (
            <div className="lyrics-empty-state">
              <p className="lyrics-empty-state__title">Instrumental track</p>
              <p className="lyrics-empty-state__sub">Enjoy the music — no lyrics for this track.</p>
              <p className="lyrics-credit">{sourceLabel}</p>
            </div>
          )}

          {(currentTrackLyrics.status === 'empty' || currentTrackLyrics.status === 'idle') && (
            <div className="lyrics-empty-state">
              <p className="lyrics-empty-state__title">No lyrics found</p>
              <p className="lyrics-empty-state__sub">
                We couldn&apos;t find synced or plain lyrics for &ldquo;{currentTrack.title}&rdquo;.
              </p>
              <button
                type="button"
                className="pill-action-btn"
                onClick={refreshCurrentTrackLyrics}
              >
                Retry lookup
              </button>
            </div>
          )}
        </div>
      </main>
    );
  }

  // --- 2. PLAYLIST / LIKED SONGS / LOCAL FILES / ALBUM DETAIL ROUTES ---
  if (
    currentPath === '/collection/tracks' ||
    currentPath === '/collection/local-files' ||
    currentPath.startsWith('/playlist/') ||
    currentPath.startsWith('/album/')
  ) {
    const isLikedView = currentPath === '/collection/tracks';
    const isLocalView = currentPath === '/collection/local-files';
    const isAlbumView = currentPath.startsWith('/album/');

    const playlist = currentPath.startsWith('/playlist/')
      ? getPlaylist(currentPath.slice('/playlist/'.length))
      : undefined;
    const album = isAlbumView ? getAlbum(currentPath.slice('/album/'.length)) : undefined;

    if (!isLikedView && !isLocalView && !playlist && !album) {
      return (
        <main className="main-view" ref={mainScrollRef}>
          <div className="main-content-pad">
            <h2>Collection not found</h2>
            <button type="button" className="pill-action-btn" onClick={() => navigate('/')}>
              Return Home
            </button>
          </div>
        </main>
      );
    }

    const rawTracks: Track[] = isLikedView
      ? likedTrackIds.map((id) => getTrack(id)).filter((t): t is Track => Boolean(t))
      : isLocalView
        ? localTracks
        : playlist
          ? playlist.trackIds.map((id) => getTrack(id)).filter((t): t is Track => Boolean(t))
          : album
            ? album.trackIds.map((id) => getTrack(id)).filter((t): t is Track => Boolean(t))
            : [];

    const filteredTracks = playlistFilter.trim()
      ? rawTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(playlistFilter.toLowerCase()) ||
            t.artistName.toLowerCase().includes(playlistFilter.toLowerCase()) ||
            t.albumTitle.toLowerCase().includes(playlistFilter.toLowerCase()),
        )
      : rawTracks;

    const totalDurationSec = rawTracks.reduce((acc, t) => acc + t.durationSec, 0);
    const totalMins = rawTracks.length > 0 ? Math.max(1, Math.round(totalDurationSec / 60)) : 0;

    const freeGb = nasStatus ? (nasStatus.freeBytes / 1073741824).toFixed(1) : null;
    const totalGb = nasStatus ? (nasStatus.totalBytes / 1073741824).toFixed(1) : null;

    const viewTitle = isLikedView
      ? 'Liked Songs'
      : isLocalView
        ? nasStatus?.enabled
          ? 'Pi NAS Music'
          : 'Local Files'
        : playlist
          ? playlist.title
          : album!.title;

    const viewType = isLikedView
      ? 'Playlist'
      : isLocalView
        ? nasStatus?.enabled
          ? `Raspberry Pi NAS • ${nasStatus.hostname}`
          : 'Local Audio Folder'
        : playlist
          ? 'Playlist'
          : album!.type;

    const viewDesc = isLikedView
      ? 'Every track you have saved across SpotiFree.'
      : isLocalView
        ? nasStatus?.enabled
          ? `(${freeGb} GB free of ${totalGb} GB).`
          : 'Play audio files straight from your device.'
        : playlist
          ? playlist.description
          : `${album!.year} • ${album!.artistName}`;

    const isCurrentTrackInView = Boolean(
      currentTrack && rawTracks.some((t) => t.id === currentTrack.id),
    );
    const isThisContextPlaying =
      isPlaying &&
      (contextPath === currentPath || (contextPath === currentPath && isCurrentTrackInView));

    const handleHeroPlay = () => {
      if (rawTracks.length === 0) return;
      if (isThisContextPlaying) {
        togglePlayPause();
      } else if (contextPath === currentPath && isCurrentTrackInView) {
        togglePlayPause();
      } else {
        playTrack(
          rawTracks[0].id,
          rawTracks.map((t) => t.id),
          viewTitle,
          currentPath,
        );
      }
    };

    const playlistCover = playlist ? resolvePlaylistCover(playlist, getTrack) : null;

    // Suggestions for custom playlists from the user's own tracks
    const recommendedForCustom = playlist?.isCustom
      ? allTracks.filter((t) => !playlist.trackIds.includes(t.id)).slice(0, 8)
      : [];

    return (
      <main
        className="main-view"
        data-testid={isAlbumView ? 'album-page' : 'playlist-page'}
        ref={mainScrollRef}
        onScroll={handleScroll}
      >
        {scrolledPastHero && (
          <div className="sticky-entity-bar" style={{ backgroundColor: ambientColor }}>
            <button
              type="button"
              className="hero-play-btn hero-play-btn--sm"
              onClick={handleHeroPlay}
              disabled={rawTracks.length === 0}
              aria-label={`Play ${viewTitle}`}
            >
              {isThisContextPlaying ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
            </button>
            <span className="sticky-entity-bar__title">{viewTitle}</span>
          </div>
        )}

        <div
          className="entity-hero"
          style={{
            background: `linear-gradient(180deg, ${ambientColor} 0%, rgba(18,18,18,0.65) 100%)`,
          }}
        >
          <div
            className={`entity-hero__cover ${playlist?.isCustom ? 'is-editable' : ''}`}
            onClick={() => {
              if (playlist?.isCustom) setEditingPlaylistId(playlist.id);
            }}
          >
            <CoverArt
              variant={
                isLikedView
                  ? 'liked'
                  : isLocalView
                    ? 'local'
                    : playlistCover
                      ? playlistCover.variant
                      : 'default'
              }
              imageUrl={playlistCover ? playlistCover.imageUrl : album?.coverUrl}
              mosaicTiles={playlistCover?.mosaicTiles}
              color={ambientColor}
              secondaryColor="#141414"
              seed={playlist?.patternSeed || album?.patternSeed || 11}
              title={
                !isLikedView &&
                !isLocalView &&
                !playlistCover?.imageUrl &&
                playlistCover?.variant !== 'mosaic'
                  ? viewTitle
                  : undefined
              }
              subtitle={album?.artistName || playlist?.owner}
              size={208}
              rounded="sm"
            />
            {playlist?.isCustom && (
              <div className="entity-hero__edit-overlay">
                <EditPencilIcon size={24} />
                <span>Choose photo</span>
              </div>
            )}
          </div>

          <div className="entity-hero__info">
            <span className="entity-hero__type">{viewType}</span>
            <h1
              className={`entity-hero__title ${playlist?.isCustom ? 'is-clickable' : ''}`}
              onClick={() => {
                if (playlist?.isCustom) setEditingPlaylistId(playlist.id);
              }}
            >
              {viewTitle}
            </h1>
            <p className="entity-hero__desc">{viewDesc}</p>
            <div className="entity-hero__stats">
              {album ? (
                <button
                  type="button"
                  className="entity-hero__creator-link"
                  onClick={() => navigate(`/artist/${album.artistId}`)}
                >
                  {album.artistName}
                </button>
              ) : (
                <span className="entity-hero__creator">{playlist ? playlist.owner : 'You'}</span>
              )}
              <span>
                • {rawTracks.length} {rawTracks.length === 1 ? 'song' : 'songs'}
                {rawTracks.length > 0 ? `, about ${totalMins} min` : ''}
              </span>
            </div>
          </div>
        </div>

        <div
          className="main-backdrop-fade"
          style={{
            background: `linear-gradient(180deg, ${ambientColor}44 0%, #121212 190px)`,
          }}
        >
          <div className="entity-action-bar">
            <div className="entity-action-bar__left">
              <button
                type="button"
                className="hero-play-btn"
                data-testid="play-button"
                onClick={handleHeroPlay}
                disabled={rawTracks.length === 0}
                aria-label={isThisContextPlaying ? 'Pause' : 'Play'}
              >
                {isThisContextPlaying ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
              </button>

              <button
                type="button"
                className={`action-icon-btn ${shuffle ? 'text-accent' : ''}`}
                onClick={toggleShuffle}
                title="Toggle Shuffle"
                aria-label="Toggle Shuffle"
              >
                <ShuffleIcon size={22} />
              </button>

              {(() => {
                const downloadableIds = rawTracks
                  .filter((t) => t.audioUrl && !t.audioUrl.startsWith('blob:'))
                  .map((t) => t.id);
                if (downloadableIds.length === 0) return null;
                const allDownloaded = areAllTracksDownloaded(downloadableIds);
                const anyDownloading = downloadableIds.some((id) => isTrackDownloading(id));
                return (
                  <button
                    type="button"
                    className={`action-icon-btn ${
                      allDownloaded ? 'text-accent is-downloaded' : anyDownloading ? 'is-downloading' : ''
                    }`}
                    disabled={anyDownloading}
                    onClick={() => {
                      if (allDownloaded) {
                        void removeDownloadedTracks(downloadableIds, viewTitle);
                      } else {
                        void downloadTracks(downloadableIds, viewTitle);
                      }
                    }}
                    title={
                      anyDownloading
                        ? `Downloading ${viewTitle}…`
                        : allDownloaded
                          ? `Downloaded (${downloadableIds.length} songs) — tap to remove`
                          : `Download ${viewTitle} for offline`
                    }
                    aria-label={
                      allDownloaded ? `Remove downloads for ${viewTitle}` : `Download ${viewTitle}`
                    }
                  >
                    <DownloadIcon size={22} downloaded={allDownloaded} />
                  </button>
                );
              })()}

              {playlist && !playlist.isCustom && (
                <button
                  type="button"
                  className={`action-icon-btn ${
                    savedPlaylistIds.includes(playlist.id) ? 'text-accent' : ''
                  }`}
                  onClick={() => toggleSavePlaylist(playlist.id)}
                  title={
                    savedPlaylistIds.includes(playlist.id)
                      ? 'Remove from Your Library'
                      : 'Save to Your Library'
                  }
                >
                  <LikedCheckIcon size={24} checked={savedPlaylistIds.includes(playlist.id)} />
                </button>
              )}

              {album && (
                <button
                  type="button"
                  className={`action-icon-btn ${
                    savedAlbumIds.includes(album.id) ? 'text-accent' : ''
                  }`}
                  onClick={() => toggleSaveAlbum(album.id)}
                  title={
                    savedAlbumIds.includes(album.id)
                      ? 'Remove Album from Your Library'
                      : 'Save Album to Your Library'
                  }
                >
                  <LikedCheckIcon size={24} checked={savedAlbumIds.includes(album.id)} />
                </button>
              )}

              {playlist?.isCustom && (
                <>
                  <button
                    type="button"
                    className={`pill-action-btn ${playlist.pinned ? 'pill-action-btn--pinned' : ''}`}
                    onClick={() => togglePinPlaylist(playlist.id)}
                    title={playlist.pinned ? 'Unpin playlist from Your Library' : 'Pin playlist to Your Library'}
                  >
                    <PinIcon size={13} />
                    <span>{playlist.pinned ? 'Pinned' : 'Pin'}</span>
                  </button>
                  <button
                    type="button"
                    className="pill-action-btn"
                    onClick={() => setEditingPlaylistId(playlist.id)}
                  >
                    <EditPencilIcon size={14} />
                    <span>Edit details</span>
                  </button>
                  <button
                    type="button"
                    className="pill-action-btn pill-action-btn--subtle"
                    onClick={() => setDeletingPlaylistId(playlist.id)}
                  >
                    Delete
                  </button>
                </>
              )}

              {isLocalView && (
                <>
                  <input
                    ref={localDropInputRef}
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus"
                    multiple
                    hidden
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        void importLocalFiles(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="pill-action-btn"
                    onClick={() => localDropInputRef.current?.click()}
                    disabled={nasSyncing}
                  >
                    <FolderIcon size={14} />
                    <span>{nasStatus?.enabled ? 'Upload Songs to Pi' : 'Choose Audio Files'}</span>
                  </button>
                  {nasStatus?.enabled && (
                    <button
                      type="button"
                      className="pill-action-btn pill-action-btn--subtle"
                      onClick={() => void rescanNas()}
                      disabled={nasSyncing}
                    >
                      <span>{nasSyncing ? 'Scanning...' : 'Rescan ~/Music'}</span>
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="entity-filter-box">
              <SearchIcon size={15} />
              <input
                type="text"
                placeholder="Find in tracklist"
                value={playlistFilter}
                onChange={(e) => setPlaylistFilter(e.target.value)}
              />
              {playlistFilter && (
                <button type="button" onClick={() => setPlaylistFilter('')} aria-label="Clear filter">
                  <CloseIcon size={12} />
                </button>
              )}
            </div>
          </div>

          <div className="entity-table-wrap">
            {isLocalView && rawTracks.length === 0 ? (
              <div className="local-files-dropzone">
                <FolderIcon size={36} className="text-accent" />
                <h3>
                  {nasStatus?.enabled
                    ? 'Your Raspberry Pi Music Library is ready'
                    : 'Import audio files from your device'}
                </h3>
                <p>
                  {nasStatus?.enabled ? (
                    <>
                      Upload <code>.mp3</code>, <code>.flac</code>, <code>.wav</code>,{' '}
                      <code>.ogg</code>, or <code>.m4a</code> files from your browser (or copy them
                      into <code>{nasStatus.musicDir}</code> via SSH) and they will immediately appear
                      on both your PC and phone.
                    </>
                  ) : (
                    <>
                      Select any <code>.mp3</code>, <code>.wav</code>, <code>.ogg</code>,{' '}
                      <code>.flac</code>, or <code>.m4a</code> files to store and play them offline
                      with zero ads.
                    </>
                  )}
                </p>
                <button
                  type="button"
                  className="bright-accent-pill"
                  onClick={() => localDropInputRef.current?.click()}
                >
                  {nasStatus?.enabled ? 'Upload Songs to Pi' : 'Select Audio Files'}
                </button>
              </div>
            ) : (
              <TrackTable
                tracks={filteredTracks}
                contextLabel={viewTitle}
                contextPath={currentPath}
                showAlbumColumn={!isAlbumView}
                showDateAdded={!isAlbumView}
                showCover={!isAlbumView}
                removablePlaylistId={playlist?.isCustom ? playlist.id : undefined}
              />
            )}
          </div>

          {playlist?.isCustom && recommendedForCustom.length > 0 && (
            <section className="recommended-curation">
              <h3>Add songs from your library</h3>
              <p className="muted-note">Quickly add tracks from your uploaded music</p>
              <div className="recommended-list">
                {recommendedForCustom.map((trk) => (
                  <SwipeToQueueRow
                    key={trk.id}
                    onQueue={() => addToQueue(trk.id)}
                    onLongPress={() => setOptionsTrack(trk)}
                  >
                    <div className="recommended-row" data-testid="recommended-track">
                      <div
                        className="recommended-row__left"
                        onClick={() => playTrack(trk.id, [trk.id], playlist.title, currentPath)}
                      >
                        <CoverArt
                          variant={trk.isLocalFile ? 'local' : 'default'}
                          imageUrl={trk.coverUrl}
                          color={trk.color}
                          secondaryColor={trk.secondaryColor}
                          seed={trk.bpm}
                          size={42}
                          rounded="sm"
                        />
                        <div>
                          <div className="recommended-row__title">{trk.title}</div>
                          <div className="recommended-row__sub">
                            {trk.artistName} • {trk.albumTitle}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="follow-outline-btn"
                        onClick={() => addTrackToPlaylist(playlist.id, trk.id)}
                      >
                        Add
                      </button>
                    </div>
                  </SwipeToQueueRow>
                ))}
              </div>
            </section>
          )}
        </div>
        <TrackOptionsSheet track={optionsTrack} onClose={() => setOptionsTrack(null)} />
      </main>
    );
  }

  // --- 3. ARTIST PAGE (/artist/:id) ---
  if (currentPath.startsWith('/artist/')) {
    const artist = getArtist(currentPath.slice('/artist/'.length));
    if (!artist) {
      return (
        <main className="main-view" ref={mainScrollRef}>
          <div className="main-content-pad">
            <h2>Artist not found</h2>
            <button type="button" className="pill-action-btn" onClick={() => navigate('/')}>
              Return Home
            </button>
          </div>
        </main>
      );
    }

    const artistTracks = allTracks.filter(
      (t) => t.artistId === artist.id || t.featuring === artist.name,
    );
    const artistAlbums = albums.filter((al) => al.artistId === artist.id);
    const appearsOnPlaylists = allPlaylists.filter((pl) =>
      pl.trackIds.some((tid) => artistTracks.some((at) => at.id === tid)),
    );
    const isFollowing = followedArtistIds.includes(artist.id);
    const isArtistPlaying =
      isPlaying &&
      contextPath === currentPath &&
      Boolean(currentTrack && artistTracks.some((t) => t.id === currentTrack.id));

    return (
      <main
        className="main-view"
        data-testid="author-page"
        ref={mainScrollRef}
        onScroll={handleScroll}
      >
        <div
          className="artist-hero"
          style={{
            background: `linear-gradient(165deg, ${artist.color} 0%, ${artist.secondaryColor} 95%)`,
          }}
        >
          <div className="artist-hero__avatar">
            <CoverArt
              variant="artist"
              imageUrl={artist.coverUrl}
              color={artist.color}
              secondaryColor={artist.secondaryColor}
              seed={artistTracks.length + 17}
              rounded="full"
              size={148}
            />
          </div>
          <div className="artist-hero__meta">
            <span className="entity-hero__type">Artist</span>
            <h1 className="artist-hero__name">{artist.name}</h1>
            <p className="artist-hero__listeners">
              {artistTracks.length} {artistTracks.length === 1 ? 'song' : 'songs'} in your library
              {artistAlbums.length > 0
                ? ` • ${artistAlbums.length} ${artistAlbums.length === 1 ? 'album' : 'albums'}`
                : ''}
            </p>
          </div>
        </div>

        <div
          className="main-backdrop-fade"
          style={{
            background: `linear-gradient(180deg, ${artist.color}38 0%, #121212 200px)`,
          }}
        >
          <div className="entity-action-bar">
            <div className="entity-action-bar__left">
              <button
                type="button"
                className="hero-play-btn"
                disabled={artistTracks.length === 0}
                onClick={() => {
                  if (artistTracks.length === 0) return;
                  if (isArtistPlaying) {
                    togglePlayPause();
                  } else {
                    playTrack(
                      artistTracks[0].id,
                      artistTracks.map((t) => t.id),
                      artist.name,
                      currentPath,
                    );
                  }
                }}
                aria-label={`Play ${artist.name}`}
              >
                {isArtistPlaying ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
              </button>

              <button
                type="button"
                className={`follow-outline-btn follow-outline-btn--lg ${
                  isFollowing ? 'is-following' : ''
                }`}
                onClick={() => toggleFollowArtist(artist.id)}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </button>
            </div>
          </div>

          <div className="main-content-pad">
            <section className="content-shelf">
              <h2 className="shelf-title">Songs</h2>
              <TrackTable
                tracks={artistTracks}
                contextLabel={artist.name}
                contextPath={currentPath}
                showAlbumColumn
                showDateAdded={false}
              />
            </section>

            {artistAlbums.length > 0 && (
              <section className="content-shelf">
                <h2 className="shelf-title">Albums</h2>
                <div className="media-card-grid">
                  {artistAlbums.map((al) => (
                    <MediaCard
                      key={al.id}
                      title={al.title}
                      subtitle={`${al.year} • ${al.type}`}
                      color={al.color}
                      secondaryColor={al.secondaryColor}
                      imageUrl={al.coverUrl}
                      seed={al.patternSeed}
                      onOpen={() => navigate(`/album/${al.id}`)}
                      onPlay={() =>
                        playTrack(al.trackIds[0], al.trackIds, al.title, `/album/${al.id}`)
                      }
                    />
                  ))}
                </div>
              </section>
            )}

            {appearsOnPlaylists.length > 0 && (
              <section className="content-shelf">
                <h2 className="shelf-title">In Your Playlists</h2>
                <div className="media-card-grid">
                  {appearsOnPlaylists.slice(0, 6).map((pl) => {
                    const cov = resolvePlaylistCover(pl, getTrack);
                    return (
                      <MediaCard
                        key={pl.id}
                        title={pl.title}
                        subtitle={pl.description || `Playlist • ${pl.trackIds.length} songs`}
                        color={pl.color}
                        secondaryColor={pl.secondaryColor}
                        imageUrl={cov.imageUrl}
                        mosaicTiles={cov.mosaicTiles}
                        seed={pl.patternSeed}
                        onOpen={() => navigate(`/playlist/${pl.id}`)}
                        onPlay={() => {
                          if (pl.trackIds.length > 0) {
                            playTrack(pl.trackIds[0], pl.trackIds, pl.title, `/playlist/${pl.id}`);
                          }
                        }}
                      />
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      </main>
    );
  }

  // --- 4. PROFILE, LISTENING STATS & SPOTIFREE WRAPPED (/profile) ---
  if (currentPath === '/profile') {
    const userPlaylists = allPlaylists.filter((p) => p.isCustom || savedPlaylistIds.includes(p.id));
    const totalMinutes = statsData
      ? Math.max(statsData.totalPlays > 0 ? 1 : 0, Math.round(statsData.totalSeconds / 60))
      : 0;
    const topTracksResolved = (statsData?.topTracks || [])
      .map((item) => ({ item, track: getTrack(item.trackId) }))
      .filter((x): x is { item: typeof x.item; track: Track } => Boolean(x.track));
    const rangeOptions: { id: ListeningStatsRange; label: string }[] = [
      { id: 'week', label: '7 Days' },
      { id: 'month', label: '30 Days' },
      { id: 'year', label: 'This Year' },
      { id: 'all', label: 'All Time' },
    ];

    return (
      <main className="main-view" ref={mainScrollRef}>
        <div
          className="artist-hero"
          style={{ background: 'linear-gradient(180deg, #1db954 0%, #113a21 90%)' }}
        >
          <div className="profile-big-avatar">Y</div>
          <div className="artist-hero__meta">
            <span className="entity-hero__type">Profile &amp; Listening Stats</span>
            <h1 className="artist-hero__name">You</h1>
            <p className="artist-hero__listeners">
              {userPlaylists.length} {userPlaylists.length === 1 ? 'Playlist' : 'Playlists'} •{' '}
              {likedTrackIds.length} Liked Songs • {allTracks.length}{' '}
              {allTracks.length === 1 ? 'Song' : 'Songs'}
            </p>
          </div>
        </div>

        <div className="main-content-pad">
          {/* SpotiFree Wrapped Banner */}
          <div className="wrapped-banner" onClick={() => setWrappedModalOpen(true)} role="button" tabIndex={0}>
            <div className="wrapped-banner__text">
              <span className="wrapped-banner__eyebrow">SPOTIFREE WRAPPED {new Date().getFullYear()}</span>
              <h3>Replay your personal music story</h3>
              <p>See your top songs, #1 artist, peak listening hour, and custom listening persona.</p>
            </div>
            <button
              type="button"
              className="bright-white-pill"
              onClick={(e) => {
                e.stopPropagation();
                setWrappedModalOpen(true);
              }}
            >
              Open Wrapped
            </button>
          </div>

          {/* Range selector pills */}
          <div className="stats-range-bar" role="tablist" aria-label="Stats time range">
            {rangeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={statsRange === opt.id}
                className={`encore-chip ${statsRange === opt.id ? 'is-active' : ''}`}
                onClick={() => setStatsRange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Summary KPI cards */}
          <div className="stats-kpi-grid">
            <div className="stats-kpi-card">
              <span className="stats-kpi-card__label">Minutes Listened</span>
              <strong className="stats-kpi-card__value">
                {statsLoading ? '…' : totalMinutes.toLocaleString()}
              </strong>
            </div>
            <div className="stats-kpi-card">
              <span className="stats-kpi-card__label">Total Plays</span>
              <strong className="stats-kpi-card__value">
                {statsLoading ? '…' : (statsData?.totalPlays ?? 0).toLocaleString()}
              </strong>
            </div>
            <div className="stats-kpi-card">
              <span className="stats-kpi-card__label">Unique Songs</span>
              <strong className="stats-kpi-card__value">
                {statsLoading ? '…' : (statsData?.uniqueTracks ?? 0).toLocaleString()}
              </strong>
            </div>
            <div className="stats-kpi-card">
              <span className="stats-kpi-card__label">Peak Hour</span>
              <strong className="stats-kpi-card__value">
                {statsLoading
                  ? '…'
                  : statsData && statsData.totalPlays > 0
                    ? formatHourLabel(statsData.peakHour)
                    : '—'}
              </strong>
            </div>
          </div>

          {(!statsData || statsData.totalPlays === 0) && !statsLoading ? (
            <div className="local-files-dropzone">
              <FolderIcon size={34} className="text-accent" />
              <h3>No listening history in this range yet</h3>
              <p>
                Play any song for 30+ seconds and SpotiFree will log your plays on your Pi to build
                your Top Songs, Top Artists, and Wrapped.
              </p>
            </div>
          ) : (
            <>
              {statsData && statsData.topArtists.length > 0 && (
                <section className="content-shelf">
                  <h2 className="shelf-title">Top artists</h2>
                  <div className="stats-artist-list">
                    {statsData.topArtists.slice(0, 8).map((ar, idx) => (
                      <div key={ar.artistName} className="stats-artist-row">
                        <span className="stats-rank">{idx + 1}</span>
                        <div className="stats-artist-row__meta">
                          <strong>{ar.artistName}</strong>
                          <span>
                            {ar.plays} {ar.plays === 1 ? 'play' : 'plays'} •{' '}
                            {Math.max(1, Math.round(ar.listenedSec / 60))} min
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {topTracksResolved.length > 0 && (
                <section className="content-shelf">
                  <div className="shelf-header-row">
                    <h2 className="shelf-title">Top songs</h2>
                    <button
                      type="button"
                      className="pill-action-btn"
                      onClick={() => {
                        const ids = topTracksResolved.map((x) => x.track.id);
                        playTrack(ids[0], ids, 'Your Top Songs', '/profile');
                      }}
                    >
                      <PlayIcon size={13} />
                      <span>Play Top Songs</span>
                    </button>
                  </div>
                  <div className="stats-track-list">
                    {topTracksResolved.slice(0, 10).map(({ item, track }, idx) => (
                      <button
                        key={item.trackId}
                        type="button"
                        className="stats-track-row"
                        onClick={() =>
                          playTrack(
                            track.id,
                            topTracksResolved.map((x) => x.track.id),
                            'Your Top Songs',
                            '/profile',
                          )
                        }
                      >
                        <span className="stats-rank">{idx + 1}</span>
                        <CoverArt
                          imageUrl={track.coverUrl}
                          color={track.color}
                          secondaryColor={track.secondaryColor}
                          seed={track.rootMidi + track.bpm}
                          size={44}
                          rounded="sm"
                        />
                        <div className="stats-track-row__meta">
                          <strong>{track.title}</strong>
                          <span>{track.artistName}</span>
                        </div>
                        <span className="stats-plays-badge">
                          {item.plays} {item.plays === 1 ? 'play' : 'plays'}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {statsData && statsData.recentPlays.length > 0 && (
                <section className="content-shelf">
                  <h2 className="shelf-title">Recently played</h2>
                  <div className="stats-track-list">
                    {statsData.recentPlays.slice(0, 12).map((ev, idx) => {
                      const trk = getTrack(ev.trackId);
                      return (
                        <button
                          key={`${ev.trackId}-${ev.ts}-${idx}`}
                          type="button"
                          className="stats-track-row"
                          onClick={() => {
                            if (trk) playTrack(trk.id);
                          }}
                        >
                          <CoverArt
                            imageUrl={trk?.coverUrl}
                            color={trk?.color || '#1db954'}
                            secondaryColor={trk?.secondaryColor || '#121212'}
                            seed={idx + 5}
                            size={40}
                            rounded="sm"
                          />
                          <div className="stats-track-row__meta">
                            <strong>{ev.title}</strong>
                            <span>{ev.artistName}</span>
                          </div>
                          <span className="stats-plays-badge">
                            {new Date(ev.ts).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>
    );
  }

  // --- 5. MOBILE YOUR LIBRARY PAGE (/library) ---
  if (currentPath === '/library') {
    const visiblePlaylists = allPlaylists
      .filter((pl) => pl.isCustom || savedPlaylistIds.includes(pl.id))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    const visibleAlbums = albums.filter((al) => savedAlbumIds.includes(al.id));
    const visibleArtists = artists.filter((ar) => followedArtistIds.includes(ar.id));

    return (
      <main className="main-view" ref={mainScrollRef}>
        <div className="main-content-pad">
          <div className="mobile-library-header">
            <h1 className="home-greeting">Your Library</h1>
            <div className="mobile-library-actions">
              <button
                type="button"
                className="pill-action-btn"
                onClick={() => navigate('/profile')}
              >
                <span>Stats</span>
              </button>
              <button
                type="button"
                className="pill-action-btn"
                onClick={() => createCustomPlaylist()}
              >
                <PlusIcon size={14} />
                <span>Create</span>
              </button>
            </div>
          </div>

          <div className="mobile-lib-list">
            <div
              className="mobile-lib-row"
              onClick={() => navigate('/collection/tracks')}
              role="button"
              tabIndex={0}
            >
              <CoverArt variant="liked" color="#450af5" secondaryColor="#8e8ee5" size={56} rounded="sm" />
              <div className="mobile-lib-row__meta">
                <strong>Liked Songs</strong>
                <span className="mobile-lib-row__sub-inline">
                  {areAllTracksDownloaded(likedTrackIds) && (
                    <span className="downloaded-badge" title="Downloaded">
                      <DownloadIcon size={12} downloaded />
                    </span>
                  )}
                  Playlist • {likedTrackIds.length} {likedTrackIds.length === 1 ? 'song' : 'songs'}
                </span>
              </div>
            </div>

            <div
              className="mobile-lib-row"
              onClick={() => navigate('/collection/local-files')}
              role="button"
              tabIndex={0}
            >
              <CoverArt variant="local" color="#006450" secondaryColor="#1db954" size={56} rounded="sm" />
              <div className="mobile-lib-row__meta">
                <strong>{nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files'}</strong>
                <span className="mobile-lib-row__sub-inline">
                  {areAllTracksDownloaded(localTracks.map((t) => t.id)) && (
                    <span className="downloaded-badge" title="Downloaded">
                      <DownloadIcon size={12} downloaded />
                    </span>
                  )}
                  {nasStatus?.enabled ? 'Raspberry Pi SD Card' : 'Device Storage'} •{' '}
                  {localTracks.length} {localTracks.length === 1 ? 'track' : 'tracks'}
                </span>
              </div>
            </div>

            {visiblePlaylists.map((pl) => {
              const cov = resolvePlaylistCover(pl, getTrack);
              const plDownloaded = areAllTracksDownloaded(pl.trackIds);
              return (
                <div
                  key={pl.id}
                  className="mobile-lib-row"
                  onClick={() => navigate(`/playlist/${pl.id}`)}
                  role="button"
                  tabIndex={0}
                >
                  <CoverArt
                    variant={cov.variant}
                    imageUrl={cov.imageUrl}
                    mosaicTiles={cov.mosaicTiles}
                    color={pl.color}
                    secondaryColor={pl.secondaryColor}
                    seed={pl.patternSeed}
                    size={56}
                    rounded="sm"
                  />
                  <div className="mobile-lib-row__meta">
                    <strong>{pl.title}</strong>
                    <span className="mobile-lib-row__sub-inline">
                      {pl.pinned && (
                        <span className="pin-badge" title="Pinned">
                          <PinIcon size={11} />
                        </span>
                      )}
                      {plDownloaded && (
                        <span className="downloaded-badge" title="Downloaded">
                          <DownloadIcon size={12} downloaded />
                        </span>
                      )}
                      Playlist • {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                    </span>
                  </div>
                  {pl.isCustom && (
                    <button
                      type="button"
                      className={`mobile-lib-pin-btn ${pl.pinned ? 'is-pinned' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePinPlaylist(pl.id);
                      }}
                      aria-label={pl.pinned ? `Unpin ${pl.title}` : `Pin ${pl.title}`}
                      title={pl.pinned ? 'Unpin playlist' : 'Pin playlist'}
                    >
                      <PinIcon size={14} />
                    </button>
                  )}
                </div>
              );
            })}

            {visibleAlbums.map((al) => (
              <div
                key={al.id}
                className="mobile-lib-row"
                onClick={() => navigate(`/album/${al.id}`)}
                role="button"
                tabIndex={0}
              >
                <CoverArt
                  imageUrl={al.coverUrl}
                  color={al.color}
                  secondaryColor={al.secondaryColor}
                  seed={al.patternSeed}
                  size={56}
                  rounded="sm"
                />
                <div className="mobile-lib-row__meta">
                  <strong>{al.title}</strong>
                  <span className="mobile-lib-row__sub-inline">
                    {areAllTracksDownloaded(al.trackIds) && (
                      <span className="downloaded-badge" title="Downloaded">
                        <DownloadIcon size={12} downloaded />
                      </span>
                    )}
                    {al.type} • {al.artistName}
                  </span>
                </div>
              </div>
            ))}

            {visibleArtists.map((ar, idx) => (
              <div
                key={ar.id}
                className="mobile-lib-row"
                onClick={() => navigate(`/artist/${ar.id}`)}
                role="button"
                tabIndex={0}
              >
                <CoverArt
                  variant="artist"
                  imageUrl={ar.coverUrl}
                  color={ar.color}
                  secondaryColor={ar.secondaryColor}
                  seed={450 + idx}
                  size={56}
                  rounded="full"
                />
                <div className="mobile-lib-row__meta">
                  <strong>{ar.name}</strong>
                  <span>Artist</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    );
  }

  // --- 6. SEARCH (/search & /search/:query) ---
  if (currentPath.startsWith('/search')) {
    const activeQuery = searchQuery.trim();
    const results = searchCatalog(activeQuery, allTracks, artists, albums, allPlaylists);
    const hasAnyResult =
      results.tracks.length > 0 ||
      results.artists.length > 0 ||
      results.albums.length > 0 ||
      results.playlists.length > 0;

    const topArtist = results.artists[0];
    const topTrack = results.tracks[0];

    return (
      <main className="main-view" ref={mainScrollRef}>
        <div className="main-content-pad">
          {!activeQuery ? (
            <>
              {recentSearches.length > 0 && (
                <section className="content-shelf">
                  <div className="shelf-header">
                    <h2 className="shelf-title">Recent searches</h2>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={clearRecentSearches}
                    >
                      Clear recent searches
                    </button>
                  </div>
                  <div className="recent-search-pills">
                    {recentSearches.map((term) => (
                      <div key={term} className="recent-search-chip">
                        <button
                          type="button"
                          className="recent-search-chip__label"
                          onClick={() => setSearchQuery(term)}
                        >
                          <SearchIcon size={13} />
                          <span>{term}</span>
                        </button>
                        <button
                          type="button"
                          className="recent-search-chip__remove"
                          onClick={() => removeRecentSearch(term)}
                          aria-label={`Remove ${term}`}
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {allTracks.length === 0 ? (
                <div className="local-files-dropzone">
                  <SearchIcon size={32} className="text-accent" />
                  <h3>Search your music library</h3>
                  <p>
                    Upload songs to your Raspberry Pi NAS or import audio files to search them by
                    title, artist, album, or playlist.
                  </p>
                  <button
                    type="button"
                    className="bright-accent-pill"
                    onClick={() => navigate('/collection/local-files')}
                  >
                    Open {nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files'}
                  </button>
                </div>
              ) : (
                <>
                  {albums.length > 0 && (
                    <section className="content-shelf">
                      <h2 className="shelf-title">Browse your albums</h2>
                      <div className="media-card-grid">
                        {albums.slice(0, 12).map((al) => (
                          <MediaCard
                            key={al.id}
                            title={al.title}
                            subtitle={`${al.artistName} • ${al.trackIds.length} ${al.trackIds.length === 1 ? 'song' : 'songs'}`}
                            color={al.color}
                            secondaryColor={al.secondaryColor}
                            imageUrl={al.coverUrl}
                            seed={al.patternSeed}
                            onOpen={() => navigate(`/album/${al.id}`)}
                            onPlay={() =>
                              playTrack(al.trackIds[0], al.trackIds, al.title, `/album/${al.id}`)
                            }
                          />
                        ))}
                      </div>
                    </section>
                  )}

                  {artists.length > 0 && (
                    <section className="content-shelf">
                      <h2 className="shelf-title">Browse your artists</h2>
                      <div className="media-card-grid">
                        {artists.slice(0, 12).map((ar, idx) => {
                          const arTracks = allTracks.filter((t) => t.artistId === ar.id);
                          return (
                            <MediaCard
                              key={ar.id}
                              title={ar.name}
                              subtitle={`${arTracks.length} ${arTracks.length === 1 ? 'song' : 'songs'}`}
                              color={ar.color}
                              secondaryColor={ar.secondaryColor}
                              imageUrl={ar.coverUrl}
                              seed={300 + idx}
                              isArtist
                              onOpen={() => navigate(`/artist/${ar.id}`)}
                              onPlay={() => {
                                if (arTracks[0]) {
                                  playTrack(
                                    arTracks[0].id,
                                    arTracks.map((t) => t.id),
                                    ar.name,
                                    `/artist/${ar.id}`,
                                  );
                                }
                              }}
                            />
                          );
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="search-results-page" data-testid="search-modal-results">
              <div className="filter-chips-bar">
                {(
                  [
                    ['all', 'All'],
                    ['tracks', 'Songs'],
                    ['artists', 'Artists'],
                    ['albums', 'Albums'],
                    ['playlists', 'Playlists'],
                  ] as [SearchCategoryChip, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`encore-chip ${searchChip === id ? 'is-active' : ''}`}
                    onClick={() => setSearchChip(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {!hasAnyResult ? (
                <div className="no-results-box" data-testid="no-search-results-view">
                  <h3>No results found for &ldquo;{activeQuery}&rdquo;</h3>
                  <p>Try a different title, artist, album, or playlist name from your library.</p>
                </div>
              ) : (
                <>
                  {searchChip === 'all' && (topArtist || topTrack) && (
                    <div className="search-top-split">
                      <div className="search-top-left">
                        <h2 className="shelf-title">Top result</h2>
                        {topTrack ? (
                          <div
                            className="top-result-card"
                            data-testid="top-result-card"
                            onClick={() => {
                              recordRecentSearch(activeQuery);
                              playTrack(
                                topTrack.id,
                                results.tracks.map((t) => t.id),
                                `Search: "${activeQuery}"`,
                                currentPath,
                              );
                            }}
                          >
                            <CoverArt
                              variant={topTrack.isLocalFile ? 'local' : 'default'}
                              imageUrl={topTrack.coverUrl}
                              color={topTrack.color}
                              secondaryColor={topTrack.secondaryColor}
                              seed={topTrack.bpm}
                              size={92}
                              rounded="sm"
                            />
                            <h3 className="top-result-card__title">{topTrack.title}</h3>
                            <div className="top-result-card__sub">
                              <span className="top-result-card__badge">Song</span>
                              <span>{topTrack.artistName}</span>
                            </div>
                            <button
                              type="button"
                              className="card-floating-play"
                              onClick={(e) => {
                                e.stopPropagation();
                                playTrack(
                                  topTrack.id,
                                  results.tracks.map((t) => t.id),
                                  `Search: "${activeQuery}"`,
                                  currentPath,
                                );
                              }}
                              aria-label={`Play ${topTrack.title}`}
                            >
                              <PlayIcon size={20} />
                            </button>
                          </div>
                        ) : topArtist ? (
                          <div
                            className="top-result-card"
                            data-testid="top-result-card"
                            onClick={() => {
                              recordRecentSearch(activeQuery);
                              navigate(`/artist/${topArtist.id}`);
                            }}
                          >
                            <CoverArt
                              variant="artist"
                              imageUrl={topArtist.coverUrl}
                              color={topArtist.color}
                              secondaryColor={topArtist.secondaryColor}
                              seed={41}
                              size={92}
                              rounded="full"
                            />
                            <h3 className="top-result-card__title">{topArtist.name}</h3>
                            <span className="top-result-card__badge">Artist</span>
                            <button
                              type="button"
                              className="card-floating-play"
                              onClick={(e) => {
                                e.stopPropagation();
                                const arTracks = allTracks.filter((t) => t.artistId === topArtist.id);
                                if (arTracks[0]) {
                                  playTrack(
                                    arTracks[0].id,
                                    arTracks.map((t) => t.id),
                                    topArtist.name,
                                    `/artist/${topArtist.id}`,
                                  );
                                }
                              }}
                              aria-label={`Play ${topArtist.name}`}
                            >
                              <PlayIcon size={20} />
                            </button>
                          </div>
                        ) : null}
                      </div>

                      {results.tracks.length > 0 && (
                        <div className="search-top-right" data-testid="search-tracks-result">
                          <h2 className="shelf-title">Songs</h2>
                          <div className="compact-songs-box">
                            {results.tracks.slice(0, 4).map((trk) => {
                              const liked = isTrackLiked(trk.id);
                              const active = currentTrack?.id === trk.id;
                              return (
                                <SwipeToQueueRow
                                  key={trk.id}
                                  onQueue={() => addToQueue(trk.id)}
                                  onLongPress={() => setOptionsTrack(trk)}
                                >
                                  <div
                                    className={`compact-song-row ${active ? 'is-current' : ''}`}
                                    onClick={() => {
                                      recordRecentSearch(activeQuery);
                                      playTrack(
                                        trk.id,
                                        results.tracks.map((t) => t.id),
                                        `Search: "${activeQuery}"`,
                                        currentPath,
                                      );
                                    }}
                                  >
                                    <CoverArt
                                      variant={trk.isLocalFile ? 'local' : 'default'}
                                      imageUrl={trk.coverUrl}
                                      color={trk.color}
                                      secondaryColor={trk.secondaryColor}
                                      seed={trk.bpm}
                                      size={40}
                                      rounded="sm"
                                    />
                                    <div className="compact-song-row__meta">
                                      <span className={active ? 'text-accent' : ''}>{trk.title}</span>
                                      <small>{trk.artistName}</small>
                                    </div>
                                    <button
                                      type="button"
                                      className={`row-like-btn ${liked ? 'is-liked' : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleLikeTrack(trk.id);
                                      }}
                                    >
                                      <LikedCheckIcon size={15} checked={liked} />
                                    </button>
                                    <span className="compact-song-row__dur">
                                      {formatDuration(trk.durationSec)}
                                    </span>
                                  </div>
                                </SwipeToQueueRow>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {searchChip === 'tracks' && results.tracks.length > 0 && (
                    <section className="content-shelf">
                      <TrackTable
                        tracks={results.tracks}
                        contextLabel={`Search: "${activeQuery}"`}
                        contextPath={currentPath}
                      />
                    </section>
                  )}

                  {(searchChip === 'all' || searchChip === 'artists') &&
                    results.artists.length > 0 && (
                      <section className="content-shelf">
                        <h2 className="shelf-title">Artists</h2>
                        <div className="media-card-grid">
                          {results.artists.map((ar, idx) => {
                            const arTracks = allTracks.filter((t) => t.artistId === ar.id);
                            return (
                              <MediaCard
                                key={ar.id}
                                title={ar.name}
                                subtitle="Artist"
                                color={ar.color}
                                secondaryColor={ar.secondaryColor}
                                imageUrl={ar.coverUrl}
                                seed={300 + idx}
                                isArtist
                                onOpen={() => navigate(`/artist/${ar.id}`)}
                                onPlay={() => {
                                  if (arTracks[0]) {
                                    playTrack(
                                      arTracks[0].id,
                                      arTracks.map((t) => t.id),
                                      ar.name,
                                      `/artist/${ar.id}`,
                                    );
                                  }
                                }}
                              />
                            );
                          })}
                        </div>
                      </section>
                    )}

                  {(searchChip === 'all' || searchChip === 'albums') &&
                    results.albums.length > 0 && (
                      <section className="content-shelf">
                        <h2 className="shelf-title">Albums</h2>
                        <div className="media-card-grid">
                          {results.albums.map((al) => (
                            <MediaCard
                              key={al.id}
                              title={al.title}
                              subtitle={`${al.year} • ${al.artistName}`}
                              color={al.color}
                              secondaryColor={al.secondaryColor}
                              imageUrl={al.coverUrl}
                              seed={al.patternSeed}
                              onOpen={() => navigate(`/album/${al.id}`)}
                              onPlay={() =>
                                playTrack(al.trackIds[0], al.trackIds, al.title, `/album/${al.id}`)
                              }
                            />
                          ))}
                        </div>
                      </section>
                    )}

                  {(searchChip === 'all' || searchChip === 'playlists') &&
                    results.playlists.length > 0 && (
                      <section className="content-shelf">
                        <h2 className="shelf-title">Playlists</h2>
                        <div className="media-card-grid">
                          {results.playlists.map((pl) => {
                            const cov = resolvePlaylistCover(pl, getTrack);
                            return (
                              <MediaCard
                                key={pl.id}
                                title={pl.title}
                                subtitle={`By ${pl.owner}`}
                                color={pl.color}
                                secondaryColor={pl.secondaryColor}
                                imageUrl={cov.imageUrl}
                                mosaicTiles={cov.mosaicTiles}
                                seed={pl.patternSeed}
                                onOpen={() => navigate(`/playlist/${pl.id}`)}
                                onPlay={() => {
                                  if (pl.trackIds[0]) {
                                    playTrack(
                                      pl.trackIds[0],
                                      pl.trackIds,
                                      pl.title,
                                      `/playlist/${pl.id}`,
                                    );
                                  }
                                }}
                              />
                            );
                          })}
                        </div>
                      </section>
                    )}
                </>
              )}
            </div>
          )}
        </div>
        <TrackOptionsSheet track={optionsTrack} onClose={() => setOptionsTrack(null)} />
      </main>
    );
  }

  // --- 7. DEFAULT: HOME (/) ---
  const quickShortcuts: {
    id: string;
    title: string;
    path: string;
    variant: 'liked' | 'local' | 'default' | 'mosaic';
    color: string;
    secondaryColor: string;
    imageUrl?: string;
    mosaicTiles?: MosaicTile[];
    seed: number;
    trackIds: string[];
  }[] = [
    {
      id: 'sc-liked',
      title: 'Liked Songs',
      path: '/collection/tracks',
      variant: 'liked' as const,
      color: '#5038a0',
      secondaryColor: '#8e8ee5',
      seed: 1,
      trackIds: likedTrackIds,
    },
    {
      id: 'sc-local',
      title: nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files',
      path: '/collection/local-files',
      variant: 'local' as const,
      color: '#006450',
      secondaryColor: '#1db954',
      seed: 2,
      trackIds: localTracks.map((t) => t.id),
    },
    ...allPlaylists.slice(0, 4).map((pl) => {
      const cov = resolvePlaylistCover(pl, getTrack);
      return {
        id: pl.id,
        title: pl.title,
        path: `/playlist/${pl.id}`,
        variant: cov.variant,
        color: pl.color,
        secondaryColor: pl.secondaryColor,
        imageUrl: cov.imageUrl,
        mosaicTiles: cov.mosaicTiles,
        seed: pl.patternSeed,
        trackIds: pl.trackIds,
      };
    }),
    ...albums.slice(0, 4).map((al) => ({
      id: al.id,
      title: al.title,
      path: `/album/${al.id}`,
      variant: 'default' as const,
      color: al.color,
      secondaryColor: al.secondaryColor,
      imageUrl: al.coverUrl,
      seed: al.patternSeed,
      trackIds: al.trackIds,
    })),
  ].slice(0, 8);

  const recentTracks = recentlyPlayedIds
    .map((id) => getTrack(id))
    .filter((t): t is Track => Boolean(t));

  return (
    <main className="main-view" data-testid="home-page" ref={mainScrollRef}>
      <input
        ref={homeUploadInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void importLocalFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <div
        className="home-ambient-gradient"
        style={{
          background: `linear-gradient(180deg, ${ambientColor}66 0%, rgba(18,18,18,0) 340px)`,
        }}
      >
        <div className="home-sticky-chips">
          {(
            [
              ['all', 'All'],
              ['music', 'Music'],
              ['playlists', 'Playlists'],
            ] as [HomeFeedChip, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`encore-chip ${homeChip === id ? 'is-active' : ''}`}
              onClick={() => setHomeChip(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="main-content-pad">
          <h1 className="home-greeting">{getGreeting()}</h1>

          {/* Quick-Access Shortcut Grid */}
          <div className="shortcuts-grid">
            {quickShortcuts.map((item) => {
              const activeShortcut = isPlaying && contextPath === item.path;
              return (
                <div
                  key={item.id}
                  className="shortcut-card"
                  data-testid="shortcut-background"
                  onMouseEnter={() => setHoveredAccent(item.color)}
                  onMouseLeave={() => setHoveredAccent(null)}
                  onClick={() => navigate(item.path)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') navigate(item.path);
                  }}
                >
                  <CoverArt
                    variant={item.variant}
                    imageUrl={item.imageUrl}
                    mosaicTiles={item.mosaicTiles}
                    color={item.color}
                    secondaryColor={item.secondaryColor}
                    seed={item.seed}
                    size={56}
                    rounded="sm"
                  />
                  <span className="shortcut-card__title">{item.title}</span>
                  {item.trackIds.length > 0 && (
                    <button
                      type="button"
                      className={`shortcut-card__play ${activeShortcut ? 'is-visible' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (activeShortcut) {
                          togglePlayPause();
                        } else {
                          playTrack(item.trackIds[0], item.trackIds, item.title, item.path);
                        }
                      }}
                      aria-label={`Play ${item.title}`}
                    >
                      {activeShortcut ? <PauseIcon size={17} /> : <PlayIcon size={17} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Empty Library Welcome Dropzone */}
          {allTracks.length === 0 ? (
            <section className="content-shelf">
              <div className="local-files-dropzone">
                <FolderIcon size={40} className="text-accent" />
                <h3>Your SpotiFree library is empty</h3>
                <p>
                  {nasStatus?.enabled
                    ? `Upload .mp3, .flac, .wav, .ogg, or .m4a files to your Raspberry Pi (${nasStatus.hostname}) to stream ad-free across all your devices.`
                    : 'Import .mp3, .flac, .wav, .ogg, or .m4a audio files from your device to start listening ad-free.'}
                </p>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="bright-accent-pill"
                    onClick={() => homeUploadInputRef.current?.click()}
                  >
                    {nasStatus?.enabled ? 'Upload Songs to Pi' : 'Import Audio Files'}
                  </button>
                  <button
                    type="button"
                    className="pill-action-btn"
                    onClick={() => createCustomPlaylist()}
                  >
                    <PlusIcon size={14} />
                    <span>Create Playlist</span>
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <>
              {/* Shelf: Your Playlists */}
              {(homeChip === 'all' || homeChip === 'playlists') && (
                <section className="content-shelf">
                  <div className="shelf-header">
                    <h2 className="shelf-title">Your Playlists</h2>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => createCustomPlaylist()}
                    >
                      + Create playlist
                    </button>
                  </div>
                  {allPlaylists.length > 0 ? (
                    <div className="media-card-grid">
                      {allPlaylists.slice(0, 8).map((pl) => {
                        const cov = resolvePlaylistCover(pl, getTrack);
                        return (
                          <MediaCard
                            key={pl.id}
                            title={pl.title}
                            subtitle={
                              pl.description ||
                              `${pl.trackIds.length} ${pl.trackIds.length === 1 ? 'song' : 'songs'}`
                            }
                            color={pl.color}
                            secondaryColor={pl.secondaryColor}
                            imageUrl={cov.imageUrl}
                            mosaicTiles={cov.mosaicTiles}
                            seed={pl.patternSeed}
                            isActive={isPlaying && contextPath === `/playlist/${pl.id}`}
                            onOpen={() => navigate(`/playlist/${pl.id}`)}
                            onPlay={() => {
                              if (isPlaying && contextPath === `/playlist/${pl.id}`) {
                                togglePlayPause();
                              } else if (pl.trackIds[0]) {
                                playTrack(pl.trackIds[0], pl.trackIds, pl.title, `/playlist/${pl.id}`);
                              }
                            }}
                          />
                        );
                      })}
                    </div>
                  ) : homeChip === 'playlists' ? (
                    <div className="local-files-dropzone">
                      <h3>No playlists yet</h3>
                      <p>Create your first playlist to organize your uploaded songs.</p>
                      <button
                        type="button"
                        className="bright-accent-pill"
                        onClick={() => createCustomPlaylist()}
                      >
                        Create Playlist
                      </button>
                    </div>
                  ) : null}
                </section>
              )}

              {/* Shelf: Recently Played */}
              {(homeChip === 'all' || homeChip === 'music') && recentTracks.length > 0 && (
                <section className="content-shelf">
                  <div className="shelf-header">
                    <h2 className="shelf-title">Recently played</h2>
                  </div>
                  <div className="media-card-grid">
                    {recentTracks.slice(0, 8).map((trk) => (
                      <MediaCard
                        key={trk.id}
                        title={trk.title}
                        subtitle={trk.artistName}
                        color={trk.color}
                        secondaryColor={trk.secondaryColor}
                        imageUrl={trk.coverUrl}
                        seed={trk.rootMidi + trk.bpm}
                        isActive={isPlaying && currentTrack?.id === trk.id}
                        onOpen={() =>
                          navigate(
                            trk.albumTitle === 'Pi NAS Storage' || trk.albumTitle === 'Local Files'
                              ? '/collection/local-files'
                              : `/album/${trk.albumId}`,
                          )
                        }
                        onLongPress={() => setOptionsTrack(trk)}
                        onPlay={() =>
                          playTrack(
                            trk.id,
                            allTracks.map((t) => t.id),
                            nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files',
                            '/collection/local-files',
                          )
                        }
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Shelf: Your Songs */}
              {(homeChip === 'all' || homeChip === 'music') && (
                <section className="content-shelf">
                  <div className="shelf-header">
                    <h2 className="shelf-title">
                      {nasStatus?.enabled ? 'Your Pi NAS Songs' : 'Your Songs'}
                    </h2>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => navigate('/collection/local-files')}
                    >
                      Show all ({allTracks.length})
                    </button>
                  </div>
                  <div className="media-card-grid">
                    {allTracks.slice(0, 12).map((trk) => (
                      <MediaCard
                        key={trk.id}
                        title={trk.title}
                        subtitle={trk.artistName}
                        color={trk.color}
                        secondaryColor={trk.secondaryColor}
                        imageUrl={trk.coverUrl}
                        seed={trk.rootMidi + trk.bpm}
                        isActive={isPlaying && currentTrack?.id === trk.id}
                        onOpen={() =>
                          playTrack(
                            trk.id,
                            allTracks.map((t) => t.id),
                            nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files',
                            '/collection/local-files',
                          )
                        }
                        onLongPress={() => setOptionsTrack(trk)}
                        onPlay={() => {
                          if (isPlaying && currentTrack?.id === trk.id) {
                            togglePlayPause();
                          } else {
                            playTrack(
                              trk.id,
                              allTracks.map((t) => t.id),
                              nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files',
                              '/collection/local-files',
                            );
                          }
                        }}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Shelf: Your Albums */}
              {(homeChip === 'all' || homeChip === 'music') && albums.length > 0 && (
                <section className="content-shelf">
                  <div className="shelf-header">
                    <h2 className="shelf-title">Your Albums</h2>
                  </div>
                  <div className="media-card-grid">
                    {albums.slice(0, 8).map((al) => (
                      <MediaCard
                        key={al.id}
                        title={al.title}
                        subtitle={`${al.artistName} • ${al.trackIds.length} ${al.trackIds.length === 1 ? 'song' : 'songs'}`}
                        color={al.color}
                        secondaryColor={al.secondaryColor}
                        imageUrl={al.coverUrl}
                        seed={al.patternSeed}
                        isActive={isPlaying && contextPath === `/album/${al.id}`}
                        onOpen={() => navigate(`/album/${al.id}`)}
                        onPlay={() => {
                          if (isPlaying && contextPath === `/album/${al.id}`) {
                            togglePlayPause();
                          } else if (al.trackIds[0]) {
                            playTrack(al.trackIds[0], al.trackIds, al.title, `/album/${al.id}`);
                          }
                        }}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Shelf: Your Artists */}
              {(homeChip === 'all' || homeChip === 'music') && artists.length > 0 && (
                <section className="content-shelf">
                  <div className="shelf-header">
                    <h2 className="shelf-title">Your Artists</h2>
                  </div>
                  <div className="media-card-grid">
                    {artists.slice(0, 8).map((ar, idx) => {
                      const arTracks = allTracks.filter((t) => t.artistId === ar.id);
                      return (
                        <MediaCard
                          key={ar.id}
                          title={ar.name}
                          subtitle={`${arTracks.length} ${arTracks.length === 1 ? 'song' : 'songs'}`}
                          color={ar.color}
                          secondaryColor={ar.secondaryColor}
                          imageUrl={ar.coverUrl}
                          seed={600 + idx}
                          isArtist
                          isActive={isPlaying && contextPath === `/artist/${ar.id}`}
                          onOpen={() => navigate(`/artist/${ar.id}`)}
                          onPlay={() => {
                            if (arTracks[0]) {
                              playTrack(
                                arTracks[0].id,
                                arTracks.map((t) => t.id),
                                ar.name,
                                `/artist/${ar.id}`,
                              );
                            }
                          }}
                        />
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}

          <footer className="main-footer">
           <div className="main-footer__copy">
              <span>SpotiFree — Personal Music Player</span>
              <button
                type="button"
                className="text-link-btn"
                onClick={() => navigate('/collection/local-files')}
              >
                <PlusIcon size={12} /> {nasStatus?.enabled ? 'Upload to Pi' : 'Import Local Audio'}
              </button>
            </div>
          </footer>
        </div>
      </div>
      <TrackOptionsSheet track={optionsTrack} onClose={() => setOptionsTrack(null)} />
    </main>
  );
};

interface MediaCardProps {
  title: string;
  subtitle: string;
  color: string;
  secondaryColor: string;
  imageUrl?: string;
  mosaicTiles?: MosaicTile[];
  seed: number;
  isArtist?: boolean;
  isActive?: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onLongPress?: () => void;
}

const MediaCard: React.FC<MediaCardProps> = ({
  title,
  subtitle,
  color,
  secondaryColor,
  imageUrl,
  mosaicTiles,
  seed,
  isArtist,
  isActive,
  onOpen,
  onPlay,
  onLongPress,
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    startPosRef.current = null;
  };

  useEffect(() => () => clearHold(), []);

  return (
    <div
      className="media-card"
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        onOpen();
      }}
      onPointerDown={(e) => {
        if (!onLongPress) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        clearHold();
        startPosRef.current = { x: e.clientX, y: e.clientY };
        holdTimerRef.current = window.setTimeout(() => {
          holdTimerRef.current = null;
          suppressClickRef.current = true;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 450);
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try {
              navigator.vibrate(18);
            } catch {
              // Ignore
            }
          }
          onLongPress();
        }, 650);
      }}
      onPointerMove={(e) => {
        if (!startPosRef.current) return;
        if (
          Math.abs(e.clientX - startPosRef.current.x) > 8 ||
          Math.abs(e.clientY - startPosRef.current.y) > 8
        ) {
          clearHold();
        }
      }}
      onPointerUp={clearHold}
      onPointerCancel={clearHold}
      onContextMenu={(e) => {
        if (!onLongPress) return;
        e.preventDefault();
        if (!startPosRef.current) onLongPress();
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen();
      }}
    >
      <div className="media-card__art-wrap">
        <CoverArt
          variant={isArtist ? 'artist' : mosaicTiles ? 'mosaic' : 'default'}
          imageUrl={imageUrl}
          mosaicTiles={mosaicTiles}
          color={color}
          secondaryColor={secondaryColor}
          seed={seed}
          title={!isArtist && !imageUrl && !mosaicTiles ? title : undefined}
          rounded={isArtist ? 'full' : 'md'}
        />
        <button
          type="button"
          className={`card-floating-play ${isActive ? 'is-visible' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          aria-label={`Play ${title}`}
        >
          {isActive ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
        </button>
      </div>
      <div className="media-card__title" title={title}>
        {title}
      </div>
      <div className="media-card__sub">{subtitle}</div>
    </div>
  );
};
