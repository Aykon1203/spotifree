import React from 'react';
import { CoverArt } from './CoverArt';
import {
  CloseIcon,
  EqualizerBars,
  LikedCheckIcon,
  PlayIcon,
  VerifiedBadgeIcon,
} from './Icons';
import { FRIEND_ACTIVITY } from '../data/catalog';
import { formatCompactNumber, useSpotiFree } from '../state/store';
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

  const artist = getArtist(currentTrack.artistId);
  const isFollowing = artist ? followedArtistIds.includes(artist.id) : false;
  const liked = isTrackLiked(currentTrack.id);

  const nextTrackId = userQueue[0] || upcomingContextIds[0];
  const nextTrack = nextTrackId ? getTrack(nextTrackId) : undefined;

  const tabs: { id: RightPanelTab; label: string }[] = [
    { id: 'npv', label: 'Now Playing' },
    { id: 'queue', label: userQueue.length > 0 ? `Queue (${userQueue.length})` : 'Queue' },
    { id: 'friends', label: 'Friends' },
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
        {rightSidebarTab === 'npv' && (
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
              <span className="spec-pill">{currentTrack.bpm} BPM</span>
              <span className="spec-pill">{currentTrack.genre}</span>
              <span className="spec-pill">
                {currentTrack.isLocalFile ? 'Local Audio' : 'Web Audio Synth'}
              </span>
            </div>

            {artist && (
              <div className="npv-card" data-testid="author-about-card">
                <div
                  className="npv-artist-banner"
                  style={{
                    background: `linear-gradient(160deg, ${artist.color}, ${artist.secondaryColor})`,
                  }}
                  onClick={() => navigate(`/artist/${artist.id}`)}
                >
                  <span className="npv-card__eyebrow">About the artist</span>
                  {artist.verified && (
                    <span className="npv-verified-chip">
                      <VerifiedBadgeIcon size={16} /> Verified Artist
                    </span>
                  )}
                </div>
                <div className="npv-card__body">
                  <button
                    type="button"
                    className="npv-artist-name"
                    onClick={() => navigate(`/artist/${artist.id}`)}
                  >
                    {artist.name}
                  </button>
                  <div className="npv-listeners-row">
                    <span>{formatCompactNumber(artist.monthlyListeners)} monthly listeners</span>
                    <button
                      type="button"
                      className={`follow-outline-btn ${isFollowing ? 'is-following' : ''}`}
                      onClick={() => toggleFollowArtist(artist.id)}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  </div>
                  <p className="npv-bio">{artist.bio}</p>
                </div>
              </div>
            )}

            <div className="npv-card">
              <div className="npv-card__body">
                <div className="npv-card__header-row">
                  <h4>Credits</h4>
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
                    <div className="credits-row__role">Main Artist, Producer, Synth Programming</div>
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
                {currentTrack.featuring && (
                  <div className="credits-row">
                    <div>
                      <div className="credits-row__name">{currentTrack.featuring}</div>
                      <div className="credits-row__role">Featured Artist</div>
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
        )}

        {rightSidebarTab === 'queue' && (
          <div className="queue-panel">
            <div className="queue-section">
              <h4 className="queue-section__title">Now playing</h4>
              <div className="queue-row is-current">
                <CoverArt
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

        {rightSidebarTab === 'friends' && (
          <div className="friends-panel">
            <p className="friends-panel__intro">
              See what your friends are playing right now. Click any track to listen along.
            </p>
            {FRIEND_ACTIVITY.map((item) => {
              const trk = getTrack(item.trackId);
              if (!trk) return null;
              return (
                <div
                  key={item.id}
                  className="friend-row"
                  data-testid="new-listening-activity-row"
                >
                  <div
                    className="friend-avatar"
                    style={{ backgroundColor: item.avatarColor }}
                  >
                    {item.initials}
                  </div>
                  <div className="friend-row__body">
                    <div className="friend-row__top">
                      <span className="friend-row__name">{item.friendName}</span>
                      <span
                        className="friend-row__time"
                        data-testid="new-listening-activity-timestamp"
                      >
                        {item.timeAgo === 'Now' ? <EqualizerBars playing size={11} /> : item.timeAgo}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="friend-row__track"
                      onClick={() => playTrack(trk.id, [trk.id], item.contextName, item.contextPath)}
                    >
                      <PlayIcon size={10} />
                      <span>
                        {trk.title} • {trk.artistName}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="friend-row__context"
                      onClick={() => navigate(item.contextPath)}
                    >
                      ♫ {item.contextName}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
