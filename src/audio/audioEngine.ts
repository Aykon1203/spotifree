import { Track } from '../types';
import { EQ_BANDS, clampEqGain } from './eqPresets';
import { getAndroidBridge, serializeTrackForNative } from '../native/androidBridge';
import { getWebOfflineAudioBlob } from '../storage/offlineCache';
import { clampCrossfadeSec, gainDbToLinear } from '../state/statsLogic';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Dual-mode Web Audio engine:
 * 1. Plays real uploaded local audio files (.mp3/.wav/.ogg/.flac) via HTMLAudioElement + AnalyserNode.
 * 2. Synthesizes stereo polyphonic tracks (chords, arpeggio/melody lead, sub-bass, and drums)
 *    for built-in catalog tracks using Web Audio API lookahead scheduling.
 */
export class SpotiFreeAudioEngine {
  private ctx: AudioContext | null = null;
  private inputNode: GainNode | null = null;
  private normGainNode: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private htmlAudio: HTMLAudioElement | null = null;
  private htmlSourceNode: MediaElementAudioSourceNode | null = null;
  private loadedAudioUrl = '';
  private usingNativeAndroid = false;
  private pendingSeekSec: number | null = null;
  private stallRetryTimer: number | null = null;
  private retryCount = 0;
  private readonly maxRetries = 5;
  private webOfflineBlobUrls = new Map<string, string>();
  private webPrefetchController: AbortController | null = null;
  private lastPrefetchedTrackId = '';

  private normalizeVolume = true;
  private crossfadeSec = 0;
  private repeatTrackMode = false;
  private nextTrackForCrossfade: Track | null = null;
  private crossfadeAudio: HTMLAudioElement | null = null;
  private crossfadeTimerId: number | null = null;
  private crossfadeActive = false;

  private currentTrack: Track | null = null;
  private isPlaying = false;
  private volume = 0.78;
  private eqEnabled = false;
  private eqGains: number[] = [0, 0, 0, 0, 0];
  private positionSec = 0;
  private lastTickMs = 0;

  private stepIndex = 0;
  private nextNoteTime = 0;
  private timerId: number | null = null;
  private onEndedCallback: (() => void) | null = null;
  private onPlayStateChangeCallback: ((playing: boolean) => void) | null = null;
  private onCrossfadeTransitionCallback: ((track: Track) => void) | null = null;

  public setOnEnded(cb: () => void): void {
    this.onEndedCallback = cb;
  }

  public setOnPlayStateChange(cb: (playing: boolean) => void): void {
    this.onPlayStateChangeCallback = cb;
  }

  public setOnCrossfadeTransition(cb: (track: Track) => void): void {
    this.onCrossfadeTransitionCallback = cb;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.ctx.addEventListener('statechange', () => {
        if (
          this.isPlaying &&
          this.ctx &&
          (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')
        ) {
          void this.ctx.resume().catch(() => {});
        }
      });
      this.inputNode = this.ctx.createGain();
      this.inputNode.gain.value = 1;

      this.normGainNode = this.ctx.createGain();
      this.normGainNode.gain.value = this.getTrackNormMultiplier(this.currentTrack);

      this.eqFilters = EQ_BANDS.map((band, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type = band.type;
        filter.frequency.value = band.freq;
        if (band.type === 'peaking') {
          filter.Q.value = 1.0;
        }
        filter.gain.value = this.eqEnabled ? clampEqGain(this.eqGains[idx] ?? 0) : 0;
        return filter;
      });

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.5;
      this.limiter.knee.value = 6;
      this.limiter.ratio.value = 10;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.15;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.78;

      let prev: AudioNode = this.inputNode;
      for (const filter of this.eqFilters) {
        prev.connect(filter);
        prev = filter;
      }
      prev.connect(this.normGainNode);
      this.normGainNode.connect(this.limiter);
      this.limiter.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Create white-noise buffer for snare and hi-hats
      const length = this.ctx.sampleRate * 0.4;
      const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private clearStallRetry(): void {
    if (this.stallRetryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.stallRetryTimer);
      this.stallRetryTimer = null;
    }
  }

  private scheduleStreamRecovery(delayMs = 1200): void {
    if (!this.isPlaying || !this.currentTrack?.audioUrl || !this.htmlAudio) return;
    if (this.retryCount >= this.maxRetries) return;
    this.clearStallRetry();
    this.stallRetryTimer = window.setTimeout(() => {
      this.stallRetryTimer = null;
      if (!this.isPlaying || !this.currentTrack?.audioUrl || !this.htmlAudio) return;
      this.retryCount += 1;
      const resumeAt = Math.max(0, this.htmlAudio.currentTime || this.positionSec);
      this.positionSec = resumeAt;
      this.pendingSeekSec = resumeAt > 0 ? resumeAt : null;

      // Re-open the HTTP 206 audio stream cleanly from the interrupted timestamp
      this.htmlAudio.src = this.currentTrack.audioUrl;
      this.loadedAudioUrl = new URL(this.currentTrack.audioUrl, window.location.href).href;
      this.htmlAudio.load();
      void this.htmlAudio.play().catch(() => {
        if (this.isPlaying && this.retryCount < this.maxRetries) {
          this.scheduleStreamRecovery(Math.min(5000, delayMs * 1.6));
        }
      });
    }, delayMs);
  }

  private getTrackNormMultiplier(track: Track | null): number {
    if (!this.normalizeVolume || !track || typeof track.normGainDb !== 'number') return 1;
    return gainDbToLinear(track.normGainDb);
  }

  private applyNormalizationGain(): void {
    const mult = this.getTrackNormMultiplier(this.currentTrack);
    if (this.normGainNode && this.ctx) {
      this.normGainNode.gain.setTargetAtTime(mult, this.ctx.currentTime, 0.03);
    }
    if (this.htmlAudio && !this.htmlSourceNode && !this.crossfadeActive) {
      this.htmlAudio.volume = Math.max(0, Math.min(1, this.volume * Math.min(1, mult)));
    }
  }

  private cancelWebCrossfade(): void {
    this.crossfadeActive = false;
    if (this.crossfadeTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }
    if (this.crossfadeAudio) {
      try {
        this.crossfadeAudio.pause();
        this.crossfadeAudio.src = '';
        this.crossfadeAudio.remove();
      } catch {
        // Ignore cleanup errors
      }
      this.crossfadeAudio = null;
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
    if (this.htmlAudio && !this.htmlSourceNode) {
      const mult = this.getTrackNormMultiplier(this.currentTrack);
      this.htmlAudio.volume = Math.max(0, Math.min(1, this.volume * Math.min(1, mult)));
    }
  }

  private maybeStartWebCrossfade(): void {
    if (
      this.usingNativeAndroid ||
      this.crossfadeActive ||
      !this.isPlaying ||
      this.crossfadeSec <= 0 ||
      this.repeatTrackMode ||
      !this.htmlAudio ||
      !this.nextTrackForCrossfade?.audioUrl
    ) {
      return;
    }
    const dur =
      Number.isFinite(this.htmlAudio.duration) && this.htmlAudio.duration > 0
        ? this.htmlAudio.duration
        : this.currentTrack?.durationSec || 0;
    if (dur <= this.crossfadeSec + 2) return;
    const remaining = dur - this.htmlAudio.currentTime;
    if (remaining <= 0.35 || remaining > this.crossfadeSec) return;

    const incoming = this.nextTrackForCrossfade;
    const incomingUrl = this.webOfflineBlobUrls.get(incoming.id) || incoming.audioUrl!;
    const fadeDurationMs = Math.max(400, Math.round(remaining * 1000));

    this.crossfadeActive = true;
    const nextEl = document.createElement('audio');
    nextEl.preload = 'auto';
    nextEl.crossOrigin = 'anonymous';
    nextEl.setAttribute('playsinline', '');
    nextEl.style.display = 'none';
    nextEl.src = incomingUrl;
    nextEl.volume = 0;
    document.body?.appendChild(nextEl);
    this.crossfadeAudio = nextEl;

    const inBaseVol = Math.max(
      0,
      Math.min(1, this.volume * Math.min(1, this.getTrackNormMultiplier(incoming))),
    );
    const outBaseVol = Math.max(
      0,
      Math.min(1, this.volume * Math.min(1, this.getTrackNormMultiplier(this.currentTrack))),
    );

    const startedAt = performance.now();
    void nextEl.play().catch(() => {
      this.cancelWebCrossfade();
    });

    this.crossfadeTimerId = window.setInterval(() => {
      if (!this.crossfadeActive || !this.crossfadeAudio || !this.htmlAudio) {
        this.cancelWebCrossfade();
        return;
      }
      const p = Math.min(1, (performance.now() - startedAt) / fadeDurationMs);
      const outGain = Math.cos(p * Math.PI * 0.5);
      const inGain = Math.sin(p * Math.PI * 0.5);

      if (this.htmlSourceNode && this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume * outGain, this.ctx.currentTime, 0.02);
      } else {
        this.htmlAudio.volume = Math.max(0, Math.min(1, outBaseVol * outGain));
      }
      this.crossfadeAudio.volume = Math.max(0, Math.min(1, inBaseVol * inGain));

      if (p >= 1) {
        const promotedPos = this.crossfadeAudio.currentTime || 0;
        const promotedUrl = incomingUrl;
        this.cancelWebCrossfade();

        // Hand off seamlessly to primary <audio> element at the exact crossfaded timestamp
        this.currentTrack = incoming;
        this.positionSec = promotedPos;
        this.pendingSeekSec = promotedPos > 0 ? promotedPos : null;
        this.setupHtmlAudio(promotedUrl);
        if (this.htmlAudio) {
          if (this.htmlAudio.readyState >= 1) {
            this.pendingSeekSec = null;
            try {
              this.htmlAudio.currentTime = promotedPos;
            } catch {
              // Ignore
            }
          }
          this.applyNormalizationGain();
          void this.htmlAudio.play().catch(() => {});
        }
        this.onCrossfadeTransitionCallback?.(incoming);
      }
    }, 50);
  }

  public loadTrack(track: Track, autoPlay: boolean, startAtSec?: number): void {
    const sameTrack = this.currentTrack?.id === track.id;
    this.stopScheduler();
    this.clearStallRetry();
    this.cancelWebCrossfade();
    this.retryCount = 0;

    // Do NOT call htmlAudio.pause() when transitioning directly to the next track with autoPlay=true,
    // otherwise Android/iOS drops background Media Session audio focus between tracks!
    if (this.htmlAudio && (!autoPlay || !track.audioUrl)) {
      this.htmlAudio.pause();
    }

    const requestedPos =
      typeof startAtSec === 'number' && Number.isFinite(startAtSec) && startAtSec > 0
        ? Math.max(0, track.durationSec > 0 ? Math.min(track.durationSec - 0.25, startAtSec) : startAtSec)
        : 0;

    this.currentTrack = track;
    if (!sameTrack) {
      this.positionSec = requestedPos;
      this.pendingSeekSec = requestedPos > 0 ? requestedPos : null;
      this.stepIndex = 0;
    } else if (requestedPos > 0 && this.positionSec < 0.5) {
      this.positionSec = requestedPos;
      this.pendingSeekSec = requestedPos;
    }

    const nativeBridge = getAndroidBridge();
    if (nativeBridge && track.audioUrl && !track.audioUrl.startsWith('blob:')) {
      this.usingNativeAndroid = true;
      if (this.htmlAudio) {
        this.htmlAudio.pause();
      }
      this.pendingSeekSec = null;
      this.isPlaying = autoPlay;
      nativeBridge.setVolume(this.volume > 0 ? 1 : 0);
      nativeBridge.setEqualizer(this.eqEnabled, JSON.stringify(this.eqGains));
      nativeBridge.setVolumeNormalization?.(this.normalizeVolume);
      nativeBridge.setCrossfadeSec?.(this.crossfadeSec);
      nativeBridge.loadTrack(serializeTrackForNative(track), autoPlay, this.positionSec);
      return;
    }

    if (this.usingNativeAndroid) {
      nativeBridge?.pause();
      this.usingNativeAndroid = false;
    }

    if (track.audioUrl) {
      const cachedOfflineUrl = this.webOfflineBlobUrls.get(track.id);
      const effectiveUrl = cachedOfflineUrl || track.audioUrl;
      this.setupHtmlAudio(effectiveUrl);
      if (this.htmlAudio && !sameTrack) {
        if (this.htmlAudio.readyState >= 1) {
          this.pendingSeekSec = null;
          try {
            this.htmlAudio.currentTime = requestedPos;
          } catch {
            this.pendingSeekSec = requestedPos > 0 ? requestedPos : null;
          }
        }
      }

      // If not yet in memory map on web, check IndexedDB offline store lazily (enables offline playback in browser)
      if (!cachedOfflineUrl && !track.audioUrl.startsWith('blob:')) {
        const expectedTrackId = track.id;
        void getWebOfflineAudioBlob(expectedTrackId).then((blob) => {
          if (!blob) return;
          const objUrl = URL.createObjectURL(blob);
          this.webOfflineBlobUrls.set(expectedTrackId, objUrl);
          if (
            this.currentTrack?.id === expectedTrackId &&
            this.htmlAudio &&
            this.loadedAudioUrl !== objUrl &&
            this.htmlAudio.readyState < 2
          ) {
            const resumeAt = this.pendingSeekSec ?? this.positionSec;
            this.pendingSeekSec = resumeAt > 0 ? resumeAt : null;
            this.htmlAudio.src = objUrl;
            this.loadedAudioUrl = objUrl;
            this.htmlAudio.load();
            if (this.isPlaying) {
              void this.htmlAudio.play().catch(() => {});
            }
          }
        });
      }
    }

    if (autoPlay) {
      this.play();
    } else {
      this.isPlaying = false;
    }
  }

  private connectHtmlAudioToGraph(forceMobile = false): void {
    if (!this.htmlAudio || this.htmlSourceNode) return;
    const isMobileViewport =
      typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches;
    if (isMobileViewport && !forceMobile && !this.eqEnabled) return;

    const ctx = this.ensureContext();
    if (ctx && this.inputNode) {
      try {
        this.htmlSourceNode = ctx.createMediaElementSource(this.htmlAudio);
        this.htmlSourceNode.connect(this.inputNode);
        this.htmlAudio.volume = 1;
      } catch {
        // Fallback to native element output if already connected
      }
    }
  }

  private setupHtmlAudio(url: string): void {
    if (typeof window === 'undefined') return;
    if (!this.htmlAudio) {
      // Mount a single persistent <audio> element in the DOM so mobile browsers keep the
      // hardware media pipeline alive when the app is backgrounded or the screen turns off.
      const el = document.createElement('audio');
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.style.display = 'none';
      document.body?.appendChild(el);
      this.htmlAudio = el;

      this.htmlAudio.addEventListener('loadedmetadata', () => {
        if (this.pendingSeekSec !== null && this.htmlAudio) {
          const dur =
            Number.isFinite(this.htmlAudio.duration) && this.htmlAudio.duration > 0
              ? this.htmlAudio.duration
              : this.currentTrack?.durationSec || this.pendingSeekSec;
          const target = Math.max(0, Math.min(Math.max(0, dur - 0.25), this.pendingSeekSec));
          this.pendingSeekSec = null;
          this.positionSec = target;
          try {
            this.htmlAudio.currentTime = target;
          } catch {
            // Ignore seek before ready
          }
        }
      });

      this.htmlAudio.addEventListener('timeupdate', () => {
        if (this.htmlAudio && this.pendingSeekSec === null && Number.isFinite(this.htmlAudio.currentTime)) {
          this.positionSec = this.htmlAudio.currentTime;
          this.maybeStartWebCrossfade();
        }
      });

      this.htmlAudio.addEventListener('playing', () => {
        this.retryCount = 0;
        this.clearStallRetry();
        if (!this.isPlaying) {
          this.isPlaying = true;
          this.onPlayStateChangeCallback?.(true);
        }
      });

      this.htmlAudio.addEventListener('stalled', () => {
        if (this.isPlaying) {
          this.scheduleStreamRecovery(3000);
        }
      });

      this.htmlAudio.addEventListener('waiting', () => {
        if (this.isPlaying) {
          this.scheduleStreamRecovery(5500);
        }
      });

      this.htmlAudio.addEventListener('error', () => {
        if (this.isPlaying) {
          this.scheduleStreamRecovery(1500);
        }
      });

      this.htmlAudio.addEventListener('ended', () => {
        this.clearStallRetry();
        this.isPlaying = false;
        this.pendingSeekSec = null;
        this.onEndedCallback?.();
      });
    }
    const resolvedUrl = new URL(url, window.location.href).href;
    if (this.loadedAudioUrl !== resolvedUrl && this.htmlAudio.src !== resolvedUrl) {
      this.htmlAudio.src = url;
      this.loadedAudioUrl = resolvedUrl;
    }
    this.connectHtmlAudioToGraph(this.eqEnabled);
    this.applyNormalizationGain();
  }

  public setVolumeNormalization(enabled: boolean): void {
    this.normalizeVolume = Boolean(enabled);
    getAndroidBridge()?.setVolumeNormalization?.(this.normalizeVolume);
    this.applyNormalizationGain();
  }

  public setCrossfadeSec(sec: number): void {
    this.crossfadeSec = clampCrossfadeSec(sec);
    if (this.crossfadeSec === 0) {
      this.cancelWebCrossfade();
    }
    getAndroidBridge()?.setCrossfadeSec?.(this.crossfadeSec);
  }

  public syncNativeTrack(track: Track): void {
    this.currentTrack = track;
    this.positionSec = 0;
    this.pendingSeekSec = null;
    this.isPlaying = true;
    this.usingNativeAndroid = true;
  }

  public setOfflineBlobUrl(trackId: string, blob: Blob | null): void {
    const prev = this.webOfflineBlobUrls.get(trackId);
    if (prev) {
      URL.revokeObjectURL(prev);
      this.webOfflineBlobUrls.delete(trackId);
    }
    if (blob) {
      this.webOfflineBlobUrls.set(trackId, URL.createObjectURL(blob));
    }
  }

  public setNextTrack(track: Track | null): void {
    this.nextTrackForCrossfade = track;
    const nativeBridge = getAndroidBridge();
    if (nativeBridge) {
      if (track && track.audioUrl && !track.audioUrl.startsWith('blob:')) {
        nativeBridge.setNextTrack(serializeTrackForNative(track));
      } else {
        nativeBridge.setNextTrack('');
      }
      return;
    }

    // Web next-track pre-buffering: warm the first 512 KB range of the upcoming track
    if (this.webPrefetchController) {
      this.webPrefetchController.abort();
      this.webPrefetchController = null;
    }
    if (
      !track ||
      !track.audioUrl ||
      track.audioUrl.startsWith('blob:') ||
      this.webOfflineBlobUrls.has(track.id) ||
      this.lastPrefetchedTrackId === track.id
    ) {
      return;
    }
    this.lastPrefetchedTrackId = track.id;
    const ctrl = new AbortController();
    this.webPrefetchController = ctrl;
    void fetch(track.audioUrl, {
      headers: { Range: 'bytes=0-524287' },
      signal: ctrl.signal,
    }).catch(() => {});
  }

  public setRepeatTrack(repeatOne: boolean): void {
    this.repeatTrackMode = Boolean(repeatOne);
    getAndroidBridge()?.setRepeatTrack(this.repeatTrackMode);
  }

  public setEqualizer(enabled: boolean, gains: number[]): void {
    this.eqEnabled = Boolean(enabled);
    this.eqGains = EQ_BANDS.map((_, i) => clampEqGain(gains[i] ?? 0));

    const nativeBridge = getAndroidBridge();
    if (nativeBridge) {
      nativeBridge.setEqualizer(this.eqEnabled, JSON.stringify(this.eqGains));
    }

    if (this.eqEnabled && this.htmlAudio && !this.htmlSourceNode) {
      this.connectHtmlAudioToGraph(true);
    }

    if (this.ctx && this.eqFilters.length === EQ_BANDS.length) {
      const now = this.ctx.currentTime;
      this.eqFilters.forEach((filter, idx) => {
        const targetDb = this.eqEnabled ? this.eqGains[idx] : 0;
        filter.gain.setTargetAtTime(targetDb, now, 0.02);
      });
    }
  }

  public play(): void {
    if (!this.currentTrack) return;
    this.clearStallRetry();
    this.isPlaying = true;
    this.lastTickMs = performance.now();

    if (this.usingNativeAndroid) {
      const nativeBridge = getAndroidBridge();
      if (nativeBridge) {
        nativeBridge.setVolume(this.volume > 0 ? 1 : 0);
        nativeBridge.play();
        this.stopScheduler();
        return;
      }
    }

    if (this.currentTrack.audioUrl && this.htmlAudio) {
      // Avoid creating/resuming AudioContext on mobile unless EQ is active so the OS
      // hardware media pipeline stays active indefinitely in the background.
      if (this.htmlSourceNode || this.eqEnabled) {
        this.ensureContext();
      }
      this.connectHtmlAudioToGraph(this.eqEnabled);
      this.applyNormalizationGain();
      if (this.htmlSourceNode) {
        this.htmlAudio.volume = 1;
      }
      if (this.pendingSeekSec !== null && this.htmlAudio.readyState >= 1) {
        const target = this.pendingSeekSec;
        this.pendingSeekSec = null;
        try {
          this.htmlAudio.currentTime = target;
        } catch {
          // Will apply on metadata load
        }
      }
      void this.htmlAudio.play().catch(() => {
        if (this.isPlaying) {
          this.scheduleStreamRecovery(700);
        }
      });
      // Do NOT run the 25ms JS synth scheduler when playing real HTML5 audio (saves background CPU/battery)
      this.stopScheduler();
      return;
    }

    const ctx = this.ensureContext();
    if (ctx) {
      const sixteenthSec = 60 / this.currentTrack.bpm / 4;
      this.stepIndex = Math.floor(this.positionSec / sixteenthSec);
      this.nextNoteTime = ctx.currentTime + 0.03;
    }
    this.startProgressLoop();
  }

  public pause(): void {
    this.clearStallRetry();
    this.cancelWebCrossfade();
    this.isPlaying = false;
    if (this.usingNativeAndroid) {
      const nativeBridge = getAndroidBridge();
      if (nativeBridge) {
        const pos = nativeBridge.getPositionSec();
        if (typeof pos === 'number' && Number.isFinite(pos)) {
          this.positionSec = pos;
        }
        nativeBridge.pause();
      }
      this.stopScheduler();
      return;
    }
    if (this.htmlAudio && this.currentTrack?.audioUrl) {
      if (Number.isFinite(this.htmlAudio.currentTime)) {
        this.positionSec = this.htmlAudio.currentTime;
      }
      this.htmlAudio.pause();
    }
    this.stopScheduler();
  }

  public seek(timeSec: number): void {
    if (!this.currentTrack) return;
    this.cancelWebCrossfade();
    const clamped = Math.max(0, Math.min(this.currentTrack.durationSec, timeSec));
    this.positionSec = clamped;

    if (this.usingNativeAndroid) {
      getAndroidBridge()?.seekTo(clamped);
      return;
    }

    if (this.currentTrack.audioUrl && this.htmlAudio) {
      if (this.htmlAudio.readyState >= 1) {
        this.pendingSeekSec = null;
        this.htmlAudio.currentTime = clamped;
      } else {
        this.pendingSeekSec = clamped;
      }
      return;
    }

    const sixteenthSec = 60 / this.currentTrack.bpm / 4;
    this.stepIndex = Math.floor(clamped / sixteenthSec);
    if (this.ctx && this.isPlaying) {
      this.nextNoteTime = this.ctx.currentTime + 0.03;
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.usingNativeAndroid) {
      getAndroidBridge()?.setVolume(this.volume > 0 ? 1 : 0);
    }
    if (this.masterGain && this.ctx && !this.crossfadeActive) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
    if (this.htmlAudio && !this.htmlSourceNode && !this.crossfadeActive) {
      const mult = this.getTrackNormMultiplier(this.currentTrack);
      this.htmlAudio.volume = Math.max(0, Math.min(1, this.volume * Math.min(1, mult)));
    }
  }

  public getCurrentTime(): number {
    if (this.usingNativeAndroid) {
      const pos = getAndroidBridge()?.getPositionSec();
      if (typeof pos === 'number' && Number.isFinite(pos)) {
        this.positionSec = pos;
        return pos;
      }
      return this.positionSec;
    }
    if (this.pendingSeekSec !== null) {
      return this.pendingSeekSec;
    }
    if (this.currentTrack?.audioUrl && this.htmlAudio) {
      return this.htmlAudio.currentTime || this.positionSec;
    }
    return this.positionSec;
  }

  public getFrequencyBins(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying) {
      target.fill(0);
      return false;
    }
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  private stopScheduler(): void {
    if (this.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private startProgressLoop(): void {
    this.stopScheduler();
    if (typeof window === 'undefined') return;

    this.timerId = window.setInterval(() => {
      if (!this.isPlaying || !this.currentTrack) return;

      const nowMs = performance.now();
      const deltaSec = (nowMs - this.lastTickMs) / 1000;
      this.lastTickMs = nowMs;

      if (this.currentTrack.audioUrl && this.htmlAudio) {
        this.positionSec = this.htmlAudio.currentTime;
        return;
      }

      this.positionSec += deltaSec;
      if (this.positionSec >= this.currentTrack.durationSec) {
        this.positionSec = this.currentTrack.durationSec;
        this.isPlaying = false;
        this.stopScheduler();
        this.onEndedCallback?.();
        return;
      }

      if (this.ctx && this.masterGain) {
        const sixteenthSec = 60 / this.currentTrack.bpm / 4;
        while (this.nextNoteTime < this.ctx.currentTime + 0.12) {
          this.scheduleStep(this.currentTrack, this.stepIndex, this.nextNoteTime, sixteenthSec);
          this.nextNoteTime += sixteenthSec;
          this.stepIndex++;
        }
      }
    }, 25);
  }

  private scheduleStep(track: Track, step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.masterGain) return;

    const barStep = step % 16;
    const chordIdx = Math.floor(step / 16) % track.chords.length;
    const chord = track.chords[chordIdx];

    // 1. Warm Chord Pad on beat 1 (and offbeat stab for house)
    if (barStep === 0 || (track.synthPreset === 'house' && barStep === 6)) {
      const padDur = track.synthPreset === 'house' && barStep === 6 ? stepDur * 3 : stepDur * 15;
      this.triggerPadChord(track, chord, time, padDur);
    }

    // 2. Sub/Synth Bassline
    if (this.shouldPlayBass(track, barStep)) {
      const rootNote = track.rootMidi - 12 + chord[0];
      const octaveBump = barStep % 4 === 2 && track.synthPreset === 'synthwave' ? 12 : 0;
      this.triggerBass(track, rootNote + octaveBump, time, stepDur * 1.8);
    }

    // 3. Lead / Arpeggio Melody
    const melodyInterval = track.melody[step % track.melody.length];
    const playLead =
      track.synthPreset === 'ambient'
        ? barStep % 4 === 0
        : track.synthPreset === 'lofi' || track.synthPreset === 'neosoul'
          ? barStep % 2 === 0 && barStep !== 6 && barStep !== 14
          : barStep % 2 === 0 || barStep === 7 || barStep === 15;

    if (playLead) {
      this.triggerLead(track, track.rootMidi + melodyInterval, time, stepDur * 1.9);
    }

    // 4. Drum Kit
    this.scheduleDrums(track, barStep, time);
  }

  private shouldPlayBass(track: Track, barStep: number): boolean {
    switch (track.synthPreset) {
      case 'synthwave':
      case 'electro':
        return barStep % 2 === 0;
      case 'house':
        return barStep === 2 || barStep === 6 || barStep === 10 || barStep === 14 || barStep === 0;
      case 'ambient':
        return barStep === 0;
      default:
        return barStep === 0 || barStep === 6 || barStep === 10;
    }
  }

  private triggerPadChord(track: Track, chord: number[], time: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(
      track.synthPreset === 'lofi' ? 950 : track.synthPreset === 'ambient' ? 1200 : 1850,
      time,
    );

    const env = this.ctx.createGain();
    const peak = track.synthPreset === 'ambient' ? 0.085 : 0.06;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + Math.min(0.18, dur * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    filter.connect(env);
    env.connect(this.masterGain);

    const wave: OscillatorType =
      track.synthPreset === 'lofi' || track.synthPreset === 'neosoul'
        ? 'triangle'
        : track.synthPreset === 'ambient'
          ? 'sine'
          : 'sawtooth';

    chord.forEach((interval, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(midiToFreq(track.rootMidi + interval), time);
      osc.detune.setValueAtTime((idx - 1.5) * 6, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.02);
    });
  }

  private triggerBass(track: Track, midi: number, time: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = track.synthPreset === 'synthwave' || track.synthPreset === 'electro' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, time);
    filter.frequency.exponentialRampToValueAtTime(140, time + dur);

    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.16, time + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private triggerLead(track: Track, midi: number, time: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type =
      track.synthPreset === 'lofi' || track.synthPreset === 'ambient'
        ? 'sine'
        : track.synthPreset === 'neosoul' || track.synthPreset === 'jazzhop'
          ? 'triangle'
          : 'sawtooth';

    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(track.synthPreset === 'lofi' ? 1400 : 2800, time);
    filter.frequency.exponentialRampToValueAtTime(750, time + dur);

    env.gain.setValueAtTime(0.0005, time);
    env.gain.linearRampToValueAtTime(0.085, time + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private scheduleDrums(track: Track, barStep: number, time: number): void {
    if (track.drumStyle === 'ambient-pulse') {
      if (barStep === 0) this.triggerKick(time, 0.11);
      return;
    }

    const isFourOnFloor = track.drumStyle === 'four-on-floor' || track.drumStyle === 'synth-drive';
    if (isFourOnFloor) {
      if (barStep % 4 === 0) this.triggerKick(time, 0.22);
      if (barStep === 4 || barStep === 12) this.triggerSnare(time, 0.12);
      if (barStep % 2 === 1) this.triggerHiHat(time, 0.045);
    } else if (track.drumStyle === 'boom-bap' || track.drumStyle === 'breakbeat') {
      if (barStep === 0 || barStep === 7 || barStep === 10) this.triggerKick(time, 0.2);
      if (barStep === 4 || barStep === 12) this.triggerSnare(time, 0.11);
      if (barStep % 2 === 0) this.triggerHiHat(time, 0.035);
    } else {
      if (barStep === 0 || barStep === 8) this.triggerKick(time, 0.16);
      if (barStep === 4 || barStep === 12) this.triggerHiHat(time, 0.035);
    }
  }

  private triggerKick(time: number, gainPeak: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);

    env.gain.setValueAtTime(gainPeak, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.17);
  }

  private triggerSnare(time: number, gainPeak: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gainPeak, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.13);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(time);
    src.stop(time + 0.14);
  }

  private triggerHiHat(time: number, gainPeak: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6800, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gainPeak, time);
    env.gain.exponentialRampToValueAtTime(0.0008, time + 0.045);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(time);
    src.stop(time + 0.05);
  }
}
