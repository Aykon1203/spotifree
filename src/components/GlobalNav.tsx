import React, { useRef, useState } from 'react';
import { CoverArt } from './CoverArt';
import {
  BellIcon,
  BrowseIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  FolderIcon,
  FriendsIcon,
  HomeIcon,
  KeyboardIcon,
  SearchIcon,
  SpotifyLogoIcon,
} from './Icons';
import { WHATS_NEW_FEED } from '../data/catalog';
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
    rightSidebarOpen,
    rightSidebarTab,
    openRightPanel,
    setShortcutsModalOpen,
    isStandalonePwa,
    triggerPwaInstall,
  } = useSpotiFree();

  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isHome = currentPath === '/';
  const isSearch = currentPath.startsWith('/search') || currentPath.startsWith('/genre/');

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
            aria-label="Browse categories"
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

        <div className="popover-anchor">
          <button
            type="button"
            className={`icon-ghost-btn ${whatsNewOpen ? 'is-active' : ''}`}
            onClick={() => setWhatsNewOpen((v) => !v)}
            aria-label="What's New"
            title="What's New"
          >
            <BellIcon size={16} hasUnread />
          </button>

          {whatsNewOpen && (
            <div className="whats-new-popover" role="dialog" aria-label="What's New">
              <div className="whats-new-popover__header">
                <h3>What&apos;s New</h3>
                <button
                  type="button"
                  className="icon-ghost-btn"
                  onClick={() => setWhatsNewOpen(false)}
                  aria-label="Close What's New"
                >
                  <CloseIcon size={14} />
                </button>
              </div>
              <p className="whats-new-popover__sub">The latest releases from artists and playlists you follow.</p>
              <div className="whats-new-popover__list">
                {WHATS_NEW_FEED.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="whats-new-item"
                    onClick={() => {
                      navigate(item.targetPath);
                      setWhatsNewOpen(false);
                    }}
                  >
                    <CoverArt
                      color={item.color}
                      secondaryColor={item.secondaryColor}
                      seed={item.patternSeed}
                      size={48}
                      rounded="sm"
                    />
                    <div className="whats-new-item__meta">
                      <span className="whats-new-item__title">
                        {item.isUnread && <span className="unread-dot" />}
                        {item.title}
                      </span>
                      <span className="whats-new-item__sub">
                        {item.type} • {item.subtitle}
                      </span>
                      <span className="whats-new-item__time">{item.releaseLabel}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`icon-ghost-btn ${rightSidebarOpen && rightSidebarTab === 'friends' ? 'is-active' : ''}`}
          onClick={() => openRightPanel('friends')}
          aria-label="Friend Activity"
          title="Friend Activity"
        >
          <FriendsIcon size={16} />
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
