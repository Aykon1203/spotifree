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

const DEVICES = [
  'This Web Browser (SpotiFree Web Audio)',
  'Linux Desktop (CEF Host • Flatpak)',
  'Studio Monitors (USB DAC 24-bit)',
  'Living Room Speaker (Spotify Connect)',
];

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
    activeDevice,
    setActiveDevice,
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
        const raw = hasSignal ? bins[i + 1] / 255 : isPlaying ? 0.25 + 0.2 * Math.sin(Date.now() / 160 + i) : 0.12;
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

  const progressPct =
    currentTrack.durationSec > 0
      ? Math.min(100, Math.max(0, (progressSec / currentTrack.durationSec) * 100))
      : 0;

  const liked = isTrackLiked(currentTrack.id);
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
            onClick={() =>
              navigate(currentTrack.isLocalFile ? '/collection/local-files' : `/album/${currentTrack.albumId}`)
            }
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
      </div>

      {/* Center: Transport buttons + Progress scrubber */}
      <div className="npb-center" data-testid="player-controls">
        <div className="npb-transport">
          <button
            type="button"
            className={`npb-icon-btn ${shuffle ? 'is-active has-dot' : ''}`}
            data-testid="control-button-shuffle"
            onClick={toggleShuffle}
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
            aria-label="Repeat"
            title="Repeat (R)"
          >
            <RepeatIcon size={16} one={repeatMode === 'track'} />
          </button>
        </div>

        <div className="npb-scrubber-row" data-testid="playback-progressbar">
          <span className="npb-time" data-testid="playback-position">
            {formatDuration(progressSec)}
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
              max={currentTrack.durationSec}
              step={0.25}
              value={Math.min(progressSec, currentTrack.durationSec)}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="encore-slider__input"
              aria-label="Seek playback position"
            />
          </div>
          <span className="npb-time" data-testid="playback-duration">
            {formatDuration(currentTrack.durationSec)}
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
              activeDevice !== DEVICES[0] || deviceMenuOpen ? 'is-active has-dot' : ''
            }`}
            onClick={() => setDeviceMenuOpen((v) => !v)}
            aria-label="Connect to a device"
            title={`Connect to a device (${activeDevice})`}
          >
            <DevicesIcon size={16} />
          </button>

          {deviceMenuOpen && (
            <div className="device-popover" role="dialog" aria-label="Connect to a device">
              <div className="device-popover__current">
                <DevicesIcon size={20} className="text-accent" />
                <div>
                  <div className="device-popover__heading">Current device</div>
                  <div className="device-popover__active-name">{activeDevice}</div>
                </div>
              </div>
              <div className="device-popover__label">Select another device</div>
              {DEVICES.map((dev) => (
                <button
                  key={dev}
                  type="button"
                  className={`device-option ${dev === activeDevice ? 'is-selected' : ''}`}
                  onClick={() => {
                    setActiveDevice(dev);
                    setDeviceMenuOpen(false);
                  }}
                >
                  <DevicesIcon size={15} />
                  <span>{dev}</span>
                </button>
              ))}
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
