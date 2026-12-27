import React, { useEffect, useRef, useState } from 'react';
import { CoverArt, resolvePlaylistCover } from './CoverArt';
import { CloseIcon, EditPencilIcon } from './Icons';
import { EQ_BANDS, EQ_PRESETS } from '../audio/eqPresets';
import { useSpotiFree } from '../state/store';
import { WrappedModal } from './WrappedModal';

const COLOR_SWATCHES = [
  '#1db954',
  '#7c3aed',
  '#db2777',
  '#2563eb',
  '#d97724',
  '#0d9488',
  '#e13300',
  '#1f7a8c',
];

export const ModalsAndToast: React.FC = () => {
  const {
    editingPlaylistId,
    setEditingPlaylistId,
    deletingPlaylistId,
    setDeletingPlaylistId,
    deleteCustomPlaylist,
    getPlaylist,
    getTrack,
    updateCustomPlaylist,
    uploadPlaylistCover,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    installModalOpen,
    setInstallModalOpen,
    canInstallPwa,
    triggerPwaInstall,
    eqEnabled,
    eqPreset,
    eqBands,
    eqModalOpen,
    setEqModalOpen,
    setEqEnabled,
    selectEqPreset,
    setEqBandGain,
    resetEq,
    normalizeVolume,
    setNormalizeVolume,
    crossfadeSec,
    setCrossfadeSec,
    pendingDuplicateAdd,
    resolveDuplicateAdd,
    toastMessage,
  } = useSpotiFree();

  const editingPlaylist = editingPlaylistId ? getPlaylist(editingPlaylistId) : undefined;
  const deletingPlaylist = deletingPlaylistId ? getPlaylist(deletingPlaylistId) : undefined;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#1db954');
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [previewCoverUrl, setPreviewCoverUrl] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [savingCover, setSavingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingPlaylist) {
      setTitle(editingPlaylist.title);
      setDescription(editingPlaylist.description);
      setColor(editingPlaylist.color);
      setPendingCoverFile(null);
      setPreviewCoverUrl(null);
      setRemoveCover(false);
      setSavingCover(false);
    }
  }, [editingPlaylist]);

  useEffect(() => {
    return () => {
      if (previewCoverUrl && previewCoverUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewCoverUrl);
      }
    };
  }, [previewCoverUrl]);

  const handleSelectCoverFile = (file: File | null) => {
    if (!file) return;
    if (previewCoverUrl && previewCoverUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewCoverUrl);
    }
    setPendingCoverFile(file);
    setPreviewCoverUrl(URL.createObjectURL(file));
    setRemoveCover(false);
  };

  const defaultCoverPreview = editingPlaylist
    ? resolvePlaylistCover({ ...editingPlaylist, coverUrl: undefined }, getTrack)
    : { variant: 'default' as const, imageUrl: undefined, mosaicTiles: undefined };

  const activePreviewImageUrl = removeCover
    ? defaultCoverPreview.imageUrl
    : previewCoverUrl || editingPlaylist?.coverUrl || defaultCoverPreview.imageUrl;
  const activePreviewVariant =
    activePreviewImageUrl ? 'default' : defaultCoverPreview.variant;
  const hasCustomCover = Boolean(previewCoverUrl || (!removeCover && editingPlaylist?.coverUrl));

  return (
    <>
      {/* Edit Playlist Details Modal (xpui data-testid="playlist-edit-details-modal") */}
      {editingPlaylist && (
        <div
          className="modal-backdrop"
          onClick={() => setEditingPlaylistId(null)}
          role="presentation"
        >
          <div
            className="encore-modal"
            data-testid="playlist-edit-details-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Edit playlist details"
          >
            <div className="encore-modal__header">
              <h2>Edit details</h2>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => setEditingPlaylistId(null)}
                aria-label="Close modal"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <form
              className="edit-playlist-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingCover) return;
                let coverPatch: string | null | undefined = undefined;
                if (pendingCoverFile) {
                  setSavingCover(true);
                  const uploadedUrl = await uploadPlaylistCover(
                    editingPlaylist.id,
                    pendingCoverFile,
                  );
                  setSavingCover(false);
                  if (uploadedUrl) {
                    coverPatch = uploadedUrl;
                  }
                } else if (removeCover) {
                  coverPatch = null;
                }
                updateCustomPlaylist(editingPlaylist.id, {
                  title,
                  description,
                  color,
                  coverUrl: coverPatch,
                });
                setEditingPlaylistId(null);
              }}
            >
              <div className="edit-playlist-form__grid">
                <div className="edit-playlist-cover-picker">
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      handleSelectCoverFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    className="edit-playlist-cover-btn"
                    onClick={() => coverInputRef.current?.click()}
                    title="Choose a cover image"
                  >
                    <CoverArt
                      variant={activePreviewVariant}
                      imageUrl={activePreviewImageUrl}
                      mosaicTiles={!activePreviewImageUrl ? defaultCoverPreview.mosaicTiles : undefined}
                      color={color}
                      secondaryColor="#161616"
                      seed={editingPlaylist.patternSeed}
                      title={!activePreviewImageUrl && activePreviewVariant === 'default' ? title : undefined}
                      size={156}
                      rounded="sm"
                    />
                    <span className="edit-playlist-cover-overlay">
                      <EditPencilIcon size={22} />
                      <span>Choose photo</span>
                    </span>
                  </button>
                  <div className="edit-playlist-cover-actions">
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => coverInputRef.current?.click()}
                    >
                      {hasCustomCover ? 'Change photo' : 'Choose photo'}
                    </button>
                    {hasCustomCover && (
                      <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => {
                          setPendingCoverFile(null);
                          setPreviewCoverUrl(null);
                          setRemoveCover(true);
                        }}
                      >
                        Reset to 2×2
                      </button>
                    )}
                  </div>
                </div>

                <div className="edit-playlist-form__fields">
                  <label className="encore-field">
                    <span>Name</span>
                    <input
                      type="text"
                      data-testid="playlist-edit-details-name-input"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Add a name"
                      required
                    />
                  </label>

                  <label className="encore-field">
                    <span>Description</span>
                    <textarea
                      rows={3}
                      data-testid="playlist-edit-details-description-input"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Add an optional description"
                    />
                  </label>
                </div>
              </div>

              <div className="swatch-picker">
                <span>Cover accent color</span>
                <div className="swatch-picker__row">
                  {COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      type="button"
                      className={`color-swatch ${color === sw ? 'is-selected' : ''}`}
                      style={{ backgroundColor: sw }}
                      onClick={() => setColor(sw)}
                      aria-label={`Select color ${sw}`}
                    />
                  ))}
                </div>
              </div>

              <div className="encore-modal__footer">
                <button
                  type="submit"
                  className="bright-white-pill"
                  data-testid="playlist-edit-details-save-button"
                  disabled={savingCover}
                >
                  {savingCover ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {shortcutsModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setShortcutsModalOpen(false)}
          role="presentation"
        >
          <div
            className="encore-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
          >
            <div className="encore-modal__header">
              <h2>Keyboard shortcuts</h2>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => setShortcutsModalOpen(false)}
                aria-label="Close keyboard shortcuts"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="shortcuts-list">
              {[
                ['Play / Pause', 'Space'],
                ['Next track', 'N or Shift + →'],
                ['Previous track', 'P or Shift + ←'],
                ['Save / Remove Liked Song', 'L'],
                ['Toggle Shuffle', 'S'],
                ['Cycle Repeat mode', 'R'],
                ['Mute / Unmute', 'M'],
                ['Focus Global Search', 'Ctrl / Cmd + K'],
                ['Toggle this dialog', '?'],
              ].map(([action, keys]) => (
                <div key={action} className="shortcut-row">
                  <span>{action}</span>
                  <kbd>{keys}</kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Install App on Phone (WebAPK / PWA) Modal */}
      {installModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setInstallModalOpen(false)}
          role="presentation"
        >
          <div
            className="encore-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Install SpotiFree on your phone"
          >
            <div className="encore-modal__header">
              <h2>Install SpotiFree on Your Phone</h2>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => setInstallModalOpen(false)}
                aria-label="Close install dialog"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="install-guide">
              <p className="install-guide__lead">
                SpotiFree is a full Progressive Web App (PWA). Installing it creates an offline-capable,
                fullscreen, 100% ad-free app icon on your phone (Android WebAPK or iOS Home Screen app)
                and saves imported songs offline in device storage.
              </p>

              {canInstallPwa && (
                <button
                  type="button"
                  className="bright-accent-pill install-guide__cta"
                  onClick={() => void triggerPwaInstall()}
                >
                  Install App Now
                </button>
              )}

              <div className="install-guide__cards">
                <div className="install-guide__card">
                  <h3>Android (Chrome / Edge / Brave)</h3>
                  <ol>
                    <li>Open this site URL in Chrome on your Android phone.</li>
                    <li>
                      Tap the <strong>⋮ menu</strong> (top-right) and tap{' '}
                      <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
                    </li>
                    <li>
                      Android builds a native <strong>WebAPK</strong> in your app drawer with
                      lock-screen &amp; Bluetooth controls.
                    </li>
                  </ol>
                </div>

                <div className="install-guide__card">
                  <h3>iPhone / iPad (Safari)</h3>
                  <ol>
                    <li>Open this site URL in <strong>Safari</strong>.</li>
                    <li>
                      Tap the <strong>Share</strong> icon at the bottom bar.
                    </li>
                    <li>
                      Scroll down and tap <strong>Add to Home Screen</strong> &rarr;{' '}
                      <strong>Add</strong>.
                    </li>
                  </ol>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Playlist Confirmation Modal */}
      {deletingPlaylist && (
        <div
          className="modal-backdrop"
          onClick={() => setDeletingPlaylistId(null)}
          role="presentation"
        >
          <div
            className="encore-modal encore-modal--confirm"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-label={`Delete playlist ${deletingPlaylist.title}`}
          >
            <div className="encore-modal__header">
              <h2>Delete from Your Library?</h2>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => setDeletingPlaylistId(null)}
                aria-label="Cancel delete"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <p className="confirm-modal__body">
              This will delete <strong>{deletingPlaylist.title}</strong> from Your Library. Your
              audio files will stay untouched in your library.
            </p>

            <div className="confirm-modal__footer">
              <button
                type="button"
                className="pill-action-btn pill-action-btn--subtle"
                onClick={() => setDeletingPlaylistId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="danger-pill-btn"
                onClick={() => deleteCustomPlaylist(deletingPlaylist.id)}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Song in Playlist Confirmation Modal */}
      {pendingDuplicateAdd && (
        <div
          className="modal-backdrop"
          onClick={() => resolveDuplicateAdd('cancel')}
          role="presentation"
        >
          <div
            className="encore-modal encore-modal--confirm"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Duplicate song warning"
          >
            <div className="encore-modal__header">
              <h2>Already added</h2>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => resolveDuplicateAdd('cancel')}
                aria-label="Cancel"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <p className="confirm-modal__body">
              {pendingDuplicateAdd.trackIds.length === 1 ? (
                <>
                  <strong>
                    {getTrack(pendingDuplicateAdd.trackIds[0])?.title || 'This song'}
                  </strong>{' '}
                  is already in <strong>{pendingDuplicateAdd.playlistTitle}</strong>. Add it
                  anyway?
                </>
              ) : (
                <>
                  <strong>{pendingDuplicateAdd.duplicateIds.length}</strong> of{' '}
                  <strong>{pendingDuplicateAdd.trackIds.length}</strong> selected songs are already
                  in <strong>{pendingDuplicateAdd.playlistTitle}</strong>.
                </>
              )}
            </p>
            <div className="confirm-modal__actions">
              <button
                type="button"
                className="pill-action-btn pill-action-btn--subtle"
                onClick={() => resolveDuplicateAdd('cancel')}
              >
                Cancel
              </button>
              {pendingDuplicateAdd.newIds.length > 0 && (
                <button
                  type="button"
                  className="pill-action-btn"
                  onClick={() => resolveDuplicateAdd('new-only')}
                >
                  Add {pendingDuplicateAdd.newIds.length} new only
                </button>
              )}
              <button
                type="button"
                className="bright-white-pill"
                onClick={() => resolveDuplicateAdd('add-all')}
              >
                Add anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Equalizer & Playback Audio Settings Modal */}
      {eqModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setEqModalOpen(false)}
          role="presentation"
        >
          <div
            className="encore-modal encore-modal--eq"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Audio Equalizer"
          >
            <div className="encore-modal__header">
              <div className="eq-modal__title-row">
                <h2>Equalizer</h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={eqEnabled}
                  className={`eq-toggle ${eqEnabled ? 'is-on' : ''}`}
                  onClick={() => setEqEnabled(!eqEnabled)}
                >
                  <span className="eq-toggle__thumb" />
                </button>
              </div>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => setEqModalOpen(false)}
                aria-label="Close equalizer"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="eq-presets" role="group" aria-label="Equalizer presets">
              {EQ_PRESETS.map((preset) => {
                const active = eqPreset === preset.id && (preset.id === 'flat' ? !eqEnabled || eqPreset === 'flat' : eqEnabled);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`encore-chip ${active ? 'is-active' : ''}`}
                    onClick={() => selectEqPreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                );
              })}
              {eqPreset === 'custom' && (
                <span className="encore-chip is-active">Custom</span>
              )}
            </div>

            {/* Smooth frequency response visual */}
            <div className={`eq-curve-box ${!eqEnabled ? 'is-bypassed' : ''}`} aria-hidden="true">
              <svg viewBox="0 0 300 72" width="100%" height="72" preserveAspectRatio="none">
                <line x1="0" y1="36" x2="300" y2="36" stroke="rgba(255,255,255,0.14)" strokeDasharray="3 3" />
                {(() => {
                  const pts = EQ_BANDS.map((_, idx) => {
                    const x = 24 + idx * 63;
                    const db = eqEnabled ? eqBands[idx] ?? 0 : 0;
                    const y = 36 - (db / 12) * 28;
                    return { x, y };
                  });
                  const pathD = pts
                    .map((pt, i) => {
                      if (i === 0) return `M ${pt.x} ${pt.y}`;
                      const prev = pts[i - 1];
                      const cx = (prev.x + pt.x) / 2;
                      return `C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
                    })
                    .join(' ');
                  const areaD = `${pathD} L ${pts[pts.length - 1].x} 72 L ${pts[0].x} 72 Z`;
                  return (
                    <>
                      <path d={areaD} fill={eqEnabled ? 'rgba(30, 215, 96, 0.16)' : 'rgba(255,255,255,0.05)'} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={eqEnabled ? '#1ed760' : '#7c7c7c'}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      {pts.map((pt, i) => (
                        <circle
                          key={i}
                          cx={pt.x}
                          cy={pt.y}
                          r="4"
                          fill={eqEnabled ? '#1ed760' : '#7c7c7c'}
                        />
                      ))}
                    </>
                  );
                })()}
              </svg>
            </div>

            {/* 5-band vertical sliders */}
            <div className={`eq-sliders-grid ${!eqEnabled ? 'is-bypassed' : ''}`}>
              {EQ_BANDS.map((band, idx) => {
                const db = eqBands[idx] ?? 0;
                const displayDb = db > 0 ? `+${db}` : `${db}`;
                return (
                  <div key={band.freq} className="eq-band-col">
                    <span className="eq-band-db">{displayDb} dB</span>
                    <div className="eq-band-slider-wrap">
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={db}
                        onChange={(e) => setEqBandGain(idx, Number(e.target.value))}
                        className="eq-band-range"
                        aria-label={`${band.label} gain`}
                      />
                    </div>
                    <span className="eq-band-freq">{band.label}</span>
                  </div>
                );
              })}
            </div>

            {/* Playback Audio Enhancements: Volume Normalization + Crossfade */}
            <div className="audio-settings-group">
              <div className="audio-setting-row">
                <div className="audio-setting-row__text">
                  <strong>Volume Normalization</strong>
                  <span>Keep quiet &amp; loud songs at an even volume (-14 LUFS)</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={normalizeVolume}
                  className={`eq-toggle ${normalizeVolume ? 'is-on' : ''}`}
                  onClick={() => setNormalizeVolume(!normalizeVolume)}
                >
                  <span className="eq-toggle__thumb" />
                </button>
              </div>

              <div className="audio-setting-row audio-setting-row--col">
                <div className="audio-setting-row__head">
                  <strong>Crossfade</strong>
                  <span className="audio-setting-row__val">
                    {crossfadeSec === 0 ? 'Off' : `${crossfadeSec}s`}
                  </span>
                </div>
                <div className="encore-slider">
                  <div className="encore-slider__track">
                    <div
                      className="encore-slider__fill"
                      style={{ width: `${(crossfadeSec / 12) * 100}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={1}
                    value={crossfadeSec}
                    onChange={(e) => setCrossfadeSec(Number(e.target.value))}
                    className="encore-slider__input"
                    aria-label="Crossfade duration in seconds"
                  />
                </div>
                <div className="audio-setting-row__scale">
                  <span>Off</span>
                  <span>6s</span>
                  <span>12s</span>
                </div>
              </div>
            </div>

            <div className="eq-modal__footer">
              <button type="button" className="pill-action-btn pill-action-btn--subtle" onClick={resetEq}>
                Reset to Flat
              </button>
              <button type="button" className="bright-white-pill" onClick={() => setEqModalOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SpotiFree Wrapped Story Modal */}
      <WrappedModal />

      {/* Encore Floating Toast Notification */}
      {toastMessage && (
        <div className="encore-toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}
    </>
  );
};
