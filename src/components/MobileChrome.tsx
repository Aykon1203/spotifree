import React, { useRef, useState } from 'react';
import { CoverArt } from './CoverArt';
import {
  ChevronLeftIcon,
  CloseIcon,
  DevicesIcon,
  EqualizerBars,
  FolderIcon,
  HomeIcon,
  LibraryIcon,
  LikedCheckIcon,
  LyricsMicIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  QueueIcon,
  RepeatIcon,
  SearchIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from './Icons';
import { formatDuration, useSpotiFree } from '../state/store';

export const MobileChrome: React.FC = () => {
  const {
    currentPath,
    navigate,
    currentTrack,
    isPlaying,
    progressSec,
    shuffle,
    repeatMode,
    contextLabel,
    contextPath,
    togglePlayPause,
    skipNext,
    skipPrevious,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
    isTrackLiked,
    toggleLikeTrack,
    importLocalFiles,
    mobilePlayerOpen,
    setMobilePlayerOpen,
    isStandalonePwa,
    triggerPwaInstall,
    userQueue,
    upcomingContextIds,
    getTrack,
    playTrack,
    removeFromQueue,
    clearQueue,
    activeDevice,
  } = useSpotiFree();

  const [showQueueInSheet, setShowQueueInSheet] = useState(false);
  const mobileFileRef = useRef<HTMLInputElement | null>(null);

  const liked = isTrackLiked(currentTrack.id);
  const progressPct =
    currentTrack.durationSec > 0
      ? Math.min(100, Math.max(0, (progressSec / currentTrack.durationSec) * 100))
      : 0;

  const isHome = currentPath === '/';
  const isSearch = currentPath.startsWith('/search') || currentPath.startsWith('/genre/');
  const isLibrary =
    currentPath === '/library' ||
    currentPath.startsWith('/collection/') ||
    currentPath.startsWith('/playlist/');

  return (
    <>
      <input
        ref={mobileFileRef}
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

      {/* Floating Spotify Mobile Mini-Player Pill */}
      <div
        className="mobile-mini-player"
        style={{
          background: `linear-gradient(90deg, ${currentTrack.color}dd 0%, #202020f2 100%)`,
        }}
        onClick={() => setMobilePlayerOpen(true)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') setMobilePlayerOpen(true);
        }}
      >
        <CoverArt
          variant={currentTrack.isLocalFile ? 'local' : 'default'}
          imageUrl={currentTrack.coverUrl}
          color={currentTrack.color}
          secondaryColor={currentTrack.secondaryColor}
          seed={currentTrack.rootMidi + currentTrack.bpm}
          size={40}
          rounded="sm"
        />
        <div className="mobile-mini-player__meta">
          <span className="mobile-mini-player__title">{currentTrack.title}</span>
          <span className="mobile-mini-player__artist">{currentTrack.artistName}</span>
        </div>

        <button
          type="button"
          className={`mobile-mini-player__btn ${liked ? 'text-accent' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleLikeTrack(currentTrack.id);
          }}
          aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
        >
          <LikedCheckIcon size={20} checked={liked} />
        </button>

        <button
          type="button"
          className="mobile-mini-player__btn"
          onClick={(e) => {
            e.stopPropagation();
            togglePlayPause();
          }}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
        </button>

        <div className="mobile-mini-player__progress">
          <div
            className="mobile-mini-player__progress-fill"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Spotify Mobile Bottom Tab Bar */}
      <nav className="mobile-tab-bar" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-tab-btn ${isHome ? 'is-active' : ''}`}
          onClick={() => navigate('/')}
        >
          <HomeIcon size={23} active={isHome} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`mobile-tab-btn ${isSearch ? 'is-active' : ''}`}
          onClick={() => navigate('/search')}
        >
          <SearchIcon size={23} />
          <span>Search</span>
        </button>

        <button
          type="button"
          className={`mobile-tab-btn ${isLibrary ? 'is-active' : ''}`}
          onClick={() => navigate('/library')}
        >
          <LibraryIcon size={23} />
          <span>Your Library</span>
        </button>

        <button
          type="button"
          className="mobile-tab-btn"
          onClick={() => mobileFileRef.current?.click()}
        >
          <FolderIcon size={22} />
          <span>Import</span>
        </button>

        {!isStandalonePwa && (
          <button
            type="button"
            className="mobile-tab-btn mobile-tab-btn--accent"
            onClick={() => void triggerPwaInstall()}
          >
            <PlusIcon size={21} />
            <span>Get App</span>
          </button>
        )}
      </nav>

      {/* Full-Screen Mobile Now Playing Sheet */}
      {mobilePlayerOpen && (
        <div
          className="mobile-np-sheet"
          style={{
            background: `linear-gradient(180deg, ${currentTrack.color} 0%, ${currentTrack.secondaryColor} 58%, #121212 100%)`,
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Now Playing"
        >
          <div className="mobile-np-sheet__header">
            <button
              type="button"
              className="mobile-np-sheet__down"
              onClick={() => {
                setShowQueueInSheet(false);
                setMobilePlayerOpen(false);
              }}
              aria-label="Minimize player"
            >
              <span className="rotate-down">
                <ChevronLeftIcon size={20} />
              </span>
            </button>

            <button
              type="button"
              className="mobile-np-sheet__context"
              onClick={() => {
                setMobilePlayerOpen(false);
                navigate(contextPath);
              }}
            >
              <small>PLAYING FROM</small>
              <strong>{contextLabel}</strong>
            </button>

            <button
              type="button"
              className={`mobile-np-sheet__icon ${showQueueInSheet ? 'text-accent' : ''}`}
              onClick={() => setShowQueueInSheet((v) => !v)}
              aria-label="Toggle Queue"
            >
              <QueueIcon size={20} />
            </button>
          </div>

          {showQueueInSheet ? (
            <div className="mobile-np-sheet__queue">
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
                      Clear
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
                        >
                          <CloseIcon size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="queue-section">
                <h4 className="queue-section__title">Next from: {contextLabel}</h4>
                {upcomingContextIds.map((tid) => {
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
                })}
              </div>
            </div>
          ) : (
            <>
              <div className="mobile-np-sheet__art">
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

              <div className="mobile-np-sheet__meta-row">
                <div className="mobile-np-sheet__titles">
                  <h2>{currentTrack.title}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setMobilePlayerOpen(false);
                      navigate(`/artist/${currentTrack.artistId}`);
                    }}
                  >
                    {currentTrack.artistName}
                    {currentTrack.featuring ? `, ${currentTrack.featuring}` : ''}
                  </button>
                </div>
                <button
                  type="button"
                  className={`mobile-np-sheet__like ${liked ? 'text-accent' : ''}`}
                  onClick={() => toggleLikeTrack(currentTrack.id)}
                  aria-label="Toggle Liked Song"
                >
                  <LikedCheckIcon size={26} checked={liked} />
                </button>
              </div>
            </>
          )}

          <div className="mobile-np-sheet__scrubber">
            <div className="encore-slider">
              <div className="encore-slider__track">
                <div
                  className="encore-slider__fill"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={currentTrack.durationSec}
                step={0.25}
                value={Math.min(progressSec, currentTrack.durationSec)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="encore-slider__input"
                aria-label="Seek track"
              />
            </div>
            <div className="mobile-np-sheet__times">
              <span>{formatDuration(progressSec)}</span>
              <span>{formatDuration(currentTrack.durationSec)}</span>
            </div>
          </div>

          <div className="mobile-np-sheet__controls">
            <button
              type="button"
              className={`npb-icon-btn ${shuffle ? 'is-active has-dot' : ''}`}
              onClick={toggleShuffle}
              aria-label="Shuffle"
            >
              <ShuffleIcon size={22} />
            </button>

            <button
              type="button"
              className="mobile-np-sheet__skip"
              onClick={skipPrevious}
              aria-label="Previous"
            >
              <SkipBackIcon size={26} />
            </button>

            <button
              type="button"
              className="mobile-np-sheet__play"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
            </button>

            <button
              type="button"
              className="mobile-np-sheet__skip"
              onClick={skipNext}
              aria-label="Next"
            >
              <SkipForwardIcon size={26} />
            </button>

            <button
              type="button"
              className={`npb-icon-btn ${repeatMode !== 'off' ? 'is-active has-dot' : ''}`}
              onClick={cycleRepeatMode}
              aria-label="Repeat"
            >
              <RepeatIcon size={22} one={repeatMode === 'track'} />
            </button>
          </div>

          <div className="mobile-np-sheet__bottom">
            <span className="mobile-np-sheet__device">
              <DevicesIcon size={15} className="text-accent" />
              <span>{activeDevice.split('(')[0].trim()}</span>
            </span>

            <button
              type="button"
              className="pill-action-btn"
              onClick={() => {
                setMobilePlayerOpen(false);
                navigate('/lyrics');
              }}
            >
              <LyricsMicIcon size={14} />
              <span>Lyrics</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
