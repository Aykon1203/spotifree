import React, { useState } from 'react';
import { CoverArt } from './CoverArt';
import {
  ClockIcon,
  CloseIcon,
  EqualizerBars,
  LikedCheckIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  QueueIcon,
} from './Icons';
import { formatCompactNumber, formatDuration, useSpotiFree } from '../state/store';
import { Track } from '../types';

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
    addToQueue,
    allPlaylists,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    createCustomPlaylist,
  } = useSpotiFree();

  const [openMenuTrackId, setOpenMenuTrackId] = useState<string | null>(null);
  const customPlaylists = allPlaylists.filter((p) => p.isCustom);
  const contextIds = tracks.map((t) => t.id);

  if (tracks.length === 0) {
    return (
      <div className="empty-tracklist" data-testid="no-items-label">
        <p>No tracks in this view yet.</p>
      </div>
    );
  }

  return (
    <div className="track-table" role="table" aria-label={`Tracks in ${contextLabel}`}>
      <div
        className={`track-table__header ${!showAlbumColumn ? 'is-compact-cols' : ''}`}
        role="row"
      >
        <div className="col-index" role="columnheader">#</div>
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
          const isCurrent = currentTrack.id === trk.id;
          const liked = isTrackLiked(trk.id);
          const menuOpen = openMenuTrackId === trk.id;

          const handleActivate = () => {
            if (isCurrent) {
              togglePlayPause();
            } else {
              playTrack(trk.id, contextIds, contextLabel, contextPath);
            }
          };

          return (
            <div
              key={`${trk.id}-${index}`}
              className={`track-row ${isCurrent ? 'is-current' : ''} ${
                !showAlbumColumn ? 'is-compact-cols' : ''
              }`}
              role="row"
              onDoubleClick={handleActivate}
            >
              <div className="col-index" role="cell">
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
                  onClick={handleActivate}
                  aria-label={isCurrent && isPlaying ? `Pause ${trk.title}` : `Play ${trk.title}`}
                >
                  {isCurrent && isPlaying ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
                </button>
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
                    onClick={handleActivate}
                  >
                    {trk.title}
                  </button>
                  <div className="track-row__sub">
                    {trk.explicit && (
                      <span className="explicit-badge" title="Explicit">
                        E
                      </span>
                    )}
                    <button
                      type="button"
                      className="inline-meta-link"
                      onClick={() => navigate(`/artist/${trk.artistId}`)}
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
                      onClick={() =>
                        navigate(trk.isLocalFile ? '/collection/local-files' : `/album/${trk.albumId}`)
                      }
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
                <button
                  type="button"
                  className={`row-like-btn ${liked ? 'is-liked' : ''}`}
                  onClick={() => toggleLikeTrack(trk.id)}
                  aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                >
                  <LikedCheckIcon size={16} checked={liked} />
                </button>

                <span className="track-row__duration">{formatDuration(trk.durationSec)}</span>

                <div className="popover-anchor">
                  <button
                    type="button"
                    className="row-more-btn"
                    data-testid="context-menu-button"
                    onClick={() => setOpenMenuTrackId(menuOpen ? null : trk.id)}
                    aria-label={`More options for ${trk.title}`}
                    title="More options"
                  >
                    <MoreHorizontalIcon size={16} />
                  </button>

                  {menuOpen && (
                    <div className="track-context-menu" role="menu">
                      <button
                        type="button"
                        className="context-menu-item"
                        onClick={() => {
                          addToQueue(trk.id);
                          setOpenMenuTrackId(null);
                        }}
                      >
                        <QueueIcon size={14} />
                        <span>Add to queue</span>
                      </button>

                      <button
                        type="button"
                        className="context-menu-item"
                        onClick={() => {
                          toggleLikeTrack(trk.id);
                          setOpenMenuTrackId(null);
                        }}
                      >
                        <LikedCheckIcon size={14} checked={liked} />
                        <span>{liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}</span>
                      </button>

                      <div className="context-menu-divider" />
                      <div className="context-menu-label">Add to playlist</div>

                      <button
                        type="button"
                        className="context-menu-item"
                        onClick={() => {
                          createCustomPlaylist(trk.id);
                          setOpenMenuTrackId(null);
                        }}
                      >
                        <PlusIcon size={13} />
                        <span>New playlist with track</span>
                      </button>

                      {customPlaylists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          className="context-menu-item"
                          data-testid="add-to-playlist-button"
                          onClick={() => {
                            addTrackToPlaylist(pl.id, trk.id);
                            setOpenMenuTrackId(null);
                          }}
                        >
                          <span>+ {pl.title}</span>
                        </button>
                      ))}

                      {removablePlaylistId && (
                        <>
                          <div className="context-menu-divider" />
                          <button
                            type="button"
                            className="context-menu-item context-menu-item--danger"
                            onClick={() => {
                              removeTrackFromPlaylist(removablePlaylistId, trk.id);
                              setOpenMenuTrackId(null);
                            }}
                          >
                            <CloseIcon size={13} />
                            <span>Remove from this playlist</span>
                          </button>
                        </>
                      )}

                      <div className="context-menu-divider" />
                      <button
                        type="button"
                        className="context-menu-item"
                        onClick={() => {
                          navigate(`/artist/${trk.artistId}`);
                          setOpenMenuTrackId(null);
                        }}
                      >
                        <span>Go to artist</span>
                      </button>
                      {!trk.isLocalFile && (
                        <button
                          type="button"
                          className="context-menu-item"
                          onClick={() => {
                            navigate(`/album/${trk.albumId}`);
                            setOpenMenuTrackId(null);
                          }}
                        >
                          <span>Go to album</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
