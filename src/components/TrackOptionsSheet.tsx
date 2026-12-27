import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CoverArt, resolvePlaylistCover } from './CoverArt';
import {
  AlbumDiscIcon,
  ArtistIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  EqualizerSlidersIcon,
  LikedCheckIcon,
  ListViewIcon,
  PlayNextIcon,
  PlusIcon,
  QueueIcon,
} from './Icons';
import { EQ_PRESETS } from '../audio/eqPresets';
import { useSpotiFree } from '../state/store';
import { Track } from '../types';

interface TrackOptionsSheetProps {
  track?: Track | null;
  tracks?: Track[];
  onClose: () => void;
  removablePlaylistId?: string;
  onNavigateAway?: () => void;
  onStartMultiSelect?: (track: Track) => void;
  onActionComplete?: () => void;
}

export const TrackOptionsSheet: React.FC<TrackOptionsSheetProps> = ({
  track = null,
  tracks,
  onClose,
  removablePlaylistId,
  onNavigateAway,
  onStartMultiSelect,
  onActionComplete,
}) => {
  const {
    isTrackLiked,
    toggleLikeTrack,
    setTracksLiked,
    addToQueue,
    addTracksToQueue,
    playNext,
    playTracksNext,
    allPlaylists,
    getTrack,
    addTrackToPlaylist,
    addTracksToPlaylist,
    removeTrackFromPlaylist,
    removeTracksFromPlaylist,
    createCustomPlaylist,
    navigate,
    eqEnabled,
    eqPreset,
    setEqModalOpen,
    areAllTracksDownloaded,
    isTrackDownloading,
    downloadTracks,
    removeDownloadedTracks,
  } = useSpotiFree();

  const activeTracks = tracks && tracks.length > 0 ? tracks : track ? [track] : [];
  const isMulti = activeTracks.length > 1;
  const primaryTrack = activeTracks[0] || null;
  const activeKey = activeTracks.map((t) => t.id).join(',');

  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const isOpen = activeTracks.length > 0;
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setShowPlaylistPicker(false);
    setDragY(0);
    dragStartYRef.current = null;
  }, [activeKey]);

  // Push a history overlay entry when open so Android Back button closes the sheet cleanly
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const prevState = window.history.state as { idx?: number; path?: string } | null;
    window.history.pushState(
      {
        sfType: 'overlay',
        overlay: 'track-sheet',
        idx: prevState?.idx,
        path: prevState?.path,
      },
      '',
      window.location.hash || '#/',
    );
    pushedHistoryRef.current = true;

    const onPopState = () => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        const st = window.history.state as { sfType?: string; overlay?: string } | null;
        if (st?.sfType === 'overlay' && st?.overlay === 'track-sheet') {
          window.history.back();
        }
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!primaryTrack) return null;

  const trackIds = activeTracks.map((t) => t.id);
  const allLiked = activeTracks.every((t) => isTrackLiked(t.id));
  const downloadableIds = activeTracks
    .filter((t) => t.audioUrl && !t.audioUrl.startsWith('blob:'))
    .map((t) => t.id);
  const allDownloaded = downloadableIds.length > 0 && areAllTracksDownloaded(downloadableIds);
  const anyDownloading = downloadableIds.some((id) => isTrackDownloading(id));
  const customPlaylists = allPlaylists.filter((p) => p.isCustom);

  const uniqueArtistIds = new Set(activeTracks.map((t) => t.artistId));
  const sharedArtistTrack = uniqueArtistIds.size === 1 ? primaryTrack : null;

  const uniqueAlbumIds = new Set(activeTracks.map((t) => t.albumId));
  const sharedRealAlbumTrack =
    uniqueAlbumIds.size === 1 &&
    primaryTrack.albumTitle &&
    primaryTrack.albumTitle !== 'Pi NAS Storage' &&
    primaryTrack.albumTitle !== 'Local Files'
      ? primaryTrack
      : null;

  const mosaicColors =
    isMulti && activeTracks.length >= 2
      ? [
          activeTracks[0].color,
          activeTracks[1].color,
          activeTracks[2]?.color || activeTracks[0].secondaryColor,
          activeTracks[3]?.color || activeTracks[1].secondaryColor,
        ]
      : undefined;

  const subtitlePreview = isMulti
    ? activeTracks
        .slice(0, 2)
        .map((t) => t.title)
        .join(', ') + (activeTracks.length > 2 ? ` +${activeTracks.length - 2} more` : '')
    : `${primaryTrack.artistName}${sharedRealAlbumTrack ? ` • ${primaryTrack.albumTitle}` : ''}`;

  const finishAction = () => {
    onClose();
    onActionComplete?.();
  };

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragStartYRef.current = e.clientY;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    setDragY(dy > 0 ? dy : 0);
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    dragStartYRef.current = null;
    if (dragY > 85) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  const sheet = (
    <div
      className="options-sheet-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        className={`options-sheet ${dragY > 0 ? 'is-dragging' : ''}`}
        style={dragY > 0 ? { transform: `translate3d(0, ${dragY}px, 0)` } : undefined}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isMulti ? `Options for ${activeTracks.length} songs` : `Options for ${primaryTrack.title}`}
      >
        <div
          className="options-sheet__grab-area"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
        >
          <div className="options-sheet__handle" aria-hidden="true" />
        </div>

        {/* Track(s) header */}
        <div className="options-sheet__header">
          {showPlaylistPicker ? (
            <button
              type="button"
              className="options-sheet__back-btn"
              onClick={() => setShowPlaylistPicker(false)}
              aria-label="Back to song options"
            >
              <ChevronLeftIcon size={18} />
            </button>
          ) : (
            <CoverArt
              variant={
                mosaicColors
                  ? 'mosaic'
                  : primaryTrack.isLocalFile
                    ? 'local'
                    : 'default'
              }
              mosaicColors={mosaicColors}
              imageUrl={!isMulti ? primaryTrack.coverUrl : undefined}
              color={primaryTrack.color}
              secondaryColor={primaryTrack.secondaryColor}
              seed={primaryTrack.rootMidi + primaryTrack.bpm}
              size={50}
              rounded="sm"
            />
          )}

          <div className="options-sheet__header-meta">
            <div className="options-sheet__title">
              {showPlaylistPicker
                ? isMulti
                  ? `Add ${activeTracks.length} songs to playlist`
                  : 'Add to playlist'
                : isMulti
                  ? `${activeTracks.length} songs selected`
                  : primaryTrack.title}
            </div>
            <div className="options-sheet__subtitle">
              {showPlaylistPicker
                ? isMulti
                  ? subtitlePreview
                  : primaryTrack.title
                : subtitlePreview}
            </div>
          </div>

          <button
            type="button"
            className="options-sheet__close-btn"
            onClick={onClose}
            aria-label="Close options"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="options-sheet__body">
          {showPlaylistPicker ? (
            <div className="options-sheet__playlist-picker">
              <button
                type="button"
                className="options-sheet__new-playlist-btn"
                onClick={() => {
                  createCustomPlaylist(isMulti ? trackIds : primaryTrack.id);
                  finishAction();
                  onNavigateAway?.();
                }}
              >
                <PlusIcon size={16} />
                <span>{isMulti ? `New playlist (${activeTracks.length} songs)` : 'New playlist'}</span>
              </button>

              {customPlaylists.length === 0 ? (
                <p className="options-sheet__empty-note">
                  No playlists yet. Tap &ldquo;New playlist&rdquo; to create one with{' '}
                  {isMulti ? 'these songs' : 'this song'}.
                </p>
              ) : (
                <div className="options-sheet__playlist-list">
                  {customPlaylists.map((pl) => {
                    const allAlreadyIn = trackIds.every((id) => pl.trackIds.includes(id));
                    const cov = resolvePlaylistCover(pl, getTrack);
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        className="options-sheet__playlist-row"
                        data-testid="add-to-playlist-button"
                        onClick={() => {
                          if (isMulti) {
                            addTracksToPlaylist(pl.id, trackIds);
                          } else {
                            addTrackToPlaylist(pl.id, primaryTrack.id);
                          }
                          finishAction();
                        }}
                      >
                        <CoverArt
                          variant={cov.variant}
                          imageUrl={cov.imageUrl}
                          mosaicTiles={cov.mosaicTiles}
                          color={pl.color}
                          secondaryColor={pl.secondaryColor}
                          seed={pl.patternSeed}
                          size={44}
                          rounded="sm"
                        />
                        <div className="options-sheet__playlist-meta">
                          <strong>{pl.title}</strong>
                          <span>
                            {pl.trackIds.length}{' '}
                            {pl.trackIds.length === 1 ? 'song' : 'songs'}
                          </span>
                        </div>
                        {allAlreadyIn && (
                          <span className="options-sheet__check-badge" title="Already in playlist">
                            <LikedCheckIcon size={18} checked />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="options-sheet__actions" role="menu">
              <button
                type="button"
                className="options-sheet__row"
                role="menuitem"
                onClick={() => {
                  if (isMulti) {
                    setTracksLiked(trackIds, !allLiked);
                  } else {
                    toggleLikeTrack(primaryTrack.id);
                  }
                  finishAction();
                }}
              >
                <span className={`options-sheet__row-icon ${allLiked ? 'text-accent' : ''}`}>
                  <LikedCheckIcon size={20} checked={allLiked} />
                </span>
                <span className="options-sheet__row-label">
                  {isMulti
                    ? allLiked
                      ? `Remove ${activeTracks.length} songs from Liked Songs`
                      : `Save ${activeTracks.length} songs to Liked Songs`
                    : allLiked
                      ? 'Remove from Liked Songs'
                      : 'Save to Liked Songs'}
                </span>
              </button>

              {downloadableIds.length > 0 && (
                <button
                  type="button"
                  className="options-sheet__row"
                  role="menuitem"
                  disabled={anyDownloading}
                  onClick={() => {
                    if (allDownloaded) {
                      void removeDownloadedTracks(downloadableIds);
                    } else {
                      void downloadTracks(downloadableIds);
                    }
                    finishAction();
                  }}
                >
                  <span
                    className={`options-sheet__row-icon ${
                      allDownloaded ? 'text-accent' : anyDownloading ? 'is-downloading' : ''
                    }`}
                  >
                    <DownloadIcon size={20} downloaded={allDownloaded} />
                  </span>
                  <span className="options-sheet__row-label">
                    {anyDownloading
                      ? 'Downloading…'
                      : isMulti
                        ? allDownloaded
                          ? `Remove ${downloadableIds.length} downloaded songs`
                          : `Download ${downloadableIds.length} songs`
                        : allDownloaded
                          ? 'Remove download'
                          : 'Download for offline'}
                  </span>
                </button>
              )}

              <button
                type="button"
                className="options-sheet__row"
                role="menuitem"
                onClick={() => {
                  if (isMulti) {
                    playTracksNext(trackIds);
                  } else {
                    playNext(primaryTrack.id);
                  }
                  finishAction();
                }}
              >
                <span className="options-sheet__row-icon">
                  <PlayNextIcon size={19} />
                </span>
                <span className="options-sheet__row-label">
                  {isMulti ? `Play ${activeTracks.length} songs next` : 'Play Next'}
                </span>
              </button>

              <button
                type="button"
                className="options-sheet__row"
                role="menuitem"
                onClick={() => {
                  if (isMulti) {
                    addTracksToQueue(trackIds);
                  } else {
                    addToQueue(primaryTrack.id);
                  }
                  finishAction();
                }}
              >
                <span className="options-sheet__row-icon">
                  <QueueIcon size={20} />
                </span>
                <span className="options-sheet__row-label">
                  {isMulti ? `Add ${activeTracks.length} songs to queue` : 'Add to queue'}
                </span>
              </button>

              <button
                type="button"
                className="options-sheet__row"
                role="menuitem"
                onClick={() => setShowPlaylistPicker(true)}
              >
                <span className="options-sheet__row-icon">
                  <PlusIcon size={20} />
                </span>
                <span className="options-sheet__row-label">
                  {isMulti ? `Add ${activeTracks.length} songs to playlist` : 'Add to playlist'}
                </span>
                <span className="options-sheet__row-trailing">
                  <ChevronRightIcon size={15} />
                </span>
              </button>

              {!isMulti && onStartMultiSelect && (
                <button
                  type="button"
                  className="options-sheet__row"
                  role="menuitem"
                  onClick={() => {
                    onClose();
                    onStartMultiSelect(primaryTrack);
                  }}
                >
                  <span className="options-sheet__row-icon">
                    <ListViewIcon size={18} />
                  </span>
                  <span className="options-sheet__row-label">Select multiple songs</span>
                </button>
              )}

              <button
                type="button"
                className="options-sheet__row"
                role="menuitem"
                onClick={() => {
                  setEqModalOpen(true);
                  onClose();
                }}
              >
                <span className={`options-sheet__row-icon ${eqEnabled ? 'text-accent' : ''}`}>
                  <EqualizerSlidersIcon size={18} />
                </span>
                <span className="options-sheet__row-label">
                  Equalizer
                  {eqEnabled
                    ? ` (${
                        EQ_PRESETS.find((p) => p.id === eqPreset)?.label || 'Custom'
                      })`
                    : ''}
                </span>
              </button>

              {sharedArtistTrack && (
                <button
                  type="button"
                  className="options-sheet__row"
                  role="menuitem"
                  onClick={() => {
                    onNavigateAway?.();
                    navigate(`/artist/${sharedArtistTrack.artistId}`);
                    finishAction();
                  }}
                >
                  <span className="options-sheet__row-icon">
                    <ArtistIcon size={20} />
                  </span>
                  <span className="options-sheet__row-label">Go to artist</span>
                </button>
              )}

              {sharedRealAlbumTrack && (
                <button
                  type="button"
                  className="options-sheet__row"
                  role="menuitem"
                  onClick={() => {
                    onNavigateAway?.();
                    navigate(`/album/${sharedRealAlbumTrack.albumId}`);
                    finishAction();
                  }}
                >
                  <span className="options-sheet__row-icon">
                    <AlbumDiscIcon size={20} />
                  </span>
                  <span className="options-sheet__row-label">Go to album</span>
                </button>
              )}

              {removablePlaylistId && (
                <button
                  type="button"
                  className="options-sheet__row options-sheet__row--danger"
                  role="menuitem"
                  onClick={() => {
                    if (isMulti) {
                      removeTracksFromPlaylist(removablePlaylistId, trackIds);
                    } else {
                      removeTrackFromPlaylist(removablePlaylistId, primaryTrack.id);
                    }
                    finishAction();
                  }}
                >
                  <span className="options-sheet__row-icon">
                    <CloseIcon size={18} />
                  </span>
                  <span className="options-sheet__row-label">
                    {isMulti
                      ? `Remove ${activeTracks.length} songs from this playlist`
                      : 'Remove from this playlist'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(sheet, document.body);
};
