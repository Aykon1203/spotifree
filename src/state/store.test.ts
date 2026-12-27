import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Album, Artist, Playlist, Track } from '../types.ts';
import { EQ_BANDS, EQ_PRESETS, clampEqGain, getPresetGains } from '../audio/eqPresets.ts';
import {
  aggregateLocalStats,
  clampCrossfadeSec,
  clampNormGainDb,
  computeWrappedPersona,
  gainDbToLinear,
  partitionDuplicateTrackIds,
} from './statsLogic.ts';
import { getActiveLyricIndex, parseLrc, splitPlainLyrics } from './lyricsLogic.ts';
import {
  buildPlaybackOrder,
  computeNextTrackOutcome,
  formatDuration,
  reorderList,
  searchCatalog,
} from './playerLogic.ts';

const SAMPLE_TRACKS: Track[] = [
  {
    id: 'nas-1',
    title: 'Night Drive',
    artistId: 'artist-local-artist',
    artistName: 'Local Artist',
    albumId: 'album-synth-sessions',
    albumTitle: 'Synth Sessions',
    durationSec: 210,
    genre: 'Synthwave',
    plays: 0,
    addedAt: 'Today',
    color: '#1db954',
    secondaryColor: '#006450',
    bpm: 118,
    rootMidi: 57,
    scale: 'minor',
    synthPreset: 'synthwave',
    lyrics: [],
    isLocalFile: true,
  },
  {
    id: 'nas-2',
    title: 'Morning Coffee',
    artistId: 'artist-chill-beats',
    artistName: 'Chill Beats',
    albumId: 'album-lo-fi-tapes',
    albumTitle: 'Lo-Fi Tapes',
    durationSec: 165,
    genre: 'Lo-Fi',
    plays: 0,
    addedAt: 'Today',
    color: '#2563eb',
    secondaryColor: '#1e3a8a',
    bpm: 84,
    rootMidi: 60,
    scale: 'major',
    synthPreset: 'lofi',
    lyrics: [],
    isLocalFile: true,
  },
];

const SAMPLE_ARTISTS: Artist[] = [
  {
    id: 'artist-local-artist',
    name: 'Local Artist',
    verified: false,
    monthlyListeners: 0,
    followers: 0,
    bio: '',
    genres: ['Synthwave'],
    color: '#1db954',
    secondaryColor: '#006450',
    topCity: '',
  },
  {
    id: 'artist-chill-beats',
    name: 'Chill Beats',
    verified: false,
    monthlyListeners: 0,
    followers: 0,
    bio: '',
    genres: ['Lo-Fi'],
    color: '#2563eb',
    secondaryColor: '#1e3a8a',
    topCity: '',
  },
];

const SAMPLE_ALBUMS: Album[] = [
  {
    id: 'album-synth-sessions',
    title: 'Synth Sessions',
    artistId: 'artist-local-artist',
    artistName: 'Local Artist',
    year: 2026,
    type: 'Album',
    color: '#1db954',
    secondaryColor: '#006450',
    patternSeed: 1,
    trackIds: ['nas-1'],
  },
];

const SAMPLE_PLAYLISTS: Playlist[] = [
  {
    id: 'custom-1',
    title: 'Late Night Synthwave',
    description: 'My uploaded synthwave tracks',
    owner: 'You',
    color: '#7c3aed',
    secondaryColor: '#181818',
    patternSeed: 3,
    trackIds: ['nas-1'],
    followersCount: 0,
    isCustom: true,
  },
];

describe('SpotiFree playback, queue, and catalog search logic', () => {
  it('formats track durations accurately into m:ss', () => {
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(9), '0:09');
    assert.equal(formatDuration(65), '1:05');
    assert.equal(formatDuration(196.8), '3:16');
    assert.equal(formatDuration(-4), '0:00');
  });

  it('keeps currentTrackId at index 0 when shuffling playback order', () => {
    const base = ['nas-01', 'nas-02', 'nas-03', 'nas-04', 'nas-05'];
    const unshuffled = buildPlaybackOrder(base, 'nas-03', false);
    assert.deepEqual(unshuffled, base);

    const shuffled = buildPlaybackOrder(base, 'nas-03', true, () => 0.25);
    assert.equal(shuffled[0], 'nas-03');
    assert.equal(shuffled.length, base.length);
    assert.deepEqual([...shuffled].sort(), [...base].sort());
  });

  it('prioritizes FIFO user queue over context tracks unless auto-advancing in repeat-track mode', () => {
    const repOne = computeNextTrackOutcome({
      currentTrackId: 'nas-01',
      playbackOrder: ['nas-01', 'nas-02'],
      userQueue: ['nas-99'],
      repeatMode: 'track',
      autoAdvance: true,
    });
    assert.equal(repOne.nextTrackId, 'nas-01');
    assert.deepEqual(repOne.remainingUserQueue, ['nas-99']);
    assert.equal(repOne.shouldPlay, true);

    const manualQueue = computeNextTrackOutcome({
      currentTrackId: 'nas-01',
      playbackOrder: ['nas-01', 'nas-02'],
      userQueue: ['nas-10', 'nas-11'],
      repeatMode: 'track',
      autoAdvance: false,
    });
    assert.equal(manualQueue.nextTrackId, 'nas-10');
    assert.deepEqual(manualQueue.remainingUserQueue, ['nas-11']);
    assert.equal(manualQueue.shouldPlay, true);
  });

  it('stops at end of context when repeat is off on auto-advance, and wraps when repeat is context', () => {
    const endStop = computeNextTrackOutcome({
      currentTrackId: 'nas-02',
      playbackOrder: ['nas-01', 'nas-02'],
      userQueue: [],
      repeatMode: 'off',
      autoAdvance: true,
    });
    assert.equal(endStop.nextTrackId, 'nas-01');
    assert.equal(endStop.shouldPlay, false);

    const endWrap = computeNextTrackOutcome({
      currentTrackId: 'nas-02',
      playbackOrder: ['nas-01', 'nas-02'],
      userQueue: [],
      repeatMode: 'context',
      autoAdvance: true,
    });
    assert.equal(endWrap.nextTrackId, 'nas-01');
    assert.equal(endWrap.shouldPlay, true);
  });

  it('searches across tracks, artists, albums, and playlists case-insensitively', () => {
    const res = searchCatalog(
      'synthwave',
      SAMPLE_TRACKS,
      SAMPLE_ARTISTS,
      SAMPLE_ALBUMS,
      SAMPLE_PLAYLISTS,
    );
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].title, 'Night Drive');
    assert.ok(res.artists.some((a) => a.name === 'Local Artist'));
    assert.ok(res.playlists.some((p) => p.id === 'custom-1'));
  });

  it('reorders queue items accurately without mutating the original list', () => {
    const orig = ['a', 'b', 'c', 'd'];
    assert.deepEqual(reorderList(orig, 0, 2), ['b', 'c', 'a', 'd']);
    assert.deepEqual(reorderList(orig, 3, 1), ['a', 'd', 'b', 'c']);
    assert.deepEqual(reorderList(orig, 1, 1), orig);
    assert.deepEqual(reorderList(orig, -1, 2), orig);
    assert.deepEqual(orig, ['a', 'b', 'c', 'd']);
  });
});

describe('SpotiFree LRC synced & plain lyrics helpers', () => {
  it('parses [mm:ss.xx] and multi-timestamp LRC lines sorted chronologically', () => {
    const lrc = [
      '[ar:Test Artist]',
      '[ti:Test Song]',
      '[00:12.50][01:02.25]Chorus line',
      '[00:05.10]First verse',
      '[00:20.00]   ',
      '[00:25.125]Third line with ms',
    ].join('\n');

    const lines = parseLrc(lrc);
    assert.equal(lines.length, 4);
    assert.deepEqual(lines[0], { timeSec: 5.1, text: 'First verse' });
    assert.deepEqual(lines[1], { timeSec: 12.5, text: 'Chorus line' });
    assert.deepEqual(lines[2], { timeSec: 25.125, text: 'Third line with ms' });
    assert.deepEqual(lines[3], { timeSec: 62.25, text: 'Chorus line' });
  });

  it('resolves the active lyric index accurately against playback time', () => {
    const lines = parseLrc('[00:05.00]Line 1\n[00:10.50]Line 2\n[00:15.00]Line 3');
    assert.equal(getActiveLyricIndex(lines, 2.0), -1);
    assert.equal(getActiveLyricIndex(lines, 5.0), 0);
    assert.equal(getActiveLyricIndex(lines, 10.49), 0);
    assert.equal(getActiveLyricIndex(lines, 10.5), 1);
    assert.equal(getActiveLyricIndex(lines, 42.0), 2);
  });

  it('normalizes plain lyrics and collapses repeated blank lines', () => {
    const plain = '\n\nLine A\nLine B\n\n\nLine C\n\n';
    assert.deepEqual(splitPlainLyrics(plain), ['Line A', 'Line B', '', 'Line C']);
    assert.deepEqual(splitPlainLyrics(null), []);
  });
});

describe('SpotiFree 5-band equalizer presets', () => {
  it('provides 5 bands and valid preset curves within [-12, +12] dB', () => {
    assert.equal(EQ_BANDS.length, 5);
    assert.ok(EQ_PRESETS.some((p) => p.id === 'bass'));
    assert.ok(EQ_PRESETS.some((p) => p.id === 'vocal'));
    for (const preset of EQ_PRESETS) {
      assert.equal(preset.gains.length, 5);
      for (const db of preset.gains) {
        assert.ok(db >= -12 && db <= 12);
      }
    }
    assert.deepEqual(getPresetGains('flat'), [0, 0, 0, 0, 0]);
    assert.equal(clampEqGain(19), 12);
    assert.equal(clampEqGain(-25), -12);
    assert.equal(clampEqGain(3.3), 3.5);
  });
});

describe('SpotiFree normalization, crossfade, duplicate detection, and stats', () => {
  it('clamps loudness gain to [-12, +6] dB and converts to linear amplitude', () => {
    assert.equal(clampNormGainDb(-20), -12);
    assert.equal(clampNormGainDb(12), 6);
    assert.equal(clampNormGainDb(-6), -6);
    assert.ok(Math.abs(gainDbToLinear(0) - 1) < 0.001);
    assert.ok(Math.abs(gainDbToLinear(-6) - 0.5012) < 0.01);
    assert.equal(clampCrossfadeSec(-3), 0);
    assert.equal(clampCrossfadeSec(18), 12);
    assert.equal(clampCrossfadeSec(5.6), 6);
  });

  it('partitions duplicate and newly added track IDs for playlist warnings', () => {
    const res = partitionDuplicateTrackIds(['a', 'b', 'c'], ['b', 'd', 'a', 'e']);
    assert.deepEqual(res.duplicates, ['b', 'a']);
    assert.deepEqual(res.uniqueNew, ['d', 'e']);
  });

  it('aggregates listening stats by range and computes a Wrapped persona', () => {
    const now = new Date('2026-12-26T23:30:00Z').getTime();
    const events = [
      { trackId: 't1', title: 'Track 1', artistName: 'Artist A', listenedSec: 200, ts: now - 1000 },
      { trackId: 't1', title: 'Track 1', artistName: 'Artist A', listenedSec: 210, ts: now - 3600 * 1000 },
      { trackId: 't2', title: 'Track 2', artistName: 'Artist B', listenedSec: 180, ts: now - 40 * 86400 * 1000 },
    ];
    const week = aggregateLocalStats(events, 'week', now);
    assert.equal(week.totalPlays, 2);
    assert.equal(week.topTracks[0].trackId, 't1');
    assert.equal(week.topTracks[0].plays, 2);

    const all = aggregateLocalStats(events, 'all', now);
    assert.equal(all.totalPlays, 3);
    assert.equal(all.uniqueTracks, 2);
    assert.equal(all.uniqueArtists, 2);
    const persona = computeWrappedPersona(all);
    assert.ok(persona.title.length > 0 && persona.tagline.length > 0);
  });
});
