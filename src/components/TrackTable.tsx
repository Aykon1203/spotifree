import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CoverArt } from './CoverArt';
import {
  ClockIcon,
  CloseIcon,
  DownloadIcon,
  EqualizerBars,
  LikedCheckIcon,
  ListViewIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  QueueIcon,
} from './Icons';
import { formatCompactNumber, formatDuration, useSpotiFree } from '../state/store';
import { Track } from '../types';
import { SwipeToQueueRow } from './SwipeToQueueRow';
import { TrackOptionsSheet } from './TrackOptionsSheet';

interface TrackTableProps {
  tracks: Track[];
  contextLabel: string;
  contextPath: string;
  showAlbumColumn?: boolean;
  showDateAdded?: boolean;
  showPlayCount?: boolean;
  showCover?: boolean;
  removablePlaylistId?: string;
}

export const TrackTable: React.FC<TrackTableProps> = ({
  tracks,
  contextLabel,
  contextPath,
  showAlbumColumn = true,
  showDateAdded = true,
  showPlayCount = false,
  showCover = true,
  removablePlaylistId,
}) => {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlayPause,
    navigate,
    isTrackLiked,
    toggleLikeTrack,
    isTrackDownloaded,
    isTrackDownloading,
    addToQueue,
    addTracksToQueue,
  } = useSpotiFree();

  const [optionsTrack, setOptionsTrack] = useState<Track | null>(null);
  const [multiOptionsOpen, setMultiOptionsOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastAnchorIndexRef = useRef<number | null>(null);

  const contextIds = tracks.map((t) => t.id);

  // Reset multi-select when switching views
  useEffect(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setMultiOptionsOpen(false);
    lastAnchorIndexRef.current = null;
  }, [contextPath]);

  // Prune any selected IDs that were removed from this list
  useEffect(() => {
    if (selectedIds.size === 0) return;
    const valid = new Set(tracks.map((t) => t.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (valid.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [tracks, selectedIds.size]);

  // Exit selection mode on Escape (when bottom sheet isn't open)
  useEffect(() => {
    if (!selectionMode || multiOptionsOpen || optionsTrack) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectionMode(false);
        setSelectedIds(new Set());
        lastAnchorIndexRef.current = null;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectionMode, multiOptionsOpen, optionsTrack]);

  const selectedTracks = useMemo(
    () => tracks.filter((t) => selectedIds.has(t.id)),
    [tracks, selectedIds],
  );

  const allSelected = tracks.length > 0 && selectedTracks.length === tracks.length;

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setMultiOptionsOpen(false);
    lastAnchorIndexRef.current = null;
  };

  const startMultiSelectWith = (trk: Track) => {
    const idx = tracks.findIndex((t) => t.id === trk.id);
    lastAnchorIndexRef.current = idx >= 0 ? idx : null;
    setSelectionMode(true);
    setSelectedIds(new Set([trk.id]));
  };

  const toggleSelectTrack = (trk: Track, index: number, shiftKey: boolean) => {
    setSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastAnchorIndexRef.current !== null) {
        const start = Math.min(lastAnchorIndexRef.current, index);
        const end = Math.max(lastAnchorIndexRef.current, index);
        for (let i = start; i <= end; i++) {
          if (tracks[i]) next.add(tracks[i].id);
        }
      } else {
        if (next.has(trk.id)) next.delete(trk.id);
        else next.add(trk.id);
      }
      return next;
    });
    lastAnchorIndexRef.current = index;
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(tracks.map((t) => t.id)));
    }
  };

  if (tracks.length === 0) {
    return (
      <div className="empty-tracklist" data-testid="no-items-label">
        <p>No tracks in this view yet.</p>
      </div>
    );
  }

  return (
    <>
      <div className="track-table" role="table" aria-label={`Tracks in ${contextLabel}`}>
        {tracks.length > 1 && (
          <div className="track-table__toolbar">
            {selectionMode ? (
              <>
                <span className="track-table__sel-hint">
                  Tap songs to select • Shift+Click for range
                </span>
                <div className="track-table__toolbar-btns">
                  <button
                    type="button"
                    className="track-table__select-btn"
                    onClick={toggleSelectAll}
                  >
                    <span>{allSelected ? 'Deselect all' : 'Select all'}</span>
                  </button>
                  <button
                    type="button"
                    className="track-table__select-btn is-active"
                    onClick={exitSelectionMode}
                  >
                    <span>Done</span>
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="track-table__select-btn"
                onClick={() => setSelectionMode(true)}
                title="Select multiple songs (or Ctrl/Shift + click rows)"
              >
                <ListViewIcon size={13} />
                <span>Select</span>
              </button>
            )}
          </div>
        )}

        <div
          className={`track-table__header ${!showAlbumColumn ? 'is-compact-cols' : ''}`}
          role="row"
        >
          <div className="col-index" role="columnheader">
            {selectionMode ? (
              <button
                type="button"
                className={`track-select-box ${allSelected ? 'is-checked' : ''}`}
                onClick={toggleSelectAll}
                aria-label={allSelected ? 'Deselect all songs' : 'Select all songs'}
              >
                {allSelected && <span className="track-select-box__check" />}
              </button>
            ) : (
              '#'
            )}
          </div>
          <div className="col-title" role="columnheader">Title</div>
          {showAlbumColumn && (
            <div className="col-album" role="columnheader">
              {showPlayCount ? 'Plays' : 'Album'}
            </div>
          )}
          {showDateAdded && (
            <div className="col-date" role="columnheader">Date added</div>
          )}
          <div className="col-actions" role="columnheader" aria-label="Actions">
            <ClockIcon size={15} />
          </div>
        </div>

        <div className="track-table__body">
          {tracks.map((trk, index) => {
            const isCurrent = currentTrack?.id === trk.id;
            const liked = isTrackLiked(trk.id);
            const isSelected = selectedIds.has(trk.id);

            const handleActivate = () => {
              if (isCurrent) {
                togglePlayPause();
              } else {
                playTrack(trk.id, contextIds, contextLabel, contextPath);
              }
            };

            const handleRowClick = (e: React.MouseEvent<HTMLDivElement>) => {
              if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                toggleSelectTrack(trk, index, e.shiftKey);
              }
            };

            return (
              <SwipeToQueueRow
                key={`${trk.id}-${index}`}
                onQueue={() => addToQueue(trk.id)}
                onLongPress={() => {
                  if (selectionMode) {
                    toggleSelectTrack(trk, index, false);
                  } else {
                    setOptionsTrack(trk);
                  }
                }}
                disabled={selectionMode || optionsTrack?.id === trk.id}
              >
                <div
                  className={`track-row ${isCurrent ? 'is-current' : ''} ${
                    isSelected ? 'is-selected' : ''
                  } ${selectionMode ? 'is-select-mode' : ''} ${
                    !showAlbumColumn ? 'is-compact-cols' : ''
                  }`}
                  role="row"
                  aria-selected={selectionMode ? isSelected : undefined}
                  onClick={handleRowClick}
                  onDoubleClick={() => {
                    if (!selectionMode) handleActivate();
                  }}
                >
                  <div className="col-index" role="cell">
                    {selectionMode ? (
                      <span
                        className={`track-select-box ${isSelected ? 'is-checked' : ''}`}
                        aria-hidden="true"
                      >
                        {isSelected && <span className="track-select-box__check" />}
                      </span>
                    ) : (
                      <>
                        <span className="track-row__num">
                          {isCurrent ? (
                            <EqualizerBars playing={isPlaying} size={14} />
                          ) : (
                            index + 1
                          )}
                        </span>
                        <button
                          type="button"
                          className="track-row__play-btn"
                          onClick={(e) => {
                            if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                            handleActivate();
                          }}
                          aria-label={isCurrent && isPlaying ? `Pause ${trk.title}` : `Play ${trk.title}`}
                        >
                          {isCurrent && isPlaying ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
                        </button>
                      </>
                    )}
                  </div>

                  <div className="col-title" role="cell">
                    {showCover && (
                      <CoverArt
                        variant={trk.isLocalFile ? 'local' : 'default'}
                        imageUrl={trk.coverUrl}
                        color={trk.color}
                        secondaryColor={trk.secondaryColor}
                        seed={trk.rootMidi + trk.bpm}
                        size={40}
                        rounded="sm"
                        className="track-row__thumb"
                      />
                    )}
                    <div className="track-row__title-stack">
                      <button
                        type="button"
                        className={`track-row__title ${isCurrent ? 'text-accent' : ''}`}
                        onClick={(e) => {
                          if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                          handleActivate();
                        }}
                      >
                        {trk.title}
                      </button>
                      <div className="track-row__sub">
                        {isTrackDownloaded(trk.id) ? (
                          <span className="downloaded-badge" title="Downloaded for offline">
                            <DownloadIcon size={13} downloaded />
                          </span>
                        ) : isTrackDownloading(trk.id) ? (
                          <span className="downloaded-badge is-downloading" title="Downloading…">
                            <DownloadIcon size={13} />
                          </span>
                        ) : null}
                        {trk.explicit && (
                          <span className="explicit-badge" title="Explicit">
                            E
                          </span>
                        )}
                        <button
                          type="button"
                          className="inline-meta-link"
                          onClick={(e) => {
                            if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                            navigate(`/artist/${trk.artistId}`);
                          }}
                        >
                          {trk.artistName}
                        </button>
                        {trk.featuring && <span className="feat-text">, {trk.featuring}</span>}
                      </div>
                    </div>
                  </div>

                  {showAlbumColumn && (
                    <div className="col-album" role="cell">
                      {showPlayCount ? (
                        <span className="playcount-cell" data-testid="playcount">
                          {formatCompactNumber(trk.plays)}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="inline-meta-link"
                          onClick={(e) => {
                            if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) return;
                            navigate(
                              trk.albumTitle === 'Pi NAS Storage' || trk.albumTitle === 'Local Files'
                                ? '/collection/local-files'
                                : `/album/${trk.albumId}`,
                            );
                          }}
                        >
                          {trk.albumTitle}
                        </button>
                      )}
                    </div>
                  )}

                  {showDateAdded && (
                    <div className="col-date" role="cell">
                      {trk.addedAt}
                    </div>
                  )}

                  <div className="col-actions" role="cell">
                    {!selectionMode && (
                      <button
                        type="button"
                        className={`row-like-btn ${liked ? 'is-liked' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLikeTrack(trk.id);
                        }}
                        aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                        title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                      >
                        <LikedCheckIcon size={16} checked={liked} />
                      </button>
                    )}

                    <span className="track-row__duration">{formatDuration(trk.durationSec)}</span>

                    {!selectionMode && (
                      <button
                        type="button"
                        className="row-more-btn"
                        data-testid="context-menu-button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOptionsTrack(trk);
                        }}
                        aria-label={`More options for ${trk.title}`}
                        title="More options"
                      >
                        <MoreHorizontalIcon size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </SwipeToQueueRow>
            );
          })}
        </div>
      </div>

      {/* Floating Multi-Select Action Bar */}
      {selectionMode &&
        selectedTracks.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="selection-action-bar" role="region" aria-label="Selected songs actions">
            <div className="selection-action-bar__left">
              <button
                type="button"
                className="selection-action-bar__close"
                onClick={exitSelectionMode}
                aria-label="Cancel selection"
                title="Cancel selection (Esc)"
              >
                <CloseIcon size={16} />
              </button>
              <span className="selection-action-bar__count">
                {selectedTracks.length} {selectedTracks.length === 1 ? 'song' : 'songs'} selected
              </span>
            </div>

            <div className="selection-action-bar__right">
              <button
                type="button"
                className="selection-action-bar__ghost"
                onClick={() => {
                  addTracksToQueue(selectedTracks.map((t) => t.id));
                  exitSelectionMode();
                }}
                title="Add selected songs to queue"
              >
                <QueueIcon size={15} />
                <span>Queue</span>
              </button>

              <button
                type="button"
                className="selection-action-bar__primary"
                onClick={() => setMultiOptionsOpen(true)}
              >
                <MoreHorizontalIcon size={16} />
                <span>Options</span>
              </button>
            </div>
          </div>,
          document.body,
        )}

      <TrackOptionsSheet
        track={optionsTrack}
        tracks={multiOptionsOpen ? selectedTracks : undefined}
        onClose={() => {
          setOptionsTrack(null);
          setMultiOptionsOpen(false);
        }}
        removablePlaylistId={removablePlaylistId}
        onStartMultiSelect={tracks.length > 1 ? startMultiSelectWith : undefined}
        onActionComplete={multiOptionsOpen ? exitSelectionMode : undefined}
      />
    </>
  );
};
