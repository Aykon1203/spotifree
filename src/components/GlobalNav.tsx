import React, { useRef } from 'react';
import {
  BrowseIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  FolderIcon,
  HomeIcon,
  KeyboardIcon,
  SearchIcon,
  SpotifyLogoIcon,
} from './Icons';
import { useSpotiFree } from '../state/store';

export const GlobalNav: React.FC = () => {
  const {
    currentPath,
    canGoBack,
    canGoForward,
    navigate,
    goBack,
    goForward,
    searchQuery,
    setSearchQuery,
    recordRecentSearch,
    importLocalFiles,
    nasStatus,
    setShortcutsModalOpen,
    isStandalonePwa,
    triggerPwaInstall,
  } = useSpotiFree();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isHome = currentPath === '/';
  const isSearch = currentPath.startsWith('/search');

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      recordRecentSearch(searchQuery);
    } else {
      navigate('/search');
    }
  };

  return (
    <header className="global-nav" data-testid="topbar">
      <div className="global-nav__left">
        <button
          type="button"
          className="global-nav__logo-btn"
          onClick={() => navigate('/')}
          aria-label="SpotiFree Home"
          title="SpotiFree"
        >
          <SpotifyLogoIcon size={32} />
        </button>

        <div className="global-nav__history">
          <button
            type="button"
            className="nav-circle-btn nav-circle-btn--small"
            onClick={goBack}
            disabled={!canGoBack}
            aria-label="Go back"
            title="Go back"
          >
            <ChevronLeftIcon size={16} />
          </button>
          <button
            type="button"
            className="nav-circle-btn nav-circle-btn--small"
            data-testid="top-bar-forward-button"
            onClick={goForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            title="Go forward"
          >
            <ChevronRightIcon size={16} />
          </button>
        </div>
      </div>

      <div className="global-nav__center" data-testid="topbar-content-wrapper">
        <button
          type="button"
          className={`nav-circle-btn nav-home-btn ${isHome ? 'is-active' : ''}`}
          onClick={() => navigate('/')}
          aria-label="Home"
          title="Home"
        >
          <HomeIcon size={24} active={isHome} />
        </button>

        <form className="global-search" onSubmit={handleSearchSubmit} role="search">
          <span className="global-search__icon" aria-hidden="true">
            <SearchIcon size={22} />
          </span>
          <input
            id="global-search-input"
            data-testid="search-modal-input"
            type="text"
            className="global-search__input"
            placeholder="What do you want to play?"
            value={searchQuery}
            onFocus={() => {
              if (!currentPath.startsWith('/search')) {
                navigate(searchQuery.trim() ? `/search/${encodeURIComponent(searchQuery)}` : '/search');
              }
            }}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search songs, artists, albums, or playlists"
          />
          {searchQuery && (
            <button
              type="button"
              className="global-search__clear"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              title="Clear search"
            >
              <CloseIcon size={16} />
            </button>
          )}
          <span className="global-search__divider" aria-hidden="true" />
          <button
            type="button"
            className={`global-search__browse ${isSearch && !searchQuery ? 'is-active' : ''}`}
            onClick={() => {
              setSearchQuery('');
              navigate('/search');
            }}
            aria-label="Browse your library"
            title="Browse"
          >
            <BrowseIcon size={22} active={isSearch && !searchQuery} />
          </button>
        </form>
      </div>

      <div className="global-nav__right">
        <input
          ref={fileInputRef}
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
        <button
          type="button"
          className="pill-action-btn"
          onClick={() => fileInputRef.current?.click()}
          title={
            nasStatus?.enabled
              ? `Upload audio files to Raspberry Pi NAS (${nasStatus.hostname})`
              : 'Import local .mp3/.wav/.ogg/.flac files'
          }
        >
          <FolderIcon size={14} />
          <span>{nasStatus?.enabled ? 'Upload to Pi' : 'Import Audio'}</span>
        </button>

        {!isStandalonePwa && (
          <button
            type="button"
            className="pill-action-btn pill-action-btn--install"
            onClick={() => void triggerPwaInstall()}
            title="Install SpotiFree as an app on your phone or desktop"
          >
            <span>Install App</span>
          </button>
        )}

        <button
          type="button"
          className="icon-ghost-btn"
          onClick={() => setShortcutsModalOpen(true)}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          <KeyboardIcon size={16} />
        </button>

        <button
          type="button"
          className={`profile-avatar-btn ${currentPath === '/profile' ? 'is-active' : ''}`}
          onClick={() => navigate('/profile')}
          aria-label="Your Profile"
          title="Profile"
        >
          <span className="profile-avatar-btn__inner">Y</span>
        </button>
      </div>
    </header>
  );
};
