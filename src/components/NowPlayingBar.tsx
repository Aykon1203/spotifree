import React, { useEffect, useRef, useState } from 'react';
import { CoverArt } from './CoverArt';
import {
  DevicesIcon,
  FullscreenIcon,
  LikedCheckIcon,
  LyricsMicIcon,
  NowPlayingViewIcon,
  PauseIcon,
  PlayIcon,
  QueueIcon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VolumeIcon,
} from './Icons';
import { formatDuration, useSpotiFree } from '../state/store';

function deviceTypeLabel(type: 'local' | 'sonos' | 'cast'): string {
  if (type === 'sonos') return 'Sonos';
  if (type === 'cast') return 'Cast';
  return 'Local';
}

export const NowPlayingBar: React.FC = () => {
  const {
    currentPath,
    navigate,
    currentTrack,
    isPlaying,
    progressSec,
    volume,
    effectiveVolume,
    shuffle,
    repeatMode,
    togglePlayPause,
    skipNext,
    skipPrevious,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
    isTrackLiked,
    toggleLikeTrack,
    rightSidebarOpen,
    rightSidebarTab,
    openRightPanel,
    devices,
    activeDeviceId,
    activeDevice,
    devicesRefreshing,
    transferringDeviceId,
    refreshDevices,
    transferPlayback,
    nasStatus,
    sampleSpectrum,
  } = useSpotiFree();

  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Real-time Web Audio spectrum mini visualizer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bins = new Uint8Array(new ArrayBuffer(32));
    let rafId = 0;

    const draw = () => {
      const hasSignal = sampleSpectrum(bins);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const barCount = 10;
      const gap = 2;
      const barWidth = (canvas.width - gap * (barCount - 1)) / barCount;

      for (let i = 0; i < barCount; i++) {
        const raw = hasSignal
          ? bins[i + 1] / 255
          : isPlaying
            ? 0.25 + 0.2 * Math.sin(Date.now() / 160 + i)
            : 0.12;
        const h = Math.max(2, Math.round(raw * canvas.height));
        const x = i * (barWidth + gap);
        const y = canvas.height - h;
        ctx.fillStyle = isPlaying ? '#1ed760' : '#535353';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, 1.5);
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, sampleSpectrum]);

  const durationSec = currentTrack?.durationSec ?? 0;
  const progressPct =
    durationSec > 0 ? Math.min(100, Math.max(0, (progressSec / durationSec) * 100)) : 0;

  const liked = currentTrack ? isTrackLiked(currentTrack.id) : false;
  const isLyricsActive = currentPath === '/lyrics';
  const isNpvActive = rightSidebarOpen && rightSidebarTab === 'npv';
  const isQueueActive = rightSidebarOpen && rightSidebarTab === 'queue';

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <footer className="now-playing-bar" data-testid="now-playing-bar">
      {/* Left: Track artwork, title/artist, Like toggle */}
      <div className="npb-left" data-testid="now-playing-widget">
        {currentTrack ? (
          <>
            <button
              type="button"
              className="npb-cover-btn"
              data-testid="cover-art-button"
              onClick={() => openRightPanel('npv')}
              title="Toggle Now Playing View"
            >
              <CoverArt
                variant={currentTrack.isLocalFile ? 'local' : 'default'}
                imageUrl={currentTrack.coverUrl}
                color={currentTrack.color}
                secondaryColor={currentTrack.secondaryColor}
                seed={currentTrack.rootMidi + currentTrack.bpm}
                size={56}
                rounded="sm"
              />
            </button>

            <div className="npb-meta">
              <button
                type="button"
                className="npb-title-link"
                data-testid="context-item-info-title"
                onClick={() => navigate(`/album/${currentTrack.albumId}`)}
              >
                {currentTrack.title}
              </button>
              <div className="npb-artists" data-testid="context-item-info-subtitles">
                <button
                  type="button"
                  className="npb-artist-link"
                  onClick={() => navigate(`/artist/${currentTrack.artistId}`)}
                >
                  {currentTrack.artistName}
                </button>
                {currentTrack.featuring && (
                  <span className="npb-featuring">, {currentTrack.featuring}</span>
                )}
              </div>
            </div>

            <button
              type="button"
              className={`npb-like-btn ${liked ? 'is-liked' : ''}`}
              data-testid="add-button"
              onClick={() => toggleLikeTrack(currentTrack.id)}
              aria-label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
              title={liked ? 'Remove from Liked Songs (L)' : 'Save to Your Library (L)'}
            >
              <LikedCheckIcon size={16} checked={liked} />
            </button>
          </>
        ) : (
          <>
            <div className="npb-cover-btn">
              <CoverArt
                variant="local"
                color="#282828"
                secondaryColor="#181818"
                seed={1}
                size={56}
                rounded="sm"
              />
            </div>
            <div className="npb-meta">
              <span className="npb-title-link">No track selected</span>
              <div className="npb-artists">
                <span className="npb-featuring">
                  {nasStatus?.enabled ? 'Upload songs to your Pi' : 'Import audio files to play'}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Center: Transport buttons + Progress scrubber */}
      <div className="npb-center" data-testid="player-controls">
        <div className="npb-transport">
          <button
            type="button"
            className={`npb-icon-btn ${shuffle ? 'is-active has-dot' : ''}`}
            data-testid="control-button-shuffle"
            onClick={toggleShuffle}
            disabled={!currentTrack}
            aria-label="Enable shuffle"
            title="Shuffle (S)"
          >
            <ShuffleIcon size={16} />
          </button>

          <button
            type="button"
            className="npb-icon-btn"
            data-testid="control-button-skip-back"
            onClick={skipPrevious}
            disabled={!currentTrack}
            aria-label="Previous"
            title="Previous (P)"
          >
            <SkipBackIcon size={16} />
          </button>

          <button
            type="button"
            className="npb-play-btn"
            data-testid="control-button-playpause"
            onClick={togglePlayPause}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
          </button>

          <button
            type="button"
            className="npb-icon-btn"
            data-testid="control-button-skip-forward"
            onClick={skipNext}
            disabled={!currentTrack}
            aria-label="Next"
            title="Next (N)"
          >
            <SkipForwardIcon size={16} />
          </button>

          <button
            type="button"
            className={`npb-icon-btn ${repeatMode !== 'off' ? 'is-active has-dot' : ''}`}
            data-testid="control-button-repeat"
            onClick={cycleRepeatMode}
            disabled={!currentTrack}
            aria-label="Repeat"
            title="Repeat (R)"
          >
            <RepeatIcon size={16} one={repeatMode === 'track'} />
          </button>
        </div>

        <div className="npb-scrubber-row" data-testid="playback-progressbar">
          <span className="npb-time" data-testid="playback-position">
            {formatDuration(currentTrack ? progressSec : 0)}
          </span>
          <div className="encore-slider">
            <div className="encore-slider__track" data-testid="progress-bar-background">
              <div
                className="encore-slider__fill"
                data-testid="progressBarFg"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={durationSec || 1}
              step={0.25}
              value={currentTrack ? Math.min(progressSec, durationSec) : 0}
              onChange={(e) => seekTo(Number(e.target.value))}
              disabled={!currentTrack}
              className="encore-slider__input"
              aria-label="Seek playback position"
            />
          </div>
          <span className="npb-time" data-testid="playback-duration">
            {formatDuration(durationSec)}
          </span>
        </div>
      </div>

      {/* Right: Spectrum visualizer, NPV, Lyrics, Queue, Devices, Volume, Fullscreen */}
      <div className="npb-right" data-testid="general-controls">
        <canvas
          ref={canvasRef}
          width={38}
          height={16}
          className="npb-spectrum"
          title="Live Web Audio Spectrum"
        />

        <button
          type="button"
          className={`npb-icon-btn ${isNpvActive ? 'is-active has-dot' : ''}`}
          onClick={() => openRightPanel('npv')}
          aria-label="Now Playing View"
          title="Now Playing View"
        >
          <NowPlayingViewIcon size={16} />
        </button>

        <button
          type="button"
          className={`npb-icon-btn ${isLyricsActive ? 'is-active has-dot' : ''}`}
          onClick={() => navigate(isLyricsActive ? '/' : '/lyrics')}
          aria-label="Lyrics"
          title="Lyrics"
        >
          <LyricsMicIcon size={16} />
        </button>

        <button
          type="button"
          className={`npb-icon-btn ${isQueueActive ? 'is-active has-dot' : ''}`}
          onClick={() => openRightPanel('queue')}
          aria-label="Queue"
          title="Queue"
        >
          <QueueIcon size={16} />
        </button>

        <div className="popover-anchor">
          <button
            type="button"
            className={`npb-icon-btn ${
              activeDeviceId !== 'local' || deviceMenuOpen ? 'is-active has-dot' : ''
            }`}
            onClick={() => {
              const next = !deviceMenuOpen;
              setDeviceMenuOpen(next);
              if (next) void refreshDevices(false);
            }}
            aria-label="Choose Device"
            title={`Choose Device (${activeDevice})`}
          >
            <DevicesIcon size={16} />
          </button>

          {deviceMenuOpen && (
            <div className="device-popover" role="dialog" aria-label="Choose Device">
              <div className="device-popover__current">
                <DevicesIcon size={20} className="text-accent" />
                <div className="device-popover__current-meta">
                  <div className="device-popover__heading">Current device</div>
                  <div className="device-popover__active-name">{activeDevice}</div>
                </div>
                <button
                  type="button"
                  className="text-link-btn"
                  disabled={devicesRefreshing}
                  onClick={() => void refreshDevices(true)}
                >
                  {devicesRefreshing ? 'Scanning…' : 'Scan'}
                </button>
              </div>
              <div className="device-popover__label">Select a device</div>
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
                      setDeviceMenuOpen(false);
                    }}
                  >
                    <DevicesIcon size={15} />
                    <span className="device-option__name">
                      {busy ? `Connecting to ${dev.name}…` : dev.name}
                    </span>
                    <span className="device-option__badge">
                      {!dev.available ? 'Offline' : deviceTypeLabel(dev.type)}
                    </span>
                  </button>
                );
              })}
              {devices.length === 1 && (
                <p className="device-popover__empty">
                  No Sonos or Cast speakers found yet. Make sure speakers are on your Wi-Fi and tap Scan.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="npb-volume" data-testid="volume-bar">
          <button
            type="button"
            className="npb-icon-btn"
            data-testid="volume-bar-toggle-mute-button"
            onClick={toggleMute}
            aria-label={effectiveVolume === 0 ? 'Unmute' : 'Mute'}
            title="Mute / Unmute (M)"
          >
            <VolumeIcon size={16} level={effectiveVolume} />
          </button>

          <div className="encore-slider encore-slider--volume">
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
              aria-label="Volume"
              title={`Volume: ${Math.round((effectiveVolume || volume) * 100)}%`}
            />
          </div>
        </div>

        <button
          type="button"
          className="npb-icon-btn"
          onClick={toggleFullscreen}
          aria-label="Full screen"
          title="Full screen"
        >
          <FullscreenIcon size={16} />
        </button>
      </div>
    </footer>
  );
};
