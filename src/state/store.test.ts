import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALBUMS, ARTISTS, CURATED_PLAYLISTS, TRACKS } from '../data/catalog.ts';
import {
  buildPlaybackOrder,
  computeNextTrackOutcome,
  formatDuration,
  searchCatalog,
} from './playerLogic.ts';

describe('SpotiFree playback, queue, and catalog search logic', () => {
  it('formats track durations accurately into m:ss', () => {
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(9), '0:09');
    assert.equal(formatDuration(65), '1:05');
    assert.equal(formatDuration(196.8), '3:16');
    assert.equal(formatDuration(-4), '0:00');
  });

  it('keeps currentTrackId at index 0 when shuffling playback order', () => {
    const base = ['trk-01', 'trk-02', 'trk-03', 'trk-04', 'trk-05'];
    const unshuffled = buildPlaybackOrder(base, 'trk-03', false);
    assert.deepEqual(unshuffled, base);

    const shuffled = buildPlaybackOrder(base, 'trk-03', true, () => 0.25);
    assert.equal(shuffled[0], 'trk-03');
    assert.equal(shuffled.length, base.length);
    assert.deepEqual([...shuffled].sort(), [...base].sort());
  });

  it('prioritizes FIFO user queue over context tracks unless auto-advancing in repeat-track mode', () => {
    // Repeat-track on autoAdvance repeats current track before touching queue
    const repOne = computeNextTrackOutcome({
      currentTrackId: 'trk-01',
      playbackOrder: ['trk-01', 'trk-02'],
      userQueue: ['trk-99'],
      repeatMode: 'track',
      autoAdvance: true,
    });
    assert.equal(repOne.nextTrackId, 'trk-01');
    assert.deepEqual(repOne.remainingUserQueue, ['trk-99']);
    assert.equal(repOne.shouldPlay, true);

    // Manual skip forward consumes userQueue FIFO even if repeatMode === 'track'
    const manualQueue = computeNextTrackOutcome({
      currentTrackId: 'trk-01',
      playbackOrder: ['trk-01', 'trk-02'],
      userQueue: ['trk-10', 'trk-11'],
      repeatMode: 'track',
      autoAdvance: false,
    });
    assert.equal(manualQueue.nextTrackId, 'trk-10');
    assert.deepEqual(manualQueue.remainingUserQueue, ['trk-11']);
    assert.equal(manualQueue.shouldPlay, true);
  });

  it('stops at end of context when repeat is off on auto-advance, and wraps when repeat is context', () => {
    const endStop = computeNextTrackOutcome({
      currentTrackId: 'trk-02',
      playbackOrder: ['trk-01', 'trk-02'],
      userQueue: [],
      repeatMode: 'off',
      autoAdvance: true,
    });
    assert.equal(endStop.nextTrackId, 'trk-01');
    assert.equal(endStop.shouldPlay, false);

    const endWrap = computeNextTrackOutcome({
      currentTrackId: 'trk-02',
      playbackOrder: ['trk-01', 'trk-02'],
      userQueue: [],
      repeatMode: 'context',
      autoAdvance: true,
    });
    assert.equal(endWrap.nextTrackId, 'trk-01');
    assert.equal(endWrap.shouldPlay, true);
  });

  it('searches across tracks, artists, albums, and playlists case-insensitively', () => {
    const res = searchCatalog('synthwave', TRACKS, ARTISTS, ALBUMS, CURATED_PLAYLISTS);
    assert.ok(res.tracks.length >= 3);
    assert.ok(res.artists.some((a) => a.name === 'Neon Harbor'));
    assert.ok(res.playlists.some((p) => p.id === 'pl-midnight-synthwave'));
  });
});
