import React from 'react';
import { FolderIcon, HeartFilledIcon } from './Icons';
import type { Playlist, Track } from '../types';

export interface MosaicTile {
  imageUrl?: string;
  color: string;
  secondaryColor?: string;
}

export function resolvePlaylistCover(
  playlist: Playlist,
  getTrack: (id: string) => Track | undefined,
): {
  variant: 'default' | 'mosaic';
  imageUrl?: string;
  mosaicTiles?: MosaicTile[];
} {
  if (playlist.coverUrl) {
    return { variant: 'default', imageUrl: playlist.coverUrl };
  }

  const tracks = playlist.trackIds
    .map((id) => getTrack(id))
    .filter((t): t is Track => Boolean(t));

  if (tracks.length === 1 && tracks[0].coverUrl) {
    return { variant: 'default', imageUrl: tracks[0].coverUrl };
  }

  if (tracks.length >= 2) {
    const firstFour = tracks.slice(0, 4);
    const tiles: MosaicTile[] = [];
    for (let i = 0; i < 4; i++) {
      const trk = firstFour[i];
      if (trk) {
        tiles.push({
          imageUrl: trk.coverUrl,
          color: trk.color,
          secondaryColor: trk.secondaryColor,
        });
      } else {
        tiles.push({
          color: '#242424',
          secondaryColor: '#161616',
        });
      }
    }
    return { variant: 'mosaic', mosaicTiles: tiles };
  }

  return { variant: 'default' };
}

interface CoverArtProps {
  variant?: 'default' | 'liked' | 'local' | 'artist' | 'mosaic';
  imageUrl?: string;
  color: string;
  secondaryColor?: string;
  seed?: number;
  title?: string;
  subtitle?: string;
  mosaicColors?: string[];
  mosaicTiles?: MosaicTile[];
  rounded?: 'sm' | 'md' | 'full';
  size?: number | string;
  className?: string;
}

function withThumbSize(url: string | undefined, size: number | string): string | undefined {
  if (!url) return undefined;
  if (!url.startsWith('/api/nas/cover/') && !url.startsWith('/api/nas/playlist-cover/')) {
    return url;
  }
  const tier = typeof size === 'number' && size <= 96 ? 'sm' : 'md';
  return url.includes('?') ? `${url}&size=${tier}` : `${url}?size=${tier}`;
}

export const CoverArt: React.FC<CoverArtProps> = ({
  variant = 'default',
  imageUrl,
  color,
  secondaryColor = '#191414',
  seed = 1,
  title,
  subtitle,
  mosaicColors,
  mosaicTiles,
  rounded = 'sm',
  size = '100%',
  className = '',
}) => {
  const borderRadius =
    rounded === 'full' ? '50%' : rounded === 'md' ? '8px' : '4px';

  if (imageUrl) {
    const sizedUrl = withThumbSize(imageUrl, size) || imageUrl;
    return (
      <div
        className={`cover-art cover-art--img ${className}`}
        style={{
          width: size,
          height: size,
          borderRadius,
          overflow: 'hidden',
          backgroundColor: secondaryColor,
        }}
      >
        <img
          src={sizedUrl}
          alt={title || 'Cover art'}
          loading="lazy"
          decoding="async"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      </div>
    );
  }

  if (variant === 'liked') {
    return (
      <div
        className={`cover-art cover-art--liked ${className}`}
        style={{
          width: size,
          height: size,
          borderRadius,
          background: 'linear-gradient(135deg, #450af5 0%, #8e8ee5 55%, #c4efd9 100%)',
        }}
      >
        <HeartFilledIcon size={24} className="cover-art__center-icon" />
      </div>
    );
  }

  if (variant === 'local') {
    return (
      <div
        className={`cover-art cover-art--local ${className}`}
        style={{
          width: size,
          height: size,
          borderRadius,
          background: 'linear-gradient(135deg, #006450 0%, #1db954 100%)',
        }}
      >
        <FolderIcon size={24} className="cover-art__center-icon" />
      </div>
    );
  }

  if (variant === 'mosaic' && mosaicTiles && mosaicTiles.length >= 4) {
    return (
      <div
        className={`cover-art cover-art--mosaic ${className}`}
        style={{
          width: size,
          height: size,
          borderRadius,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gridTemplateRows: '1fr 1fr',
          overflow: 'hidden',
          backgroundColor: '#181818',
        }}
      >
        {mosaicTiles.slice(0, 4).map((tile, idx) =>
          tile.imageUrl ? (
            <img
              key={idx}
              src={withThumbSize(tile.imageUrl, 64) || tile.imageUrl}
              alt=""
              loading="lazy"
              decoding="async"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <div
              key={idx}
              style={{
                background: `linear-gradient(${120 + idx * 45}deg, ${tile.color}, ${tile.secondaryColor || '#121212'})`,
                position: 'relative',
              }}
            >
              <svg viewBox="0 0 40 40" width="100%" height="100%">
                <circle cx={20} cy={20} r={8 + (idx % 3) * 3} fill="rgba(255,255,255,0.14)" />
              </svg>
            </div>
          ),
        )}
      </div>
    );
  }

  if (variant === 'mosaic' && mosaicColors && mosaicColors.length >= 4) {
    return (
      <div
        className={`cover-art cover-art--mosaic ${className}`}
        style={{
          width: size,
          height: size,
          borderRadius,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gridTemplateRows: '1fr 1fr',
          overflow: 'hidden',
        }}
      >
        {mosaicColors.slice(0, 4).map((c, idx) => (
          <div
            key={idx}
            style={{
              background: `linear-gradient(${120 + idx * 45}deg, ${c}, #121212)`,
              position: 'relative',
            }}
          >
            <svg viewBox="0 0 40 40" width="100%" height="100%">
              <circle cx={20} cy={20} r={8 + (idx % 3) * 3} fill="rgba(255,255,255,0.16)" />
            </svg>
          </div>
        ))}
      </div>
    );
  }

  const patternIndex = Math.abs(seed) % 6;
  const gradId = `grad-${seed}-${color.replace('#', '')}`;

  return (
    <div
      className={`cover-art ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius,
        overflow: 'hidden',
        position: 'relative',
        background: `linear-gradient(145deg, ${color} 0%, ${secondaryColor} 100%)`,
      }}
    >
      <svg
        viewBox="0 0 160 160"
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={secondaryColor} />
          </linearGradient>
        </defs>
        <rect width="160" height="160" fill={`url(#${gradId})`} />

        {patternIndex === 0 && (
          <>
            <circle cx="120" cy="40" r="62" fill="rgba(255,255,255,0.14)" />
            <circle cx="42" cy="125" r="54" fill="rgba(0,0,0,0.28)" />
            <circle cx="80" cy="80" r="32" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5" />
            <circle cx="80" cy="80" r="9" fill="rgba(255,255,255,0.65)" />
          </>
        )}

        {patternIndex === 1 && (
          <>
            <polygon points="0,160 80,22 160,160" fill="rgba(0,0,0,0.26)" />
            <polygon points="24,160 80,58 136,160" fill="rgba(255,255,255,0.16)" />
            <line x1="0" y1="112" x2="160" y2="92" stroke="rgba(255,255,255,0.45)" strokeWidth="3" />
          </>
        )}

        {patternIndex === 2 && (
          <>
            {[24, 44, 64, 84, 104].map((r, i) => (
              <circle
                key={r}
                cx="80"
                cy="145"
                r={r}
                fill="none"
                stroke={`rgba(255,255,255,${0.42 - i * 0.06})`}
                strokeWidth="4"
              />
            ))}
            <circle cx="80" cy="48" r="22" fill="rgba(255,255,255,0.28)" />
          </>
        )}

        {patternIndex === 3 && (
          <>
            <rect x="20" y="20" width="54" height="54" rx="10" fill="rgba(255,255,255,0.2)" />
            <rect x="86" y="20" width="54" height="120" rx="27" fill="rgba(0,0,0,0.28)" />
            <circle cx="47" cy="113" r="27" fill="rgba(255,255,255,0.34)" />
          </>
        )}

        {patternIndex === 4 && (
          <>
            <path
              d="M0 95 Q 40 50, 80 95 T 160 95 L 160 160 L 0 160 Z"
              fill="rgba(0,0,0,0.32)"
            />
            <path
              d="M0 118 Q 45 78, 90 118 T 160 112 L 160 160 L 0 160 Z"
              fill="rgba(255,255,255,0.18)"
            />
            <circle cx="116" cy="46" r="18" fill="rgba(255,255,255,0.5)" />
          </>
        )}

        {patternIndex === 5 && (
          <>
            <g transform="rotate(-18 80 80)">
              {[0, 1, 2, 3, 4].map((idx) => (
                <rect
                  key={idx}
                  x={-20 + idx * 42}
                  y="-20"
                  width="22"
                  height="200"
                  fill={idx % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.22)'}
                />
              ))}
            </g>
            <circle cx="80" cy="80" r="36" fill="rgba(18,18,18,0.45)" />
          </>
        )}

        {variant === 'artist' && (
          <>
            <circle cx="80" cy="62" r="24" fill="rgba(255,255,255,0.75)" />
            <path d="M36 148 C36 108, 124 108, 124 148" fill="rgba(255,255,255,0.65)" />
          </>
        )}

        {title && variant !== 'artist' && (
          <g>
            <text
              x="14"
              y="134"
              fill="rgba(255,255,255,0.94)"
              fontSize="16"
              fontWeight="800"
              fontFamily="system-ui, -apple-system, sans-serif"
              letterSpacing="-0.4"
            >
              {title.slice(0, 16)}
            </text>
            {subtitle && (
              <text
                x="14"
                y="149"
                fill="rgba(255,255,255,0.68)"
                fontSize="10"
                fontWeight="600"
                fontFamily="system-ui, -apple-system, sans-serif"
                letterSpacing="0.5"
              >
                {subtitle.toUpperCase().slice(0, 22)}
              </text>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};
