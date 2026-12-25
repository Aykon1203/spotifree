import type { LyricLine } from '../types.ts';

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const LRC_OFFSET_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;

/**
 * Parses standard LRC synced lyrics (`[mm:ss.xx]` or `[mm:ss.xxx]`, including
 * multiple timestamps per line and optional `[offset:ms]` headers) into sorted LyricLine entries.
 */
export function parseLrc(lrcText: string | null | undefined): LyricLine[] {
  if (!lrcText || typeof lrcText !== 'string') return [];

  const parsed: LyricLine[] = [];
  let offsetSec = 0;

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = LRC_OFFSET_RE.exec(trimmed);
    if (offsetMatch) {
      offsetSec = Number(offsetMatch[1]) / 1000;
      continue;
    }

    LRC_TIMESTAMP_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = LRC_TIMESTAMP_RE.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const frac = match[3] ? Number(`0.${match[3]}`) : 0;
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
        timestamps.push(Math.max(0, mins * 60 + secs + frac + offsetSec));
      }
    }

    if (timestamps.length === 0) continue;

    const text = trimmed.replace(LRC_TIMESTAMP_RE, '').trim();
    if (!text) continue;

    for (const timeSec of timestamps) {
      parsed.push({ timeSec, text });
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed;
}

/**
 * Returns the index of the currently active synced lyric line for `progressSec`,
 * or -1 before the first lyric line starts.
 */
export function getActiveLyricIndex(lines: LyricLine[], progressSec: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (progressSec >= lines[i].timeSec) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Splits plain (unsynced) lyrics into renderable lines while collapsing excessive blank runs.
 */
export function splitPlainLyrics(plainText: string | null | undefined): string[] {
  if (!plainText || typeof plainText !== 'string') return [];
  const raw = plainText.split(/\r?\n/).map((line) => line.trim());
  const out: string[] = [];
  for (const line of raw) {
    if (line === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out;
}
