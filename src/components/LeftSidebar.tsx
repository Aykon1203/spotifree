import React, { useMemo, useState } from 'react';
import { CoverArt, MosaicTile, resolvePlaylistCover } from './CoverArt';
import {
  CloseIcon,
  DownloadIcon,
  EqualizerBars,
  GridViewIcon,
  LibraryIcon,
  ListViewIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SidebarCollapseIcon,
} from './Icons';
import { useSpotiFree } from '../state/store';
import { LibraryFilter, LibrarySort, LibraryViewMode } from '../types';

interface LibraryEntry {
  key: string;
  id: string;
  kind: 'liked' | 'local' | 'playlist' | 'album' | 'artist';
  title: string;
  subtitle: string;
  path: string;
  pinned?: boolean;
  color: string;
  secondaryColor: string;
  imageUrl?: string;
  mosaicTiles?: MosaicTile[];
  seed: number;
  trackIds: string[];
}

export const LeftSidebar: React.FC = () => {
  const {
    currentPath,
    navigate,
    leftSidebarCollapsed,
    setLeftSidebarCollapsed,
    libraryFilter,
    setLibraryFilter,
    librarySort,
    setLibrarySort,
    libraryViewMode,
    setLibraryViewMode,
    likedTrackIds,
    localTracks,
    nasStatus,
    allPlaylists,
    savedPlaylistIds,
    albums,
    savedAlbumIds,
    artists,
    followedArtistIds,
    getTrack,
    createCustomPlaylist,
    togglePinPlaylist,
    currentTrack,
    contextPath,
    isPlaying,
    playTrack,
    areAllTracksDownloaded,
  } = useSpotiFree();

  const [libQuery, setLibQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);

  const entries = useMemo<LibraryEntry[]>(() => {
    const list: LibraryEntry[] = [];

    if (libraryFilter === 'all' || libraryFilter === 'playlists') {
      list.push({
        key: 'liked-songs',
        id: 'liked',
        kind: 'liked',
        title: 'Liked Songs',
        subtitle: `Playlist • ${likedTrackIds.length} ${likedTrackIds.length === 1 ? 'song' : 'songs'}`,
        path: '/collection/tracks',
        pinned: true,
        color: '#450af5',
        secondaryColor: '#8e8ee5',
        seed: 1,
        trackIds: likedTrackIds,
      });
    }

    if (
      (libraryFilter === 'all' || libraryFilter === 'local') &&
      (localTracks.length > 0 || nasStatus?.enabled || libraryFilter === 'local')
    ) {
      list.push({
        key: 'local-files',
        id: 'local',
        kind: 'local',
        title: nasStatus?.enabled ? 'Pi NAS Music' : 'Local Files',
        subtitle: nasStatus?.enabled
          ? `Pi SD Card • ${localTracks.length} ${localTracks.length === 1 ? 'track' : 'tracks'}`
          : `Folder • ${localTracks.length} ${localTracks.length === 1 ? 'track' : 'tracks'}`,
        path: '/collection/local-files',
        pinned: Boolean(nasStatus?.enabled || localTracks.length > 0),
        color: '#006450',
        secondaryColor: '#1db954',
        seed: 2,
        trackIds: localTracks.map((t) => t.id),
      });
    }

    if (libraryFilter === 'all' || libraryFilter === 'playlists') {
      allPlaylists
        .filter((pl) => pl.isCustom || savedPlaylistIds.includes(pl.id))
        .forEach((pl) => {
          const cov = resolvePlaylistCover(pl, getTrack);
          list.push({
            key: `pl-${pl.id}`,
            id: pl.id,
            kind: 'playlist',
            title: pl.title,
            subtitle: `Playlist • ${pl.owner}`,
            path: `/playlist/${pl.id}`,
            pinned: pl.pinned,
            color: pl.color,
            secondaryColor: pl.secondaryColor,
            imageUrl: cov.imageUrl,
            mosaicTiles: cov.mosaicTiles,
            seed: pl.patternSeed,
            trackIds: pl.trackIds,
          });
        });
    }

    if (libraryFilter === 'all' || libraryFilter === 'albums') {
      albums
        .filter((al) => savedAlbumIds.includes(al.id))
        .forEach((al) => {
          list.push({
            key: `alb-${al.id}`,
            id: al.id,
            kind: 'album',
            title: al.title,
            subtitle: `${al.type} • ${al.artistName}`,
            path: `/album/${al.id}`,
            color: al.color,
            secondaryColor: al.secondaryColor,
            imageUrl: al.coverUrl,
            seed: al.patternSeed,
            trackIds: al.trackIds,
          });
        });
    }

    if (libraryFilter === 'all' || libraryFilter === 'artists') {
      artists
        .filter((ar) => followedArtistIds.includes(ar.id))
        .forEach((ar, idx) => {
          const artistTracks = albums
            .filter((al) => al.artistId === ar.id)
            .flatMap((al) => al.trackIds);
          list.push({
            key: `art-${ar.id}`,
            id: ar.id,
            kind: 'artist',
            title: ar.name,
            subtitle: 'Artist',
            path: `/artist/${ar.id}`,
            color: ar.color,
            secondaryColor: ar.secondaryColor,
            imageUrl: ar.coverUrl,
            seed: 400 + idx,
            trackIds: artistTracks,
          });
        });
    }

    const q = libQuery.trim().toLowerCase();
    const filtered = q
      ? list.filter((e) => e.title.toLowerCase().includes(q) || e.subtitle.toLowerCase().includes(q))
      : list;

    return [...filtered].sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      if (librarySort === 'alphabetical') return a.title.localeCompare(b.title);
      if (librarySort === 'creator') return a.subtitle.localeCompare(b.subtitle);
      return 0;
    });
  }, [
    libraryFilter,
    likedTrackIds,
    localTracks,
    nasStatus?.enabled,
    allPlaylists,
    savedPlaylistIds,
    albums,
    savedAlbumIds,
    artists,
    followedArtistIds,
    getTrack,
    libQuery,
    librarySort,
  ]);

  const filterChips: { id: LibraryFilter; label: string }[] = [
    { id: 'playlists', label: 'Playlists' },
    { id: 'artists', label: 'Artists' },
    { id: 'albums', label: 'Albums' },
    { id: 'local', label: 'Local Files' },
  ];

  const cycleViewMode = () => {
    const next: LibraryViewMode =
      libraryViewMode === 'list' ? 'compact' : libraryViewMode === 'compact' ? 'grid' : 'list';
    setLibraryViewMode(next);
  };

  return (
    <aside
      className={`left-sidebar ${leftSidebarCollapsed ? 'is-collapsed' : ''}`}
      aria-label="Your Library"
    >
      <div className="left-sidebar__header">
        <button
          type="button"
          className="library-toggle-btn"
          onClick={() => setLeftSidebarCollapsed(!leftSidebarCollapsed)}
          aria-label={leftSidebarCollapsed ? 'Expand Your Library' : 'Collapse Your Library'}
          title={leftSidebarCollapsed ? 'Expand Your Library' : 'Collapse Your Library'}
        >
          {leftSidebarCollapsed ? (
            <LibraryIcon size={24} collapsed />
          ) : (
            <>
              <SidebarCollapseIcon size={18} />
              <span>Your Library</span>
            </>
          )}
        </button>

        <div className="left-sidebar__actions">
          <button
            type="button"
            className="create-playlist-btn"
            onClick={() => createCustomPlaylist()}
            aria-label="Create a new playlist"
            title="Create playlist"
          >
            <PlusIcon size={16} />
            {!leftSidebarCollapsed && <span>Create</span>}
          </button>
        </div>
      </div>

      {!leftSidebarCollapsed && (
        <>
          <div className="library-chips" role="tablist" aria-label="Filter library">
            {libraryFilter !== 'all' && (
              <button
                type="button"
                className="encore-chip encore-chip--clear"
                onClick={() => setLibraryFilter('all')}
                aria-label="Clear filter"
              >
                <CloseIcon size={12} />
              </button>
            )}
            {filterChips.map((chip) => {
              if (libraryFilter !== 'all' && libraryFilter !== chip.id) return null;
              const active = libraryFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  className={`encore-chip ${active ? 'is-active' : ''}`}
                  onClick={() => setLibraryFilter(active ? 'all' : chip.id)}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="library-toolbar">
            <div className={`library-search ${searchExpanded || libQuery ? 'is-open' : ''}`}>
              <button
                type="button"
                className="icon-ghost-btn icon-ghost-btn--sm"
                onClick={() => setSearchExpanded((v) => !v)}
                aria-label="Search in Your Library"
              >
                <SearchIcon size={15} />
              </button>
              {(searchExpanded || libQuery) && (
                <input
                  type="text"
                  value={libQuery}
                  onChange={(e) => setLibQuery(e.target.value)}
                  placeholder="Search in Your Library"
                  className="library-search__input"
                  autoFocus
                />
              )}
              {libQuery && (
                <button
                  type="button"
                  className="library-search__clear"
                  onClick={() => setLibQuery('')}
                  aria-label="Clear library search"
                >
                  <CloseIcon size={12} />
                </button>
              )}
            </div>

            <div className="library-sort-controls">
              <select
                className="library-sort-select"
                value={librarySort}
                onChange={(e) => setLibrarySort(e.target.value as LibrarySort)}
                aria-label="Sort library"
              >
                <option value="recents">Recents</option>
                <option value="alphabetical">Alphabetical</option>
                <option value="creator">Creator</option>
              </select>
              <button
                type="button"
                className="icon-ghost-btn icon-ghost-btn--sm"
                onClick={cycleViewMode}
                title={`View as: ${libraryViewMode} (click to switch)`}
                aria-label="Switch library view mode"
              >
                {libraryViewMode === 'grid' ? <GridViewIcon size={15} /> : <ListViewIcon size={15} />}
              </button>
            </div>
          </div>
        </>
      )}

      <div
        className={`library-list ${
          leftSidebarCollapsed ? 'library-list--rail' : `library-list--${libraryViewMode}`
        }`}
      >
        {entries.map((entry) => {
          const isSelected = currentPath === entry.path;
          const isContextActive =
            contextPath === entry.path ||
            (entry.trackIds.length > 0 &&
              contextPath === entry.path &&
              Boolean(currentTrack && entry.trackIds.includes(currentTrack.id)));

          return (
            <div
              key={entry.key}
              className={`library-item ${isSelected ? 'is-selected' : ''} ${
                isContextActive ? 'is-playing-context' : ''
              }`}
              onClick={() => navigate(entry.path)}
              onDoubleClick={() => {
                if (entry.trackIds.length > 0) {
                  playTrack(entry.trackIds[0], entry.trackIds, entry.title, entry.path);
                }
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigate(entry.path);
              }}
              title={`${entry.title} • ${entry.subtitle}`}
            >
              {libraryViewMode !== 'compact' || leftSidebarCollapsed ? (
                <div className="library-item__cover-wrap">
                  <CoverArt
                    variant={
                      entry.kind === 'liked'
                        ? 'liked'
                        : entry.kind === 'local'
                          ? 'local'
                          : entry.kind === 'artist'
                            ? 'artist'
                            : entry.mosaicTiles
                              ? 'mosaic'
                              : 'default'
                    }
                    imageUrl={entry.imageUrl}
                    mosaicTiles={entry.mosaicTiles}
                    color={entry.color}
                    secondaryColor={entry.secondaryColor}
                    seed={entry.seed}
                    rounded={entry.kind === 'artist' ? 'full' : 'sm'}
                    size={leftSidebarCollapsed || libraryViewMode === 'list' ? 48 : '100%'}
                  />
                  {!leftSidebarCollapsed && entry.trackIds.length > 0 && (
                    <button
                      type="button"
                      className="library-item__hover-play"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTrack(entry.trackIds[0], entry.trackIds, entry.title, entry.path);
                      }}
                      aria-label={`Play ${entry.title}`}
                    >
                      <PlayIcon size={16} />
                    </button>
                  )}
                </div>
              ) : null}

              {!leftSidebarCollapsed && (
                <div className="library-item__info">
                  <div className="library-item__title-row">
                    <span className="library-item__title" data-testid="list-row-title">
                      {entry.title}
                    </span>
                    {entry.kind === 'playlist' && (
                      <button
                        type="button"
                        className={`library-pin-btn ${entry.pinned ? 'is-pinned' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePinPlaylist(entry.id);
                        }}
                        aria-label={entry.pinned ? `Unpin ${entry.title}` : `Pin ${entry.title}`}
                        title={entry.pinned ? 'Unpin playlist' : 'Pin playlist to top'}
                      >
                        <PinIcon size={12} />
                      </button>
                    )}
                    {isContextActive && <EqualizerBars playing={isPlaying} size={13} />}
                  </div>
                  <div className="library-item__sub">
                    {entry.pinned && (
                      <span className="pin-badge" title="Pinned">
                        <PinIcon size={11} />
                      </span>
                    )}
                    {entry.kind !== 'artist' && areAllTracksDownloaded(entry.trackIds) && (
                      <span className="downloaded-badge" title="Downloaded">
                        <DownloadIcon size={12} downloaded />
                      </span>
                    )}
                    <span>{entry.subtitle}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {entries.length === 0 && !leftSidebarCollapsed && (
          <div className="library-empty">
            <p>No matching items in Your Library.</p>
            <button
              type="button"
              className="pill-action-btn"
              onClick={() => {
                setLibQuery('');
                setLibraryFilter('all');
              }}
            >
              Reset filters
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
