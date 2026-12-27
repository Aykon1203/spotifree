import { Track } from '../types';

export interface SpotiFreeAndroidBridge {
  isNative(): boolean;
  getServerUrl(): string;
  openServerSettings(): void;
  setCastingActive(active: boolean): void;
  haptic(style: 'light' | 'medium' | 'heavy'): void;
  loadTrack(trackJson: string, autoPlay: boolean, startSec: number): void;
  setNextTrack(trackJson: string): void;
  play(): void;
  pause(): void;
  seekTo(sec: number): void;
  setVolume(vol: number): void;
  setRepeatTrack(repeatOne: boolean): void;
  setEqualizer(enabled: boolean, bandsJson: string): void;
  setVolumeNormalization?: (enabled: boolean) => void;
  setCrossfadeSec?: (sec: number) => void;
  syncAutoLibrary?: (json: string) => void;
  getPositionSec(): number;
  getDurationSec(): number;
  isPlaying(): boolean;
  getCurrentTrackId(): string;
  getDownloadedTrackIds?: () => string;
  isTrackDownloaded?: (trackId: string) => boolean;
  downloadTrack?: (trackId: string, url: string) => void;
  removeDownloadedTrack?: (trackId: string) => boolean;
}

export type NativeAndroidEventType =
  | 'playState'
  | 'trackTransition'
  | 'trackEnded'
  | 'remoteNext'
  | 'remotePrev'
  | 'volumeStep'
  | 'playbackError'
  | 'downloadProgress';

export interface NativeAndroidEventPayload {
  playing?: boolean;
  trackId?: string;
  autoAdvance?: boolean;
  delta?: number;
  message?: string;
  status?: 'done' | 'error';
}

declare global {
  interface Window {
    SpotiFreeAndroid?: SpotiFreeAndroidBridge;
    __spotifreeNativeEvent?: (
      type: NativeAndroidEventType,
      detail: NativeAndroidEventPayload,
    ) => void;
    __spotifreeHandleBack?: () => boolean;
  }
}

export function getAndroidBridge(): SpotiFreeAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.SpotiFreeAndroid;
  if (!bridge || typeof bridge.isNative !== 'function') return null;
  try {
    return bridge.isNative() ? bridge : null;
  } catch {
    return null;
  }
}

export function isNativeAndroidApp(): boolean {
  return getAndroidBridge() !== null;
}

export function triggerNativeHaptic(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      bridge.haptic(style);
      return;
    } catch {
      // Fall through to Web Vibration API
    }
  }
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(style === 'heavy' ? 20 : style === 'medium' ? 14 : 8);
    } catch {
      // Ignore unsupported vibration
    }
  }
}

export function setNativeCastingActive(active: boolean): void {
  try {
    getAndroidBridge()?.setCastingActive(Boolean(active));
  } catch {
    // Ignore bridge error
  }
}

export function openNativeServerSettings(): void {
  try {
    getAndroidBridge()?.openServerSettings();
  } catch {
    // Ignore bridge error
  }
}

export function resolveAbsoluteUrl(url?: string): string {
  if (!url) return '';
  if (typeof window === 'undefined') return url;
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

export function serializeTrackForNative(track: Track): string {
  return JSON.stringify({
    id: track.id,
    url: resolveAbsoluteUrl(track.audioUrl),
    title: track.title,
    artist: track.featuring ? `${track.artistName}, ${track.featuring}` : track.artistName,
    album: track.albumTitle,
    coverUrl: resolveAbsoluteUrl(track.coverUrl),
    durationSec: track.durationSec || 0,
    normGainDb: typeof track.normGainDb === 'number' ? track.normGainDb : 0,
  });
}
