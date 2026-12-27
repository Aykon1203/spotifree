import React, { useEffect, useMemo, useState } from 'react';
import { CoverArt } from './CoverArt';
import { CloseIcon, PlayIcon } from './Icons';
import { computeWrappedPersona, formatHourLabel } from '../state/statsLogic';
import { useSpotiFree } from '../state/store';
import type { ListeningStatsSummary } from '../types';

const SLIDE_GRADIENTS = [
  'linear-gradient(155deg, #1db954 0%, #0d4a26 52%, #121212 100%)',
  'linear-gradient(155deg, #7c3aed 0%, #3b136c 55%, #121212 100%)',
  'linear-gradient(155deg, #e11d48 0%, #6d102c 55%, #121212 100%)',
  'linear-gradient(155deg, #2563eb 0%, #102a63 55%, #121212 100%)',
  'linear-gradient(155deg, #ea580c 0%, #5c240a 55%, #121212 100%)',
];

export const WrappedModal: React.FC = () => {
  const {
    wrappedModalOpen,
    setWrappedModalOpen,
    fetchListeningStats,
    getTrack,
    playTrack,
  } = useSpotiFree();

  const [stats, setStats] = useState<ListeningStatsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    if (!wrappedModalOpen) return;
    setSlide(0);
    setLoading(true);
    let active = true;
    void fetchListeningStats('year')
      .then(async (yearStats) => {
        if (!active) return;
        if (yearStats.totalPlays > 0) {
          setStats(yearStats);
          return;
        }
        const allStats = await fetchListeningStats('all');
        if (active) setStats(allStats);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [wrappedModalOpen, fetchListeningStats]);

  useEffect(() => {
    if (!wrappedModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWrappedModalOpen(false);
      else if (e.key === 'ArrowRight' || e.key === ' ') setSlide((s) => Math.min(4, s + 1));
      else if (e.key === 'ArrowLeft') setSlide((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [wrappedModalOpen, setWrappedModalOpen]);

  const persona = useMemo(
    () => (stats ? computeWrappedPersona(stats) : null),
    [stats],
  );

  if (!wrappedModalOpen) return null;

  const totalSlides = 5;
  const totalMinutes = stats ? Math.max(stats.totalPlays > 0 ? 1 : 0, Math.round(stats.totalSeconds / 60)) : 0;
  const topTrackStat = stats?.topTracks[0] || null;
  const topTrackObj = topTrackStat ? getTrack(topTrackStat.trackId) : undefined;
  const topArtist = stats?.topArtists[0] || null;
  const top5 = stats?.topTracks.slice(0, 5) || [];
  const yearLabel = new Date().getFullYear();

  const playTopSongs = () => {
    const playableIds = (stats?.topTracks || [])
      .map((t) => t.trackId)
      .filter((id) => Boolean(getTrack(id)));
    if (playableIds.length > 0) {
      playTrack(playableIds[0], playableIds, `SpotiFree Wrapped ${yearLabel}`, '/profile');
      setWrappedModalOpen(false);
    }
  };

  const handlePrev = () => setSlide((s) => Math.max(0, s - 1));
  const handleNext = () => {
    if (slide < totalSlides - 1) setSlide((s) => s + 1);
    else setWrappedModalOpen(false);
  };

  return (
    <div
      className="modal-backdrop wrapped-backdrop"
      onClick={() => setWrappedModalOpen(false)}
      role="presentation"
    >
      <div
        className="wrapped-card"
        style={{ background: SLIDE_GRADIENTS[slide % SLIDE_GRADIENTS.length] }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`SpotiFree Wrapped ${yearLabel}`}
      >
        {/* Top Story Progress Bars */}
        <div className="wrapped-progress-bars" aria-hidden="true">
          {Array.from({ length: totalSlides }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              className={`wrapped-progress-seg ${idx <= slide ? 'is-filled' : ''}`}
              onClick={() => setSlide(idx)}
              aria-label={`Slide ${idx + 1}`}
            />
          ))}
        </div>

        <div className="wrapped-card__top">
          <span className="wrapped-badge">SPOTIFREE WRAPPED {yearLabel}</span>
          <button
            type="button"
            className="wrapped-close-btn"
            onClick={() => setWrappedModalOpen(false)}
            aria-label="Close Wrapped"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="wrapped-slide-body">
          {loading || !stats ? (
            <div className="wrapped-empty">
              <h3>Crunching your listening stats…</h3>
            </div>
          ) : stats.totalPlays === 0 ? (
            <div className="wrapped-empty">
              <span className="wrapped-eyebrow">JUST GETTING STARTED</span>
              <h2>Your Wrapped is warming up</h2>
              <p>
                Listen to songs for at least 30 seconds and your personal SpotiFree Wrapped
                stories will unlock automatically.
              </p>
            </div>
          ) : slide === 0 ? (
            <div className="wrapped-slide">
              <span className="wrapped-eyebrow">YOUR SOUNDTRACK</span>
              <div className="wrapped-big-num">{totalMinutes.toLocaleString()}</div>
              <h2 className="wrapped-heading">minutes listened</h2>
              <p className="wrapped-sub">
                Across <strong>{stats.totalPlays}</strong> plays,{' '}
                <strong>{stats.uniqueTracks}</strong> songs, and{' '}
                <strong>{stats.activeDays}</strong> active{' '}
                {stats.activeDays === 1 ? 'day' : 'days'} — 100% ad-free on your Pi.
              </p>
            </div>
          ) : slide === 1 ? (
            <div className="wrapped-slide">
              <span className="wrapped-eyebrow">YOUR #1 ARTIST</span>
              <h2 className="wrapped-hero-title">{topArtist?.artistName || 'Local Artist'}</h2>
              <div className="wrapped-stat-pill">
                {topArtist?.plays || 0} {topArtist?.plays === 1 ? 'play' : 'plays'} •{' '}
                {Math.max(1, Math.round((topArtist?.listenedSec || 0) / 60))} min
              </div>
              <p className="wrapped-sub">
                Out of <strong>{stats.uniqueArtists}</strong> artists in your rotation, nobody came
                close.
              </p>
            </div>
          ) : slide === 2 ? (
            <div className="wrapped-slide">
              <span className="wrapped-eyebrow">YOUR #1 SONG</span>
              {topTrackObj && (
                <div className="wrapped-cover-wrap">
                  <CoverArt
                    imageUrl={topTrackObj.coverUrl}
                    color={topTrackObj.color}
                    secondaryColor={topTrackObj.secondaryColor}
                    seed={topTrackObj.rootMidi + topTrackObj.bpm}
                    size={168}
                    rounded="md"
                  />
                </div>
              )}
              <h2 className="wrapped-heading">{topTrackStat?.title}</h2>
              <p className="wrapped-artist">{topTrackStat?.artistName}</p>
              <div className="wrapped-stat-pill">
                Played {topTrackStat?.plays || 0}{' '}
                {topTrackStat?.plays === 1 ? 'time' : 'times'}
              </div>
            </div>
          ) : slide === 3 ? (
            <div className="wrapped-slide wrapped-slide--list">
              <span className="wrapped-eyebrow">YOUR TOP 5 SONGS</span>
              <ol className="wrapped-top5">
                {top5.map((item, idx) => {
                  const trk = getTrack(item.trackId);
                  return (
                    <li key={item.trackId} className="wrapped-top5__row">
                      <span className="wrapped-top5__rank">{idx + 1}</span>
                      <CoverArt
                        imageUrl={trk?.coverUrl}
                        color={trk?.color || '#1db954'}
                        secondaryColor={trk?.secondaryColor || '#121212'}
                        seed={idx + 11}
                        size={40}
                        rounded="sm"
                      />
                      <div className="wrapped-top5__meta">
                        <strong>{item.title}</strong>
                        <span>{item.artistName}</span>
                      </div>
                      <span className="wrapped-top5__plays">{item.plays}×</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <div className="wrapped-slide">
              <span className="wrapped-eyebrow">YOUR LISTENING PERSONA</span>
              <h2 className="wrapped-hero-title">{persona?.title}</h2>
              <p className="wrapped-sub">{persona?.tagline}</p>
              <div className="wrapped-stat-pill">
                Peak listening hour: {formatHourLabel(stats.peakHour)}
              </div>
              {top5.length > 0 && (
                <button
                  type="button"
                  className="bright-accent-pill wrapped-play-btn"
                  onClick={playTopSongs}
                >
                  <PlayIcon size={16} />
                  <span>Play Your Top Songs</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="wrapped-card__footer">
          <button
            type="button"
            className="pill-action-btn pill-action-btn--subtle"
            onClick={handlePrev}
            disabled={slide === 0}
          >
            Back
          </button>
          <span className="wrapped-step-indicator">
            {slide + 1} / {totalSlides}
          </span>
          <button type="button" className="bright-white-pill" onClick={handleNext}>
            {slide < totalSlides - 1 ? 'Next' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
};
