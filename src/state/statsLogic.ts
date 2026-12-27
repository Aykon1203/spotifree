import type {
  ListeningPlayEvent,
  ListeningStatsRange,
  ListeningStatsSummary,
} from '../types';

export function clampNormGainDb(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.max(-12, Math.min(6, Math.round(db * 10) / 10));
}

export function gainDbToLinear(db: number): number {
  const clamped = clampNormGainDb(db);
  return Math.pow(10, clamped / 20);
}

export function clampCrossfadeSec(sec: number): number {
  if (!Number.isFinite(sec)) return 0;
  return Math.max(0, Math.min(12, Math.round(sec)));
}

export function partitionDuplicateTrackIds(
  existingTrackIds: string[],
  candidateTrackIds: string[],
): { duplicates: string[]; uniqueNew: string[] } {
  const existingSet = new Set(existingTrackIds);
  const duplicates: string[] = [];
  const uniqueNew: string[] = [];
  for (const id of candidateTrackIds) {
    if (existingSet.has(id)) {
      duplicates.push(id);
    } else {
      uniqueNew.push(id);
    }
  }
  return { duplicates, uniqueNew };
}

export function formatHourLabel(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h === 0) return '12 AM';
  if (h < 12) return `${h} AM`;
  if (h === 12) return '12 PM';
  return `${h - 12} PM`;
}

export function computeWrappedPersona(summary: ListeningStatsSummary): {
  title: string;
  tagline: string;
} {
  if (summary.totalPlays === 0) {
    return {
      title: 'Fresh Listener',
      tagline: 'Start spinning tracks to unlock your SpotiFree listening profile.',
    };
  }
  const topTrackShare =
    summary.topTracks[0] && summary.totalPlays > 0
      ? summary.topTracks[0].plays / summary.totalPlays
      : 0;
  const h = summary.peakHour;
  if (h >= 22 || h < 4) {
    return {
      title: 'The Midnight Audiophile',
      tagline: `Your peak vibe hits around ${formatHourLabel(h)} when the rest of the world is asleep.`,
    };
  }
  if (topTrackShare >= 0.22 && summary.totalPlays >= 5) {
    return {
      title: 'The Repeat Devotee',
      tagline: `When a track hits right, you lock it in — "${summary.topTracks[0].title}" carried your rotation.`,
    };
  }
  if (summary.uniqueTracks >= 20 && summary.uniqueTracks / Math.max(1, summary.totalPlays) >= 0.65) {
    return {
      title: 'The Crate Digger',
      tagline: `${summary.uniqueTracks} distinct songs across ${summary.totalPlays} plays — you love keeping things fresh.`,
    };
  }
  if (h >= 5 && h < 11) {
    return {
      title: 'The Early Bird',
      tagline: `You kick off your mornings with music around ${formatHourLabel(h)}.`,
    };
  }
  return {
    title: 'The Soundscape Curator',
    tagline: `Balanced rotation across ${summary.uniqueArtists} artists and ${Math.max(1, Math.round(summary.totalSeconds / 60))} minutes of ad-free music.`,
  };
}

export function aggregateLocalStats(
  events: ListeningPlayEvent[],
  range: ListeningStatsRange,
  nowMs = Date.now(),
): ListeningStatsSummary {
  let cutoff = 0;
  if (range === 'week') cutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
  else if (range === 'month') cutoff = nowMs - 30 * 24 * 60 * 60 * 1000;
  else if (range === 'year') cutoff = new Date(new Date(nowMs).getFullYear(), 0, 1).getTime();

  const filtered = cutoff > 0 ? events.filter((e) => e.ts >= cutoff) : events;
  const trackMap = new Map<string, { trackId: string; title: string; artistName: string; plays: number; listenedSec: number }>();
  const artistMap = new Map<string, { artistName: string; plays: number; listenedSec: number }>();
  const days = new Set<string>();
  const hourDistribution = new Array<number>(24).fill(0);
  let totalSeconds = 0;

  for (const ev of filtered) {
    totalSeconds += Math.max(0, ev.listenedSec);
    const t = trackMap.get(ev.trackId) || {
      trackId: ev.trackId,
      title: ev.title,
      artistName: ev.artistName,
      plays: 0,
      listenedSec: 0,
    };
    t.plays += 1;
    t.listenedSec += Math.max(0, ev.listenedSec);
    trackMap.set(ev.trackId, t);

    const aKey = ev.artistName.trim().toLowerCase() || 'local artist';
    const a = artistMap.get(aKey) || { artistName: ev.artistName, plays: 0, listenedSec: 0 };
    a.plays += 1;
    a.listenedSec += Math.max(0, ev.listenedSec);
    artistMap.set(aKey, a);

    const d = new Date(ev.ts);
    days.add(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
    hourDistribution[d.getHours()] += 1;
  }

  let peakHour = 12;
  let peakCount = -1;
  for (let h = 0; h < 24; h++) {
    if (hourDistribution[h] > peakCount) {
      peakCount = hourDistribution[h];
      peakHour = h;
    }
  }

  return {
    range,
    totalPlays: filtered.length,
    totalSeconds: Math.round(totalSeconds),
    uniqueTracks: trackMap.size,
    uniqueArtists: artistMap.size,
    activeDays: days.size,
    peakHour,
    hourDistribution,
    topTracks: Array.from(trackMap.values())
      .sort((a, b) => b.plays - a.plays || b.listenedSec - a.listenedSec)
      .slice(0, 15),
    topArtists: Array.from(artistMap.values())
      .sort((a, b) => b.plays - a.plays || b.listenedSec - a.listenedSec)
      .slice(0, 10),
    recentPlays: [...filtered].sort((a, b) => b.ts - a.ts).slice(0, 30),
  };
}
