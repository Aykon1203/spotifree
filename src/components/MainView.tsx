import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CoverArt } from './CoverArt';
import {
  CloseIcon,
  EditPencilIcon,
  FolderIcon,
  LikedCheckIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  ShuffleIcon,
  VerifiedBadgeIcon,
} from './Icons';
import { TrackTable } from './TrackTable';
import { BROWSE_CATEGORIES } from '../data/catalog';
import {
  formatCompactNumber,
  formatDuration,
  searchCatalog,
  useSpotiFree,
} from '../state/store';
import { HomeFeedChip, SearchCategoryChip, Track } from '../types';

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
    deleteCustomPlaylist,
    createCustomPlaylist,
    addTrackToPlaylist,
    importLocalFiles,
  } = useSpotiFree();

  const [homeChip, setHomeChip] = useState<HomeFeedChip>('all');
  const [searchChip, setSearchChip] = useState<SearchCategoryChip>('all');
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [hoveredAccent, setHoveredAccent] = useState<string | null>(null);
  const [scrolledPastHero, setScrolledPastHero] = useState(false);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const localDropInputRef = useRef<HTMLInputElement | null>(null);

  // Reset scroll position and local filter when route changes
  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
    setPlaylistFilter('');
    setScrolledPastHero(false);
  }, [currentPath]);

  // Auto-scroll active lyric line into center view
  useEffect(() => {
    if (currentPath === '/lyrics' && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [currentPath, progressSec, currentTrack.id]);

  // Determine dynamic header color for OKLCH ambient gradient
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
    if (currentPath.startsWith('/genre/')) {
      const cat = BROWSE_CATEGORIES.find((c) => c.id === currentPath.slice('/genre/'.length));
      return cat?.color || '#dc148c';
    }
    if (currentPath === '/lyrics') return currentTrack.color;
    if (currentPath === '/profile') return '#1db954';
    return currentTrack.color || '#2a224d';
  }, [hoveredAccent, currentPath, getPlaylist, getAlbum, getArtist, currentTrack.color]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrolledPastHero(e.currentTarget.scrollTop > 220);
  };

  // --- 1. LYRICS ROUTE (/lyrics) ---
  if (currentPath === '/lyrics') {
    const lyrics = currentTrack.lyrics;
    let activeIdx = 0;
    for (let i = 0; i < lyrics.length; i++) {
      if (progressSec >= lyrics[i].timeSec) {
        activeIdx = i;
      }
    }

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
            <span className="lyrics-eyebrow">Time-Synced Lyrics • Click any line to seek</span>
            <h2>
              {currentTrack.title} — {currentTrack.artistName}
            </h2>
          </div>
          <button
            type="button"
            className="pill-action-btn"
            onClick={() => navigate(`/album/${currentTrack.albumId}`)}
          >
            View Album
          </button>
        </div>

        <div className="lyrics-scroll" ref={mainScrollRef}>
          <div className="lyrics-lines">
            {lyrics.map((line, idx) => {
              const state =
                idx === activeIdx ? 'is-active' : idx < activeIdx ? 'is-past' : 'is-upcoming';
              return (
                <button
                  key={`${line.timeSec}-${idx}`}
                  ref={idx === activeIdx ? activeLyricRef : null}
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
          <p className="lyrics-credit">
            Lyrics & synthesis scores crafted for SpotiFree Original Catalog • {currentTrack.bpm} BPM
          </p>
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
    const totalMins = Math.max(1, Math.round(totalDurationSec / 60));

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
          ? playlist.isCustom
            ? 'Public Playlist'
            : 'Playlist'
          : album!.type;

    const viewDesc = isLikedView
      ? 'Every track you have saved across SpotiFree.'
      : isLocalView
        ? nasStatus?.enabled
          ? `Streaming from ${nasStatus.musicDir} (${freeGb} GB free of ${totalGb} GB). Files uploaded from PC or phone sync across all devices.`
          : 'Play .mp3, .wav, .ogg, .flac, and .m4a audio files straight from your computer.'
        : playlist
          ? playlist.description
          : `${album!.year} • ${album!.artistName}`;

    const isThisContextPlaying =
      isPlaying &&
      (contextPath === currentPath ||
        (rawTracks.length > 0 && contextPath === currentPath && rawTracks.some((t) => t.id === currentTrack.id)));

    const handleHeroPlay = () => {
      if (rawTracks.length === 0) return;
      if (isThisContextPlaying) {
        togglePlayPause();
      } else if (contextPath === currentPath && rawTracks.some((t) => t.id === currentTrack.id)) {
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

    const mosaicColors =
      playlist?.isCustom && rawTracks.length >= 4 ? rawTracks.slice(0, 4).map((t) => t.color) : undefined;

    // Recommendations for custom playlists
    const recommendedForCustom =
      playlist?.isCustom
        ? allTracks.filter((t) => !playlist.trackIds.includes(t.id)).slice(0, 6)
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
                    : mosaicColors
                      ? 'mosaic'
                      : 'default'
              }
              mosaicColors={mosaicColors}
              color={ambientColor}
              secondaryColor="#141414"
              seed={playlist?.patternSeed || album?.patternSeed || 11}
              title={!isLikedView && !isLocalView ? viewTitle : undefined}
              subtitle={album?.artistName || playlist?.owner}
              size={208}
              rounded="sm"
            />
            {playlist?.isCustom && (
              <div className="entity-hero__edit-overlay">
                <EditPencilIcon size={24} />
                <span>Edit details</span>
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
                <span className="entity-hero__creator">
                  {playlist ? playlist.owner : 'You'}
                </span>
              )}
              {playlist && !playlist.isCustom && (
                <span>• {formatCompactNumber(playlist.followersCount)} saves</span>
              )}
              <span>
                • {rawTracks.length} {rawTracks.length === 1 ? 'song' : 'songs'}, about {totalMins} min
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
                    className="pill-action-btn"
                    onClick={() => setEditingPlaylistId(playlist.id)}
                  >
                    <EditPencilIcon size={14} />
                    <span>Edit details</span>
                  </button>
                  <button
                    type="button"
                    className="pill-action-btn pill-action-btn--subtle"
                    onClick={() => deleteCustomPlaylist(playlist.id)}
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
                    accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a"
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
                      <code>.flac</code>, or <code>.m4a</code> files to play them through
                      SpotiFree&apos;s Web Audio spectrum engine.
                    </>
                  )}
                </p>
                <button
                  type="button"
                  className="bright-accent-pill"
                  onClick={() => localDropInputRef.current?.click()}
                >
                  Select Audio Files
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
              <h3>Recommended</h3>
              <p className="muted-note">Based on what&apos;s in SpotiFree&apos;s catalog</p>
              <div className="recommended-list">
                {recommendedForCustom.map((trk) => (
                  <div key={trk.id} className="recommended-row" data-testid="recommended-track">
                    <div
                      className="recommended-row__left"
                      onClick={() => playTrack(trk.id, [trk.id], playlist.title, currentPath)}
                    >
                      <CoverArt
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
                ))}
              </div>
            </section>
          )}
        </div>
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
          </div>
        </main>
      );
    }

    const artistTracks = allTracks
      .filter((t) => t.artistId === artist.id || t.featuring === artist.name)
      .sort((a, b) => b.plays - a.plays);
    const artistAlbums = albums.filter((al) => al.artistId === artist.id);
    const appearsOnPlaylists = allPlaylists.filter((pl) =>
      pl.trackIds.some((tid) => artistTracks.some((at) => at.id === tid)),
    );
    const isFollowing = followedArtistIds.includes(artist.id);
    const isArtistPlaying =
      isPlaying && contextPath === currentPath && artistTracks.some((t) => t.id === currentTrack.id);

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
              color={artist.color}
              secondaryColor={artist.secondaryColor}
              seed={artist.monthlyListeners % 97}
              rounded="full"
              size={148}
            />
          </div>
          <div className="artist-hero__meta">
            {artist.verified && (
              <div className="verified-row">
                <VerifiedBadgeIcon size={22} />
                <span>Verified Artist</span>
              </div>
            )}
            <h1 className="artist-hero__name">{artist.name}</h1>
            <p className="artist-hero__listeners">
              {formatCompactNumber(artist.monthlyListeners)} monthly listeners • Top city:{' '}
              {artist.topCity}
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
              <h2 className="shelf-title">Popular</h2>
              <TrackTable
                tracks={artistTracks}
                contextLabel={artist.name}
                contextPath={currentPath}
                showAlbumColumn
                showPlayCount
                showDateAdded={false}
              />
            </section>

            <section className="content-shelf">
              <h2 className="shelf-title">Discography</h2>
              <div className="media-card-grid">
                {artistAlbums.map((al) => (
                  <MediaCard
                    key={al.id}
                    title={al.title}
                    subtitle={`${al.year} • ${al.type}`}
                    color={al.color}
                    secondaryColor={al.secondaryColor}
                    seed={al.patternSeed}
                    onOpen={() => navigate(`/album/${al.id}`)}
                    onPlay={() =>
                      playTrack(al.trackIds[0], al.trackIds, al.title, `/album/${al.id}`)
                    }
                  />
                ))}
              </div>
            </section>

            {appearsOnPlaylists.length > 0 && (
              <section className="content-shelf">
                <h2 className="shelf-title">Featuring {artist.name}</h2>
                <div className="media-card-grid">
                  {appearsOnPlaylists.slice(0, 5).map((pl) => (
                    <MediaCard
                      key={pl.id}
                      title={pl.title}
                      subtitle={pl.description}
                      color={pl.color}
                      secondaryColor={pl.secondaryColor}
                      seed={pl.patternSeed}
                      onOpen={() => navigate(`/playlist/${pl.id}`)}
                      onPlay={() => {
                        if (pl.trackIds.length > 0) {
                          playTrack(pl.trackIds[0], pl.trackIds, pl.title, `/playlist/${pl.id}`);
                        }
                      }}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="content-shelf">
              <h2 className="shelf-title">About</h2>
              <div
                className="artist-about-banner"
                style={{
                  background: `linear-gradient(135deg, ${artist.color}88, ${artist.secondaryColor})`,
                }}
              >
                <div className="artist-about-banner__stats">
                  <strong>{formatCompactNumber(artist.monthlyListeners)}</strong> monthly listeners •{' '}
                  <strong>{formatCompactNumber(artist.followers)}</strong> followers
                </div>
                <p>{artist.bio}</p>
                <div className="genre-tag-row">
                  {artist.genres.map((g) => (
                    <span key={g} className="spec-pill">
                      {g}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    );
  }

  // --- 4. GENRE HUB (/genre/:id) ---
  if (currentPath.startsWith('/genre/')) {
    const catId = currentPath.slice('/genre/'.length);
    const category = BROWSE_CATEGORIES.find((c) => c.id === catId) || BROWSE_CATEGORIES[0];
    const matchingTracks =
      category.genreMatch === 'All'
        ? [...allTracks].sort((a, b) => b.plays - a.plays)
        : allTracks.filter(
            (t) =>
              t.genre.toLowerCase() === category.genreMatch.toLowerCase() ||
              (category.genreMatch === 'R&B' && (t.genre === 'R&B' || t.genre === 'Soul')),
          );

    return (
      <main className="main-view" ref={mainScrollRef}>
        <div
          className="genre-hero"
          style={{ background: `linear-gradient(180deg, ${category.color} 0%, #121212 100%)` }}
        >
          <span className="entity-hero__type">Genre & Mood Hub</span>
          <h1 className="entity-hero__title">{category.title}</h1>
          <p className="entity-hero__desc">{category.subtitle}</p>
        </div>

        <div className="main-content-pad">
          <TrackTable
            tracks={matchingTracks}
            contextLabel={category.title}
            contextPath={currentPath}
          />
        </div>
      </main>
    );
  }

  // --- 5. PROFILE PAGE (/profile) ---
  if (currentPath === '/profile') {
    const topTracks = [...allTracks].slice(0, 6);
    const topArtists = artists.slice(0, 5);
    const userPlaylists = allPlaylists.filter((p) => p.isCustom || savedPlaylistIds.includes(p.id));

    return (
      <main className="main-view" ref={mainScrollRef}>
        <div
          className="artist-hero"
          style={{ background: 'linear-gradient(180deg, #1db954 0%, #113a21 90%)' }}
        >
          <div className="profile-big-avatar">Y</div>
          <div className="artist-hero__meta">
            <span className="entity-hero__type">Profile</span>
            <h1 className="artist-hero__name">You</h1>
            <p className="artist-hero__listeners">
              {userPlaylists.length} Public Playlists • {likedTrackIds.length} Liked Songs •{' '}
              {followedArtistIds.length} Following
            </p>
          </div>
        </div>

        <div className="main-content-pad">
          <section className="content-shelf">
            <h2 className="shelf-title">Top artists this month</h2>
            <p className="shelf-sub">Only visible to you</p>
            <div className="media-card-grid">
              {topArtists.map((ar, idx) => {
                const arTracks = allTracks.filter((t) => t.artistId === ar.id);
                return (
                  <MediaCard
                    key={ar.id}
                    title={ar.name}
                    subtitle="Artist"
                    color={ar.color}
                    secondaryColor={ar.secondaryColor}
                    seed={500 + idx}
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

          <section className="content-shelf">
            <h2 className="shelf-title">Top tracks this month</h2>
            <p className="shelf-sub">Only visible to you</p>
            <TrackTable
              tracks={topTracks}
              contextLabel="Your Top Tracks"
              contextPath="/profile"
              showDateAdded={false}
            />
          </section>
        </div>
      </main>
    );
  }

  // --- 5b. MOBILE YOUR LIBRARY PAGE (/library) ---
  if (currentPath === '/library') {
    const visiblePlaylists = allPlaylists.filter(
      (pl) => pl.isCustom || savedPlaylistIds.includes(pl.id),
    );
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
                <span>Playlist • {likedTrackIds.length} songs</span>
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
                <strong>Local Files (Saved Offline)</strong>
                <span>Device Storage • {localTracks.length} tracks</span>
              </div>
            </div>

            {visiblePlaylists.map((pl) => (
              <div
                key={pl.id}
                className="mobile-lib-row"
                onClick={() => navigate(`/playlist/${pl.id}`)}
                role="button"
                tabIndex={0}
              >
                <CoverArt
                  color={pl.color}
                  secondaryColor={pl.secondaryColor}
                  seed={pl.patternSeed}
                  size={56}
                  rounded="sm"
                />
                <div className="mobile-lib-row__meta">
                  <strong>{pl.title}</strong>
                  <span>Playlist • {pl.owner}</span>
                </div>
              </div>
            ))}

            {visibleAlbums.map((al) => (
              <div
                key={al.id}
                className="mobile-lib-row"
                onClick={() => navigate(`/album/${al.id}`)}
                role="button"
                tabIndex={0}
              >
                <CoverArt
                  color={al.color}
                  secondaryColor={al.secondaryColor}
                  seed={al.patternSeed}
                  size={56}
                  rounded="sm"
                />
                <div className="mobile-lib-row__meta">
                  <strong>{al.title}</strong>
                  <span>{al.type} • {al.artistName}</span>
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

  // --- 6. SEARCH & BROWSE V2 (/search & /search/:query) ---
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

              <section className="content-shelf" data-testid="all-genres">
                <h2 className="shelf-title">Browse all</h2>
                <div className="browse-grid">
                  {BROWSE_CATEGORIES.map((cat, idx) => {
                    const trk = getTrack(cat.featuredTrackId);
                    return (
                      <div
                        key={cat.id}
                        className="browse-card"
                        style={{ backgroundColor: cat.color }}
                        onClick={() => navigate(`/genre/${cat.id}`)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') navigate(`/genre/${cat.id}`);
                        }}
                      >
                        <div className="browse-card__text">
                          <h3>{cat.title}</h3>
                          <span>{cat.subtitle}</span>
                        </div>
                        <div className="browse-card__art">
                          <CoverArt
                            color={trk?.color || '#181818'}
                            secondaryColor="#090909"
                            seed={70 + idx * 9}
                            size={86}
                            rounded="sm"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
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
                  <p>Please make sure your words are spelled correctly, or try different keywords.</p>
                </div>
              ) : (
                <>
                  {searchChip === 'all' && (topArtist || topTrack) && (
                    <div className="search-top-split">
                      <div className="search-top-left">
                        <h2 className="shelf-title">Top result</h2>
                        {topArtist ? (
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
                        ) : topTrack ? (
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
                        ) : null}
                      </div>

                      {results.tracks.length > 0 && (
                        <div className="search-top-right" data-testid="search-tracks-result">
                          <h2 className="shelf-title">Songs</h2>
                          <div className="compact-songs-box">
                            {results.tracks.slice(0, 4).map((trk) => {
                              const liked = isTrackLiked(trk.id);
                              const active = currentTrack.id === trk.id;
                              return (
                                <div
                                  key={trk.id}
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
                          {results.playlists.map((pl) => (
                            <MediaCard
                              key={pl.id}
                              title={pl.title}
                              subtitle={`By ${pl.owner}`}
                              color={pl.color}
                              secondaryColor={pl.secondaryColor}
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
                          ))}
                        </div>
                      </section>
                    )}
                </>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  // --- 7. DEFAULT: HOME V2 (/) ---
  const quickShortcuts = [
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
    ...allPlaylists.slice(0, 5).map((pl) => ({
      id: pl.id,
      title: pl.title,
      path: `/playlist/${pl.id}`,
      variant: 'default' as const,
      color: pl.color,
      secondaryColor: pl.secondaryColor,
      seed: pl.patternSeed,
      trackIds: pl.trackIds,
    })),
    ...albums.slice(0, 2).map((al) => ({
      id: al.id,
      title: al.title,
      path: `/album/${al.id}`,
      variant: 'default' as const,
      color: al.color,
      secondaryColor: al.secondaryColor,
      seed: al.patternSeed,
      trackIds: al.trackIds,
    })),
  ].slice(0, 8);

  const recentTracks = recentlyPlayedIds
    .map((id) => getTrack(id))
    .filter((t): t is Track => Boolean(t));

  return (
    <main className="main-view" data-testid="home-page" ref={mainScrollRef}>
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
              ['originals', 'Web Audio Synth'],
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

          {/* 2x4 Quick-Access Shortcut Grid */}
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

          {/* Shelf 1: Made For You */}
          {(homeChip === 'all' || homeChip === 'music') && (
            <section className="content-shelf">
              <div className="shelf-header">
                <h2 className="shelf-title">Made For You</h2>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => navigate('/search')}
                >
                  Browse genres
                </button>
              </div>
              <div className="media-card-grid">
                {allPlaylists.slice(0, 6).map((pl) => (
                  <MediaCard
                    key={pl.id}
                    title={pl.title}
                    subtitle={pl.description}
                    color={pl.color}
                    secondaryColor={pl.secondaryColor}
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
                ))}
              </div>
            </section>
          )}

          {/* Shelf 2: Recently Played / Synthesizer Originals */}
          {recentTracks.length > 0 && (
            <section className="content-shelf">
              <div className="shelf-header">
                <h2 className="shelf-title">
                  {homeChip === 'originals' ? 'Polyphonic Synth Originals' : 'Recently played'}
                </h2>
              </div>
              <div className="media-card-grid">
                {(homeChip === 'originals' ? allTracks.slice(0, 6) : recentTracks.slice(0, 6)).map(
                  (trk) => (
                    <MediaCard
                      key={trk.id}
                      title={trk.title}
                      subtitle={`${trk.artistName} • ${trk.bpm} BPM ${trk.genre}`}
                      color={trk.color}
                      secondaryColor={trk.secondaryColor}
                      seed={trk.rootMidi + trk.bpm}
                      isActive={isPlaying && currentTrack.id === trk.id}
                      onOpen={() => navigate(`/album/${trk.albumId}`)}
                      onPlay={() =>
                        playTrack(
                          trk.id,
                          allTracks.map((t) => t.id),
                          'SpotiFree Catalog',
                          '/',
                        )
                      }
                    />
                  ),
                )}
              </div>
            </section>
          )}

          {/* Shelf 3: Popular Albums & EPs */}
          <section className="content-shelf">
            <div className="shelf-header">
              <h2 className="shelf-title">Popular albums and singles</h2>
            </div>
            <div className="media-card-grid">
              {albums.slice(0, 6).map((al) => (
                <MediaCard
                  key={al.id}
                  title={al.title}
                  subtitle={`${al.year} • ${al.artistName}`}
                  color={al.color}
                  secondaryColor={al.secondaryColor}
                  seed={al.patternSeed}
                  isActive={isPlaying && contextPath === `/album/${al.id}`}
                  onOpen={() => navigate(`/album/${al.id}`)}
                  onPlay={() => {
                    if (isPlaying && contextPath === `/album/${al.id}`) {
                      togglePlayPause();
                    } else {
                      playTrack(al.trackIds[0], al.trackIds, al.title, `/album/${al.id}`);
                    }
                  }}
                />
              ))}
            </div>
          </section>

          {/* Shelf 4: Featured Verified Artists */}
          <section className="content-shelf">
            <div className="shelf-header">
              <h2 className="shelf-title">Your favorite artists</h2>
            </div>
            <div className="media-card-grid">
              {artists.slice(0, 6).map((ar, idx) => {
                const arTracks = allTracks.filter((t) => t.artistId === ar.id);
                return (
                  <MediaCard
                    key={ar.id}
                    title={ar.name}
                    subtitle="Artist"
                    color={ar.color}
                    secondaryColor={ar.secondaryColor}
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

          <footer className="main-footer">
            <div className="main-footer__cols">
              <div>
                <h4>Architecture</h4>
                <span>Encore Dark Theme Tokens</span>
                <span>4-Row Bento CSS Grid</span>
                <span>Resizable Panels</span>
              </div>
              <div>
                <h4>Audio Engine</h4>
                <span>Web Audio Polyphonic Synth</span>
                <span>Real-Time FFT Spectrum</span>
                <span>Local MP3/WAV/FLAC Support</span>
              </div>
              <div>
                <h4>Shortcuts</h4>
                <span>Space — Play / Pause</span>
                <span>Ctrl+K — Global Search</span>
                <span>L / S / R — Like / Shuffle / Repeat</span>
              </div>
            </div>
            <div className="main-footer__copy">
              <span>© 2026 SpotiFree — Clean-room web player built from REA structural tokens</span>
              <button
                type="button"
                className="text-link-btn"
                onClick={() => navigate('/collection/local-files')}
              >
                <PlusIcon size={12} /> Import Local Audio
              </button>
            </div>
          </footer>
        </div>
      </div>
    </main>
  );
};

interface MediaCardProps {
  title: string;
  subtitle: string;
  color: string;
  secondaryColor: string;
  seed: number;
  isArtist?: boolean;
  isActive?: boolean;
  onOpen: () => void;
  onPlay: () => void;
}

const MediaCard: React.FC<MediaCardProps> = ({
  title,
  subtitle,
  color,
  secondaryColor,
  seed,
  isArtist,
  isActive,
  onOpen,
  onPlay,
}) => (
  <div
    className="media-card"
    onClick={onOpen}
    role="button"
    tabIndex={0}
    onKeyDown={(e) => {
      if (e.key === 'Enter') onOpen();
    }}
  >
    <div className="media-card__art-wrap">
      <CoverArt
        variant={isArtist ? 'artist' : 'default'}
        color={color}
        secondaryColor={secondaryColor}
        seed={seed}
        title={!isArtist ? title : undefined}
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
