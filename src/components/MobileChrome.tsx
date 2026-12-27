import React, { useRef, useState } from 'react';
import { CoverArt } from './CoverArt';
import {
  ChevronLeftIcon,
  DevicesIcon,
  EqualizerBars,
  FolderIcon,
  HomeIcon,
  LibraryIcon,
  LikedCheckIcon,
  LyricsMicIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  QueueIcon,
  RepeatIcon,
  SearchIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VolumeIcon,
} from './Icons';
import { formatDuration, useSpotiFree } from '../state/store';
import { ReorderableQueueList } from './ReorderableQueueList';
import { TrackOptionsSheet } from './TrackOptionsSheet';
import { isNativeAndroidApp, openNativeServerSettings } from '../native/androidBridge';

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
    effectiveVolume,
    setVolume,
    toggleMute,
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
    reorderQueue,
    removeFromQueue,
    clearQueue,
    devices,
    activeDeviceId,
    activeDevice,
    devicesRefreshing,
    transferringDeviceId,
    refreshDevices,
    transferPlayback,
  } = useSpotiFree();

  const [showQueueInSheet, setShowQueueInSheet] = useState(false);
  const [showDevicesInSheet, setShowDevicesInSheet] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const mobileFileRef = useRef<HTMLInputElement | null>(null);

  const liked = currentTrack ? isTrackLiked(currentTrack.id) : false;
  const durationSec = currentTrack?.durationSec ?? 0;
  const progressPct =
    durationSec > 0 ? Math.min(100, Math.max(0, (progressSec / durationSec) * 100)) : 0;

  const isHome = currentPath === '/';
  const isSearch = currentPath.startsWith('/search');
  const isLibrary =
    currentPath === '/library' ||
    currentPath.startsWith('/collection/') ||
    currentPath.startsWith('/playlist/');

  return (
    <>
      <input
        ref={mobileFileRef}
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

      {/* Floating Spotify Mobile Mini-Player Pill */}
      {currentTrack && (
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
      )}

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
      {mobilePlayerOpen && currentTrack && (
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
                setShowDevicesInSheet(false);
                setOptionsMenuOpen(false);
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
                setOptionsMenuOpen(false);
                setShowQueueInSheet(false);
                navigate(contextPath);
              }}
            >
              <small>PLAYING FROM</small>
              <strong>{contextLabel}</strong>
            </button>

            <button
              type="button"
              className={`mobile-np-sheet__icon ${optionsMenuOpen ? 'text-accent' : ''}`}
              onClick={() => setOptionsMenuOpen(true)}
              aria-label="Track options"
              title="More options"
            >
              <MoreHorizontalIcon size={20} />
            </button>
          </div>

          {showDevicesInSheet ? (
            <div className="mobile-np-sheet__queue">
              <div className="queue-section">
                <div className="queue-section__header">
                  <h4 className="queue-section__title">Choose Device</h4>
                  <button
                    type="button"
                    className="text-link-btn"
                    disabled={devicesRefreshing}
                    onClick={() => void refreshDevices(true)}
                  >
                    {devicesRefreshing ? 'Scanning…' : 'Scan'}
                  </button>
                </div>
                <div className="mobile-device-picker">
                  {devices.map((dev) => {
                    const selected = dev.id === activeDeviceId;
                    const busy = transferringDeviceId === dev.id;
                    return (
                      <button
                        key={dev.id}
                        type="button"
                        className={`device-option ${selected ? 'is-selected' : ''} ${
                          !dev.available ? 'is-unavailable' : ''
                        }`}
                        disabled={!dev.available || Boolean(transferringDeviceId)}
                        onClick={() => {
                          void transferPlayback(dev.id);
                          setShowDevicesInSheet(false);
                        }}
                      >
                        <DevicesIcon size={16} />
                        <span className="device-option__name">
                          {busy ? `Connecting to ${dev.name}…` : dev.name}
                        </span>
                        <span className="device-option__badge">
                          {!dev.available
                            ? 'Offline'
                            : dev.type === 'sonos'
                              ? 'Sonos'
                              : dev.type === 'cast'
                                ? 'Cast'
                                : 'Local'}
                        </span>
                      </button>
                    );
                  })}
                  {devices.length === 1 && (
                    <p className="device-popover__empty">
                      No Sonos or Cast speakers found yet. Tap Scan to search your Wi-Fi.
                    </p>
                  )}
                  {isNativeAndroidApp() && (
                    <button
                      type="button"
                      className="device-option"
                      onClick={() => openNativeServerSettings()}
                    >
                      <span className="device-option__name">Change SpotiFree Server URL</span>
                      <span className="device-option__badge">Server</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : showQueueInSheet ? (
            <div className="mobile-np-sheet__queue">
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
                      Clear
                    </button>
                  </div>
                  <ReorderableQueueList
                    trackIds={userQueue}
                    getTrack={getTrack}
                    onPlayQueued={(trackId, idx) => {
                      removeFromQueue(idx);
                      playTrack(trackId);
                    }}
                    onRemove={removeFromQueue}
                    onReorder={reorderQueue}
                  />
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
                      setShowQueueInSheet(false);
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
                max={durationSec || 1}
                step={0.25}
                value={Math.min(progressSec, durationSec)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="encore-slider__input"
                aria-label="Seek track"
              />
            </div>
            <div className="mobile-np-sheet__times">
              <span>{formatDuration(progressSec)}</span>
              <span>{formatDuration(durationSec)}</span>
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

          {activeDeviceId !== 'local' && (
            <div className="mobile-np-sheet__remote-volume" aria-label={`${activeDevice} volume`}>
              <div className="mobile-np-sheet__remote-label">
                <DevicesIcon size={13} className="text-accent" />
                <span>{activeDevice}</span>
                <span className="mobile-np-sheet__remote-pct">
                  {Math.round(effectiveVolume * 100)}%
                </span>
              </div>
              <div className="mobile-np-sheet__volume-row">
                <button
                  type="button"
                  className="mobile-np-sheet__vol-btn"
                  onClick={toggleMute}
                  aria-label={effectiveVolume === 0 ? 'Unmute speaker' : 'Mute speaker'}
                >
                  <VolumeIcon size={17} level={effectiveVolume} />
                </button>
                <button
                  type="button"
                  className="mobile-np-sheet__vol-step"
                  onClick={() => setVolume(Math.max(0, Math.round((effectiveVolume - 0.05) * 100) / 100))}
                  aria-label="Volume down"
                >
                  −
                </button>
                <div className="encore-slider">
                  <div className="encore-slider__track">
                    <div
                      className="encore-slider__fill"
                      style={{ width: `${effectiveVolume * 100}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={effectiveVolume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="encore-slider__input"
                    aria-label={`${activeDevice} volume`}
                  />
                </div>
                <button
                  type="button"
                  className="mobile-np-sheet__vol-step"
                  onClick={() => setVolume(Math.min(1, Math.round((effectiveVolume + 0.05) * 100) / 100))}
                  aria-label="Volume up"
                >
                  +
                </button>
              </div>
            </div>
          )}

          <div className="mobile-np-sheet__bottom">
            <button
              type="button"
              className="mobile-np-sheet__icon"
              onClick={() => {
                setOptionsMenuOpen(false);
                setShowQueueInSheet(false);
                setShowDevicesInSheet(false);
                navigate('/lyrics');
              }}
              aria-label="Lyrics"
              title="Lyrics"
            >
              <LyricsMicIcon size={20} />
            </button>

            <button
              type="button"
              className={`mobile-np-sheet__icon ${
                activeDeviceId !== 'local' || showDevicesInSheet ? 'text-accent' : ''
              }`}
              onClick={() => {
                setOptionsMenuOpen(false);
                setShowQueueInSheet(false);
                const next = !showDevicesInSheet;
                setShowDevicesInSheet(next);
                if (next) void refreshDevices(false);
              }}
              aria-label={`Choose Device (${activeDevice})`}
              title={`Choose Device (${activeDevice})`}
            >
              <DevicesIcon size={20} />
            </button>

            <button
              type="button"
              className={`mobile-np-sheet__icon ${showQueueInSheet ? 'text-accent' : ''}`}
              onClick={() => {
                setOptionsMenuOpen(false);
                setShowDevicesInSheet(false);
                setShowQueueInSheet((v) => !v);
              }}
              aria-label="Toggle Queue"
              title="Queue"
            >
              <QueueIcon size={20} />
            </button>
          </div>
        </div>
      )}
      <TrackOptionsSheet
        track={optionsMenuOpen && currentTrack ? currentTrack : null}
        onClose={() => setOptionsMenuOpen(false)}
        onNavigateAway={() => {
          setShowQueueInSheet(false);
        }}
      />
    </>
  );
};
