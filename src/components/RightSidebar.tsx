import React from 'react';
import { CoverArt } from './CoverArt';
import {
  CloseIcon,
  EqualizerBars,
  LikedCheckIcon,
  LyricsMicIcon,
} from './Icons';
import { useSpotiFree } from '../state/store';
import { RightPanelTab } from '../types';

export const RightSidebar: React.FC = () => {
  const {
    rightSidebarOpen,
    setRightSidebarOpen,
    rightSidebarTab,
    setRightSidebarTab,
    currentTrack,
    isPlaying,
    contextLabel,
    contextPath,
    navigate,
    allTracks,
    nasStatus,
    getArtist,
    getTrack,
    isTrackLiked,
    toggleLikeTrack,
    followedArtistIds,
    toggleFollowArtist,
    userQueue,
    upcomingContextIds,
    removeFromQueue,
    clearQueue,
    playTrack,
  } = useSpotiFree();

  if (!rightSidebarOpen) return null;

  const artist = currentTrack ? getArtist(currentTrack.artistId) : undefined;
  const isFollowing = artist ? followedArtistIds.includes(artist.id) : false;
  const liked = currentTrack ? isTrackLiked(currentTrack.id) : false;
  const artistSongCount = artist
    ? allTracks.filter((t) => t.artistId === artist.id).length
    : 0;

  const nextTrackId = userQueue[0] || upcomingContextIds[0];
  const nextTrack = nextTrackId ? getTrack(nextTrackId) : undefined;

  const tabs: { id: RightPanelTab; label: string }[] = [
    { id: 'npv', label: 'Now Playing' },
    { id: 'queue', label: userQueue.length > 0 ? `Queue (${userQueue.length})` : 'Queue' },
  ];

  return (
    <aside className="right-sidebar" data-testid="NPV_Panel_OpenDiv" aria-label="Side panel">
      <div className="right-sidebar__header">
        <div className="right-sidebar__tabs" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`right-tab-btn ${rightSidebarTab === tab.id ? 'is-active' : ''}`}
              onClick={() => setRightSidebarTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-ghost-btn icon-ghost-btn--sm"
          data-testid="PanelHeader_CloseButton"
          onClick={() => setRightSidebarOpen(false)}
          aria-label="Close side panel"
          title="Close panel"
        >
          <CloseIcon size={15} />
        </button>
      </div>

      <div className="right-sidebar__scroll">
        {!currentTrack ? (
          <div className="npv-content">
            <div className="npv-card">
              <div className="npv-card__body">
                <h4>Nothing playing yet</h4>
                <p className="muted-note">
                  Upload songs to your Pi NAS or import local audio files to start listening.
                </p>
              </div>
            </div>
          </div>
        ) : rightSidebarTab === 'npv' ? (
          <div className="npv-content">
            <button
              type="button"
              className="npv-context-link"
              onClick={() => navigate(contextPath)}
            >
              {contextLabel}
            </button>

            <div className="npv-cover-box">
              <CoverArt
                variant={currentTrack.isLocalFile ? 'local' : 'default'}
                imageUrl={currentTrack.coverUrl}
                color={currentTrack.color}
                secondaryColor={currentTrack.secondaryColor}
                seed={currentTrack.rootMidi + currentTrack.bpm}
                title={currentTrack.albumTitle}
                subtitle={currentTrack.artistName}
                rounded="md"
              />
            </div>

            <div className="npv-title-row">
              <div className="npv-title-meta">
                <button
                  type="button"
                  className="npv-track-title"
                  onClick={() => navigate(`/album/${currentTrack.albumId}`)}
                >
                  {currentTrack.title}
                </button>
                <button
                  type="button"
                  className="npv-track-artist"
                  onClick={() => navigate(`/artist/${currentTrack.artistId}`)}
                >
                  {currentTrack.artistName}
                  {currentTrack.featuring ? `, ${currentTrack.featuring}` : ''}
                </button>
              </div>
              <button
                type="button"
                className={`npb-like-btn ${liked ? 'is-liked' : ''}`}
                onClick={() => toggleLikeTrack(currentTrack.id)}
                aria-label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
              >
                <LikedCheckIcon size={18} checked={liked} />
              </button>
            </div>

            <div className="npv-audio-specs">
              <span className="spec-pill">
                {nasStatus?.enabled ? 'Pi NAS' : 'Local Audio'}
              </span>
              {currentTrack.genre && currentTrack.genre !== 'Local Audio' && (
                <span className="spec-pill">{currentTrack.genre}</span>
              )}
              <button
                type="button"
                className="pill-action-btn"
                onClick={() => navigate('/lyrics')}
              >
                <LyricsMicIcon size={13} />
                <span>Lyrics</span>
              </button>
            </div>

            <div className="npv-card">
              <div className="npv-card__body">
                <div className="npv-card__header-row">
                  <h4>Track details</h4>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => navigate(`/artist/${currentTrack.artistId}`)}
                  >
                    Show artist
                  </button>
                </div>
                <div className="credits-row" data-testid="credits-artist-row">
                  <div>
                    <div className="credits-row__name">{currentTrack.artistName}</div>
                    <div className="credits-row__role">
                      {artistSongCount} {artistSongCount === 1 ? 'song' : 'songs'} in your library
                    </div>
                  </div>
                  {artist && (
                    <button
                      type="button"
                      className={`follow-outline-btn ${isFollowing ? 'is-following' : ''}`}
                      onClick={() => toggleFollowArtist(artist.id)}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>
                {currentTrack.albumTitle && (
                  <div className="credits-row">
                    <div>
                      <div className="credits-row__name">{currentTrack.albumTitle}</div>
                      <div className="credits-row__role">Album / Folder</div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {nextTrack && (
              <div className="npv-card">
                <div className="npv-card__body">
                  <div className="npv-card__header-row">
                    <h4>Next in queue</h4>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => setRightSidebarTab('queue')}
                    >
                      Open queue
                    </button>
                  </div>
                  <button
                    type="button"
                    className="queue-mini-row"
                    onClick={() => playTrack(nextTrack.id)}
                  >
                    <CoverArt
                      variant={nextTrack.isLocalFile ? 'local' : 'default'}
                      imageUrl={nextTrack.coverUrl}
                      color={nextTrack.color}
                      secondaryColor={nextTrack.secondaryColor}
                      seed={nextTrack.bpm}
                      size={44}
                      rounded="sm"
                    />
                    <div className="queue-mini-row__meta">
                      <span className="queue-mini-row__title">{nextTrack.title}</span>
                      <span className="queue-mini-row__artist">{nextTrack.artistName}</span>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="queue-panel">
            <div className="queue-section">
              <h4 className="queue-section__title">Now playing</h4>
              <div className="queue-row is-current">
                <CoverArt
                  variant={currentTrack.isLocalFile ? 'local' : 'default'}
                  imageUrl={currentTrack.coverUrl}
                  color={currentTrack.color}
                  secondaryColor={currentTrack.secondaryColor}
                  seed={currentTrack.bpm}
                  size={44}
                  rounded="sm"
                />
                <div className="queue-row__meta">
                  <span className="queue-row__title text-accent">{currentTrack.title}</span>
                  <span className="queue-row__artist">{currentTrack.artistName}</span>
                </div>
                <EqualizerBars playing={isPlaying} />
              </div>
            </div>

            {userQueue.length > 0 && (
              <div className="queue-section">
                <div className="queue-section__header">
                  <h4 className="queue-section__title">Next in queue</h4>
                  <button type="button" className="text-link-btn" onClick={clearQueue}>
                    Clear queue
                  </button>
                </div>
                {userQueue.map((tid, idx) => {
                  const trk = getTrack(tid);
                  if (!trk) return null;
                  return (
                    <div key={`${tid}-${idx}`} className="queue-row">
                      <button
                        type="button"
                        className="queue-row__play-area"
                        onClick={() => {
                          removeFromQueue(idx);
                          playTrack(trk.id);
                        }}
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
                        <div className="queue-row__meta">
                          <span className="queue-row__title">{trk.title}</span>
                          <span className="queue-row__artist">{trk.artistName}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        className="icon-ghost-btn icon-ghost-btn--sm"
                        onClick={() => removeFromQueue(idx)}
                        aria-label="Remove from queue"
                        title="Remove from queue"
                      >
                        <CloseIcon size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="queue-section">
              <h4 className="queue-section__title">Next from: {contextLabel}</h4>
              {upcomingContextIds.length === 0 ? (
                <p className="muted-note">End of current playback context.</p>
              ) : (
                upcomingContextIds.map((tid) => {
                  const trk = getTrack(tid);
                  if (!trk) return null;
                  return (
                    <div key={tid} className="queue-row">
                      <button
                        type="button"
                        className="queue-row__play-area"
                        onClick={() => playTrack(trk.id)}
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
                        <div className="queue-row__meta">
                          <span className="queue-row__title">{trk.title}</span>
                          <span className="queue-row__artist">{trk.artistName}</span>
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
