import React, { useEffect, useState } from 'react';
import { CoverArt } from './CoverArt';
import { CloseIcon } from './Icons';
import { useSpotiFree } from '../state/store';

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
    getPlaylist,
    updateCustomPlaylist,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    installModalOpen,
    setInstallModalOpen,
    canInstallPwa,
    triggerPwaInstall,
    toastMessage,
  } = useSpotiFree();

  const editingPlaylist = editingPlaylistId ? getPlaylist(editingPlaylistId) : undefined;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#1db954');

  useEffect(() => {
    if (editingPlaylist) {
      setTitle(editingPlaylist.title);
      setDescription(editingPlaylist.description);
      setColor(editingPlaylist.color);
    }
  }, [editingPlaylist]);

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
              onSubmit={(e) => {
                e.preventDefault();
                updateCustomPlaylist(editingPlaylist.id, { title, description, color });
                setEditingPlaylistId(null);
              }}
            >
              <div className="edit-playlist-form__grid">
                <CoverArt
                  color={color}
                  secondaryColor="#161616"
                  seed={editingPlaylist.patternSeed}
                  title={title}
                  size={156}
                  rounded="sm"
                />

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
                >
                  Save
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

      {/* Encore Floating Toast Notification */}
      {toastMessage && (
        <div className="encore-toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}
    </>
  );
};
