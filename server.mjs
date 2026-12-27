import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDeviceManager } from './server/devices.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const MUSIC_DIR = path.resolve(process.env.MUSIC_DIR || path.join(os.homedir(), 'Music'));
const DATA_DIR = path.join(MUSIC_DIR, '.spotifree');
const COVERS_DIR = path.join(DATA_DIR, 'covers');
const THUMBS_DIR = path.join(COVERS_DIR, 'thumbs');
const LYRICS_CACHE_DIR = path.join(DATA_DIR, 'lyrics');
const INDEX_CACHE_FILE = path.join(DATA_DIR, 'track-index.json');
const SYNC_STATE_FILE = path.join(DATA_DIR, 'library-state.json');
const LOUDNESS_CACHE_FILE = path.join(DATA_DIR, 'loudness-cache.json');
const STATS_FILE = path.join(DATA_DIR, 'listening-stats.json');
const TARGET_LUFS = -14;
const MAX_STAT_EVENTS = 50000;
const LRCLIB_BASE_URL = (process.env.LRCLIB_BASE_URL || 'https://lrclib.net').replace(/\/+$/, '');
const NEGATIVE_LYRICS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LYRICS_CACHE_VERSION = 2;
const LYRICS_DURATION_TOLERANCE_SEC = 4;

fs.mkdirSync(COVERS_DIR, { recursive: true });
fs.mkdirSync(THUMBS_DIR, { recursive: true });
fs.mkdirSync(LYRICS_CACHE_DIR, { recursive: true });

const THUMB_SIZES = { sm: 160, md: 512 };
let ffmpegChecked = false;
let ffmpegAvailable = false;
/** @type {Map<string, Promise<string | null>>} */
const thumbInflight = new Map();

function checkFfmpeg() {
  if (ffmpegChecked) return Promise.resolve(ffmpegAvailable);
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-version'], { timeout: 2500 }, (err) => {
      ffmpegChecked = true;
      ffmpegAvailable = !err;
      resolve(ffmpegAvailable);
    });
  });
}

async function resolveCoverFile(srcPath, cacheKey, sizeParam) {
  const px = THUMB_SIZES[sizeParam];
  if (!px) return { path: srcPath, mime: null };
  const safeKey = String(cacheKey).replace(/[^a-zA-Z0-9_-]/g, '');
  const thumbPath = path.join(THUMBS_DIR, `${safeKey}-${sizeParam}.jpg`);

  try {
    const srcStat = fs.statSync(srcPath);
    if (fs.existsSync(thumbPath)) {
      const thumbStat = fs.statSync(thumbPath);
      if (thumbStat.size > 0 && thumbStat.mtimeMs >= srcStat.mtimeMs) {
        return { path: thumbPath, mime: 'image/jpeg' };
      }
    }
  } catch {
    return { path: srcPath, mime: null };
  }

  if (!(await checkFfmpeg())) {
    return { path: srcPath, mime: null };
  }

  const inflightKey = `${safeKey}-${sizeParam}`;
  let pending = thumbInflight.get(inflightKey);
  if (!pending) {
    const tmpPath = `${thumbPath}.${Date.now()}.tmp.jpg`;
    pending = new Promise((resolve) => {
      execFile(
        'ffmpeg',
        [
          '-v',
          'error',
          '-y',
          '-i',
          srcPath,
          '-vf',
          `scale=${px}:${px}:force_original_aspect_ratio=increase,crop=${px}:${px}`,
          '-frames:v',
          '1',
          '-q:v',
          sizeParam === 'sm' ? '5' : '3',
          tmpPath,
        ],
        { timeout: 6000 },
        (err) => {
          if (err || !fs.existsSync(tmpPath)) {
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch {
              // Ignore
            }
            resolve(null);
            return;
          }
          try {
            fs.renameSync(tmpPath, thumbPath);
            resolve(thumbPath);
          } catch {
            resolve(null);
          }
        },
      );
    }).finally(() => {
      thumbInflight.delete(inflightKey);
    });
    thumbInflight.set(inflightKey, pending);
  }

  const generated = await pending;
  if (generated && fs.existsSync(generated)) {
    return { path: generated, mime: 'image/jpeg' };
  }
  return { path: srcPath, mime: null };
}

function clearCoverThumbs(cacheKey) {
  const safeKey = String(cacheKey).replace(/[^a-zA-Z0-9_-]/g, '');
  for (const sz of Object.keys(THUMB_SIZES)) {
    const p = path.join(THUMBS_DIR, `${safeKey}-${sz}.jpg`);
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // Ignore
    }
  }
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.opus']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

const PALETTE = [
  ['#1db954', '#0b2917'],
  ['#c92a76', '#1d1135'],
  ['#2563eb', '#0c1938'],
  ['#d97724', '#231710'],
  ['#7c3aed', '#190f2e'],
  ['#0d9488', '#0c2422'],
  ['#e13300', '#2b120c'],
  ['#1f7a8c', '#0a1e26'],
];

/** @type {Map<string, any>} */
const trackRegistry = new Map();

function loadLoudnessCache() {
  try {
    if (fs.existsSync(LOUDNESS_CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(LOUDNESS_CACHE_FILE, 'utf8'));
    }
  } catch {
    // Ignore corrupt cache
  }
  return {};
}

function saveLoudnessCache(cacheObj) {
  try {
    const tmp = `${LOUDNESS_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cacheObj, null, 2));
    fs.renameSync(tmp, LOUDNESS_CACHE_FILE);
  } catch {
    // Ignore disk write failure
  }
}

function clampNormGainDb(db) {
  if (!Number.isFinite(db)) return 0;
  return Math.max(-12, Math.min(6, Math.round(db * 10) / 10));
}

function measureTrackLoudness(absPath) {
  return new Promise((resolve) => {
    execFile(
      'ffmpeg',
      ['-nostats', '-i', absPath, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'],
      { timeout: 45000, maxBuffer: 4 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        if (err && !stderr) return resolve(null);
        const text = String(stderr || '');
        const summaryIdx = text.lastIndexOf('Summary:');
        const slice = summaryIdx >= 0 ? text.slice(summaryIdx) : text;
        const match = slice.match(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS/i);
        if (!match) return resolve(null);
        const lufs = Number(match[1]);
        if (!Number.isFinite(lufs) || lufs <= -65 || lufs > 5) return resolve(null);
        resolve({
          lufs: Math.round(lufs * 10) / 10,
          normGainDb: clampNormGainDb(TARGET_LUFS - lufs),
        });
      },
    );
  });
}

let loudnessWorkerRunning = false;
function enqueueLoudnessAnalysis() {
  if (process.env.DISABLE_LOUDNESS_SCAN === '1' || loudnessWorkerRunning) return;
  loudnessWorkerRunning = true;
  void (async () => {
    try {
      if (!(await checkFfmpeg())) return;
      const cache = loadLoudnessCache();
      let dirty = 0;

      for (const entry of Array.from(trackRegistry.values())) {
        if (!entry?.absPath || !entry.relPath) continue;
        const hit = cache[entry.relPath];
        if (hit && hit.size === entry.bytes && hit.mtimeMs === entry.addedAtMs) {
          entry.normGainDb = clampNormGainDb(hit.normGainDb);
          continue;
        }
        const measured = await measureTrackLoudness(entry.absPath);
        if (measured) {
          entry.normGainDb = measured.normGainDb;
          cache[entry.relPath] = {
            size: entry.bytes,
            mtimeMs: entry.addedAtMs,
            lufs: measured.lufs,
            normGainDb: measured.normGainDb,
          };
          dirty++;
          if (dirty % 5 === 0) saveLoudnessCache(cache);
        }
        await new Promise((r) => setTimeout(r, 120));
      }

      if (dirty > 0) saveLoudnessCache(cache);
    } finally {
      loudnessWorkerRunning = false;
    }
  })();
}

function loadListeningEvents() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
      if (Array.isArray(parsed?.events)) return parsed.events;
    }
  } catch {
    // Ignore parse error
  }
  return [];
}

function saveListeningEvents(events) {
  try {
    const trimmed = events.length > MAX_STAT_EVENTS ? events.slice(-MAX_STAT_EVENTS) : events;
    const tmp = `${STATS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ events: trimmed }));
    fs.renameSync(tmp, STATS_FILE);
  } catch {
    // Ignore disk write failure
  }
}

function aggregateListeningStats(events, range) {
  const now = Date.now();
  let cutoff = 0;
  if (range === 'week') cutoff = now - 7 * 24 * 60 * 60 * 1000;
  else if (range === 'month') cutoff = now - 30 * 24 * 60 * 60 * 1000;
  else if (range === 'year') cutoff = new Date(new Date().getFullYear(), 0, 1).getTime();

  const filtered = cutoff > 0 ? events.filter((e) => Number(e.ts || 0) >= cutoff) : events;

  const trackStats = new Map();
  const artistStats = new Map();
  const activeDaySet = new Set();
  const hourDistribution = new Array(24).fill(0);
  let totalSeconds = 0;

  for (const ev of filtered) {
    const tid = String(ev.trackId || '');
    if (!tid) continue;
    const sec = Math.max(0, Math.min(3600, Number(ev.listenedSec) || 0));
    totalSeconds += sec;

    const reg = trackRegistry.get(tid);
    const title = reg?.title || String(ev.title || 'Unknown Track');
    const artistName = reg?.artistName || String(ev.artistName || 'Local Artist');

    const prevT = trackStats.get(tid) || { trackId: tid, title, artistName, plays: 0, listenedSec: 0 };
    prevT.plays += 1;
    prevT.listenedSec += sec;
    prevT.title = title;
    prevT.artistName = artistName;
    trackStats.set(tid, prevT);

    const artistKey = artistName.trim().toLowerCase() || 'local artist';
    const prevA = artistStats.get(artistKey) || { artistName, plays: 0, listenedSec: 0 };
    prevA.plays += 1;
    prevA.listenedSec += sec;
    artistStats.set(artistKey, prevA);

    const ts = Number(ev.ts || 0);
    if (ts > 0) {
      const d = new Date(ts);
      activeDaySet.add(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
      hourDistribution[d.getHours()] += 1;
    }
  }

  const topTracks = Array.from(trackStats.values())
    .sort((a, b) => b.plays - a.plays || b.listenedSec - a.listenedSec)
    .slice(0, 15);
  const topArtists = Array.from(artistStats.values())
    .sort((a, b) => b.plays - a.plays || b.listenedSec - a.listenedSec)
    .slice(0, 10);

  let peakHour = 12;
  let peakHourCount = -1;
  for (let h = 0; h < 24; h++) {
    if (hourDistribution[h] > peakHourCount) {
      peakHourCount = hourDistribution[h];
      peakHour = h;
    }
  }

  const recentPlays = [...filtered]
    .sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0))
    .slice(0, 30)
    .map((ev) => {
      const reg = trackRegistry.get(ev.trackId);
      return {
        trackId: ev.trackId,
        title: reg?.title || ev.title || 'Unknown Track',
        artistName: reg?.artistName || ev.artistName || 'Local Artist',
        listenedSec: Number(ev.listenedSec) || 0,
        ts: Number(ev.ts) || 0,
      };
    });

  return {
    range,
    totalPlays: filtered.length,
    totalSeconds: Math.round(totalSeconds),
    uniqueTracks: trackStats.size,
    uniqueArtists: artistStats.size,
    activeDays: activeDaySet.size,
    peakHour,
    hourDistribution,
    topTracks,
    topArtists,
    recentPlays,
  };
}

function loadIndexCache() {
  try {
    if (fs.existsSync(INDEX_CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(INDEX_CACHE_FILE, 'utf8'));
    }
  } catch {
    // Ignore corrupted cache
  }
  return {};
}

function saveIndexCache(cacheObj) {
  try {
    const tmp = `${INDEX_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cacheObj, null, 2));
    fs.renameSync(tmp, INDEX_CACHE_FILE);
  } catch {
    // Ignore write failure on read-only media
  }
}

function decodeId3Text(buf) {
  if (!buf || buf.length === 0) return '';
  const enc = buf[0];
  const body = buf.subarray(1);
  let str = '';
  if (enc === 0) {
    str = body.toString('latin1');
  } else if (enc === 1 || enc === 2) {
    // UTF-16 with or without BOM
    if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
      const swapped = Buffer.alloc(body.length - 2);
      for (let i = 2; i + 1 < body.length; i += 2) {
        swapped[i - 2] = body[i + 1];
        swapped[i - 1] = body[i];
      }
      str = swapped.toString('utf16le');
    } else if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
      str = body.subarray(2).toString('utf16le');
    } else {
      str = body.toString('utf16le');
    }
  } else {
    str = body.toString('utf8');
  }
  return str.replace(/\0/g, '').trim();
}

function syncSafeInt(b0, b1, b2, b3) {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

/**
 * Lightweight zero-dependency ID3v2 + MP3/FLAC metadata & embedded cover-art extractor.
 */
function extractAudioMetadata(absPath, trackId, fileSize) {
  const meta = { title: '', artist: '', album: '', durationSec: 0, coverExt: '' };
  let fd = -1;
  try {
    fd = fs.openSync(absPath, 'r');
    const head = Buffer.alloc(Math.min(fileSize, 524288)); // read up to 512 KB header for tags & art
    const bytesRead = fs.readSync(fd, head, 0, head.length, 0);
    const buf = head.subarray(0, bytesRead);

    // 1. Check ID3v2 (MP3)
    if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'ID3') {
      const version = buf[3];
      const tagSize = syncSafeInt(buf[6], buf[7], buf[8], buf[9]);
      const limit = Math.min(buf.length, 10 + tagSize);
      let pos = 10;

      while (pos + 10 <= limit) {
        const frameId = buf.toString('ascii', pos, pos + 4);
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
        const frameSize =
          version === 4
            ? syncSafeInt(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7])
            : buf.readUInt32BE(pos + 4);
        if (frameSize <= 0 || pos + 10 + frameSize > buf.length) break;

        const frameData = buf.subarray(pos + 10, pos + 10 + frameSize);
        if (frameId === 'TIT2') meta.title = decodeId3Text(frameData);
        else if (frameId === 'TPE1') meta.artist = decodeId3Text(frameData);
        else if (frameId === 'TALB') meta.album = decodeId3Text(frameData);
        else if (frameId === 'TLEN') {
          const ms = Number(decodeId3Text(frameData));
          if (Number.isFinite(ms) && ms > 0) meta.durationSec = Math.round(ms / 1000);
        } else if (frameId === 'APIC' && !meta.coverExt && frameData.length > 32) {
          // Extract embedded JPEG or PNG cover art
          const jpegIdx = frameData.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
          const pngIdx = frameData.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
          if (jpegIdx !== -1 && (pngIdx === -1 || jpegIdx < pngIdx)) {
            meta.coverExt = '.jpg';
            fs.writeFileSync(path.join(COVERS_DIR, `${trackId}.jpg`), frameData.subarray(jpegIdx));
          } else if (pngIdx !== -1) {
            meta.coverExt = '.png';
            fs.writeFileSync(path.join(COVERS_DIR, `${trackId}.png`), frameData.subarray(pngIdx));
          }
        }
        pos += 10 + frameSize;
      }

      // Estimate MP3 duration from first MPEG audio frame header after ID3 tag if TLEN missing
      if (!meta.durationSec) {
        const audioBytes = Math.max(0, fileSize - (10 + tagSize));
        const scanStart = Math.min(buf.length - 4, 10 + tagSize);
        for (let i = Math.max(0, scanStart); i < buf.length - 4; i++) {
          if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
            const bitrateIdx = (buf[i + 2] >> 4) & 0x0f;
            const table = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
            const kbps = table[bitrateIdx] || 192;
            if (kbps > 0) {
              meta.durationSec = Math.max(1, Math.round((audioBytes * 8) / (kbps * 1000)));
            }
            break;
          }
        }
      }
    }
    // 2. Check native FLAC header ('fLaC')
    else if (buf.length >= 42 && buf.toString('ascii', 0, 4) === 'fLaC') {
      let pos = 4;
      let isLast = false;
      while (!isLast && pos + 4 <= buf.length) {
        const headerByte = buf[pos];
        isLast = (headerByte & 0x80) !== 0;
        const blockType = headerByte & 0x7f;
        const blockLen = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3];
        pos += 4;
        if (pos + blockLen > buf.length) break;

        if (blockType === 0 && blockLen >= 18) {
          // STREAMINFO: 20-bit sample rate & 36-bit total samples
          const sr = (buf[pos + 10] << 12) | (buf[pos + 11] << 4) | (buf[pos + 12] >> 4);
          const hiSamples = buf[pos + 13] & 0x0f;
          const loSamples = buf.readUInt32BE(pos + 14);
          const totalSamples = hiSamples * 4294967296 + loSamples;
          if (sr > 0 && totalSamples > 0) {
            meta.durationSec = Math.max(1, Math.round(totalSamples / sr));
          }
        } else if (blockType === 4) {
          // VORBIS_COMMENT (little-endian)
          let cPos = pos;
          const vendorLen = buf.readUInt32LE(cPos);
          cPos += 4 + vendorLen;
          if (cPos + 4 <= pos + blockLen) {
            const count = buf.readUInt32LE(cPos);
            cPos += 4;
            for (let i = 0; i < count && cPos + 4 <= pos + blockLen; i++) {
              const len = buf.readUInt32LE(cPos);
              cPos += 4;
              if (cPos + len > pos + blockLen) break;
              const entry = buf.toString('utf8', cPos, cPos + len);
              cPos += len;
              const eq = entry.indexOf('=');
              if (eq !== -1) {
                const k = entry.slice(0, eq).toUpperCase();
                const v = entry.slice(eq + 1).trim();
                if (k === 'TITLE' && !meta.title) meta.title = v;
                else if (k === 'ARTIST' && !meta.artist) meta.artist = v;
                else if (k === 'ALBUM' && !meta.album) meta.album = v;
              }
            }
          }
        }
        pos += blockLen;
      }
    }
  } catch {
    // Ignore tag parse errors and use filename fallback
  } finally {
    if (fd !== -1) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }

  if (!meta.durationSec) {
    // Fallback heuristic (~192 kbps compressed or WAV)
    const ext = path.extname(absPath).toLowerCase();
    const bytesPerSec = ext === '.wav' ? 176400 : ext === '.flac' ? 95000 : 24000;
    meta.durationSec = Math.max(15, Math.round(fileSize / bytesPerSec));
  }
  return meta;
}

function walkAudioFiles(dir, rootDir, out = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkAudioFiles(full, rootDir, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTENSIONS.has(ext)) {
        out.push(full);
      }
    }
  }
  return out;
}

function scanMusicDirectory() {
  const prevCache = loadIndexCache();
  const loudnessCache = loadLoudnessCache();
  const nextCache = {};
  const files = walkAudioFiles(MUSIC_DIR, MUSIC_DIR);

  trackRegistry.clear();

  for (const absPath of files) {
    let stat;
    try {
      stat = fs.statSync(absPath);
    } catch {
      continue;
    }
    const relPath = path.relative(MUSIC_DIR, absPath).split(path.sep).join('/');
    const hash = crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 16);
    const trackId = `nas-${hash}`;

    const cached = prevCache[relPath];
    let record;
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
      record = {
        ...cached.record,
        addedAtMs: Number(cached.record?.addedAtMs || stat.mtimeMs),
      };
    } else {
      const parsed = extractAudioMetadata(absPath, trackId, stat.size);
      const baseName = path.basename(absPath, path.extname(absPath));
      const parentDir = path.basename(path.dirname(absPath));
      const dashParts = baseName.includes(' - ') ? baseName.split(' - ') : null;

      const artistName =
        parsed.artist ||
        (dashParts ? dashParts[0].trim() : parentDir !== path.basename(MUSIC_DIR) ? parentDir : 'Pi NAS Library');
      const title =
        parsed.title || (dashParts ? dashParts.slice(1).join(' - ').trim() : baseName.trim());
      const albumTitle =
        parsed.album || (parentDir !== path.basename(MUSIC_DIR) ? parentDir : 'Pi NAS Storage');

      const colorIdx = parseInt(hash.slice(0, 4), 16) % PALETTE.length;
      const [color, secondaryColor] = PALETTE[colorIdx];

      record = {
        id: trackId,
        title,
        artistName,
        albumTitle,
        durationSec: parsed.durationSec,
        addedAt: new Date(stat.mtimeMs).toISOString().slice(0, 10),
        addedAtMs: stat.mtimeMs,
        color,
        secondaryColor,
        coverExt: parsed.coverExt || '',
        fileName: path.basename(absPath),
        relPath,
        bytes: stat.size,
      };
    }

    nextCache[relPath] = { size: stat.size, mtimeMs: stat.mtimeMs, record };
    const loudHit = loudnessCache[relPath];
    const normGainDb =
      loudHit && loudHit.size === stat.size && loudHit.mtimeMs === stat.mtimeMs
        ? clampNormGainDb(loudHit.normGainDb)
        : 0;
    trackRegistry.set(trackId, { ...record, normGainDb, absPath });
  }

  saveIndexCache(nextCache);
  enqueueLoudnessAnalysis();
  return Array.from(trackRegistry.values());
}

// Initial scan on startup
scanMusicDirectory();

function getStorageStats() {
  try {
    const s = fs.statfsSync(MUSIC_DIR);
    return {
      freeBytes: Number(s.bavail) * Number(s.bsize),
      totalBytes: Number(s.blocks) * Number(s.bsize),
    };
  } catch {
    return { freeBytes: 0, totalBytes: 0 };
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1_000_000) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

const deviceManager = createDeviceManager({
  port: PORT,
  getTrackById: (id) => trackRegistry.get(id),
  mimeTypes: MIME_TYPES,
  enableDiscovery: process.env.DISABLE_DEVICE_DISCOVERY !== '1',
});
deviceManager.start();

function sortNasTracksOldestFirst(list) {
  return [...list].sort(
    (a, b) =>
      Number(a.addedAtMs || 0) - Number(b.addedAtMs || 0) ||
      String(a.relPath || '').localeCompare(String(b.relPath || '')),
  );
}

function formatNasTrackForClient(entry) {
  return {
    id: entry.id,
    title: entry.title,
    artistName: entry.artistName,
    albumTitle: entry.albumTitle,
    durationSec: entry.durationSec,
    addedAt: entry.addedAt,
    color: entry.color,
    secondaryColor: entry.secondaryColor,
    fileName: entry.fileName,
    bytes: entry.bytes,
    audioUrl: `/api/nas/stream/${entry.id}`,
    coverUrl: entry.coverExt ? `/api/nas/cover/${entry.id}` : undefined,
    normGainDb: typeof entry.normGainDb === 'number' ? entry.normGainDb : 0,
  };
}

function isUnknownArtist(name) {
  const norm = String(name || '').trim().toLowerCase();
  return (
    !norm ||
    norm === 'local artist' ||
    norm === 'unknown artist' ||
    norm === 'unknown' ||
    norm === 'pi nas library' ||
    norm === 'various artists'
  );
}

function stripTrackNumberPrefix(str) {
  return String(str || '').replace(/^\s*\d{1,3}\s*(?:[-._)]|\s+-\s+)\s*/, '').trim();
}

function cleanTrackTitleForLyrics(rawTitle) {
  return stripTrackNumberPrefix(
    String(rawTitle || '').replace(/\.(?:mp3|flac|wav|ogg|m4a|aac|opus)$/i, ''),
  )
    .replace(
      /\s*[\(\[]\s*(?:official\s*(?:music\s*)?(?:audio|video|lyric\s*video|visualizer)|lyrics?\s*(?:video)?|audio|video|visualizer|music\s*video|mv|hd|hq|4k|8k|remaster(?:ed)?(?:\s*\d{4})?|explicit|clean|radio\s*edit|full\s*song|topic)\s*[\)\]]/gi,
      '',
    )
    .replace(
      /\s*[-|]\s*(?:official\s*(?:music\s*)?(?:audio|video)|lyrics?\s*(?:video)?|audio|video)\s*$/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistAndTitleCandidate(raw) {
  const stem = stripTrackNumberPrefix(
    String(raw || '').replace(/\.(?:mp3|flac|wav|ogg|m4a|aac|opus)$/i, ''),
  );
  const sepMatch = /\s+[-–—]\s+/.exec(stem);
  if (!sepMatch) return null;
  const artist = stem.slice(0, sepMatch.index).trim();
  const title = stem.slice(sepMatch.index + sepMatch[0].length).trim();
  if (!artist || !title || isUnknownArtist(artist)) return null;
  return { artist, title };
}

function resolveLyricsQueryMetadata({ trackName, artistName, fileName }) {
  const rawArtistUnknown = isUnknownArtist(artistName);
  let resolvedArtist = rawArtistUnknown ? '' : String(artistName || '').trim();
  let resolvedTitle = String(trackName || '').trim();

  if (rawArtistUnknown) {
    const parsedFromFile = fileName ? splitArtistAndTitleCandidate(fileName) : null;
    const parsedFromTrack = !parsedFromFile ? splitArtistAndTitleCandidate(resolvedTitle) : null;
    const parsed = parsedFromFile || parsedFromTrack;
    if (parsed) {
      resolvedArtist = parsed.artist;
      resolvedTitle = parsed.title;
    }
  }

  const cleanedTitle = cleanTrackTitleForLyrics(resolvedTitle) || resolvedTitle;
  return {
    trackName: cleanedTitle,
    artistName: resolvedArtist,
    rawArtistUnknown,
  };
}

function clearLegacyLyricsCache() {
  try {
    const entries = fs.readdirSync(LYRICS_CACHE_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const full = path.join(LYRICS_CACHE_DIR, entry.name);
      try {
        const data = JSON.parse(fs.readFileSync(full, 'utf8'));
        if (!data || Number(data.cacheVersion || 0) < LYRICS_CACHE_VERSION) {
          fs.unlinkSync(full);
        }
      } catch {
        try {
          fs.unlinkSync(full);
        } catch {
          // Ignore unlink failure
        }
      }
    }
  } catch {
    // Ignore directory read error
  }
}

clearLegacyLyricsCache();

function getLyricsCachePath(trackName, artistName, albumName, durationSec) {
  const cleanAlbum =
    albumName && albumName !== 'Pi NAS Storage' && albumName !== 'Local Files'
      ? albumName.trim().toLowerCase()
      : '';
  const key = JSON.stringify([
    `v${LYRICS_CACHE_VERSION}`,
    cleanTrackTitleForLyrics(trackName).toLowerCase(),
    (artistName || '').trim().toLowerCase(),
    cleanAlbum,
    durationSec > 0 ? Math.round(durationSec) : 0,
  ]);
  const hash = crypto.createHash('sha1').update(key).digest('hex');
  return path.join(LYRICS_CACHE_DIR, `${hash}.json`);
}

function readLyricsCache(cachePath) {
  try {
    if (!fs.existsSync(cachePath)) return null;
    const data = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (!data || Number(data.cacheVersion || 0) < LYRICS_CACHE_VERSION) {
      return null;
    }
    if (data.found === false) {
      const age = Date.now() - Number(data.cachedAt || 0);
      if (age > NEGATIVE_LYRICS_TTL_MS) return null;
    }
    return data;
  } catch {
    return null;
  }
}

function writeLyricsCache(cachePath, payload) {
  try {
    const tmp = `${cachePath}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ ...payload, cacheVersion: LYRICS_CACHE_VERSION }, null, 2),
    );
    fs.renameSync(tmp, cachePath);
  } catch {
    // Ignore disk write failure on read-only media
  }
}

function pickBestLrclibCandidate(items, durationSec, artistName, albumName) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const cleanArtist = (artistName || '').trim().toLowerCase();
  const cleanAlbum =
    albumName && albumName !== 'Pi NAS Storage' && albumName !== 'Local Files'
      ? albumName.trim().toLowerCase()
      : '';

  // Strictly require candidate duration within ±4 seconds when durationSec is known
  const durationPool =
    durationSec > 0
      ? items.filter(
          (item) =>
            typeof item.duration === 'number' &&
            Number.isFinite(item.duration) &&
            Math.abs(item.duration - durationSec) <= LYRICS_DURATION_TOLERANCE_SEC,
        )
      : items;

  if (durationPool.length === 0) return null;

  const usable = durationPool.filter(
    (item) =>
      (typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 0) ||
      (typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 0) ||
      Boolean(item.instrumental),
  );
  if (usable.length === 0) return null;

  const scoreCandidate = (item) => {
    const hasSynced = typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 0;
    const hasPlain = typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 0;
    const contentTier = hasSynced ? 2 : hasPlain ? 1 : 0;

    const itemArtist = typeof item.artistName === 'string' ? item.artistName.trim().toLowerCase() : '';
    const artistBonus =
      cleanArtist && itemArtist
        ? itemArtist === cleanArtist
          ? 2
          : itemArtist.includes(cleanArtist) || cleanArtist.includes(itemArtist)
            ? 1
            : 0
        : 0;

    const itemAlbum = typeof item.albumName === 'string' ? item.albumName.trim().toLowerCase() : '';
    const albumBonus = cleanAlbum && itemAlbum === cleanAlbum ? 1 : 0;

    const durationDiff =
      durationSec > 0 && typeof item.duration === 'number'
        ? Math.abs(item.duration - durationSec)
        : 0;

    return { contentTier, artistBonus, albumBonus, durationDiff };
  };

  const ranked = [...usable].sort((a, b) => {
    const sa = scoreCandidate(a);
    const sb = scoreCandidate(b);
    if (sb.contentTier !== sa.contentTier) return sb.contentTier - sa.contentTier;
    if (sb.artistBonus !== sa.artistBonus) return sb.artistBonus - sa.artistBonus;
    if (sb.albumBonus !== sa.albumBonus) return sb.albumBonus - sa.albumBonus;
    return sa.durationDiff - sb.durationDiff;
  });

  return ranked[0] || null;
}

async function fetchLyricsFromLrclib({ trackName, artistName, albumName, durationSec }) {
  const headers = {
    'User-Agent': 'SpotiFree/1.0 (https://github.com/spotifree)',
    Accept: 'application/json',
  };

  const cleanedTrack = cleanTrackTitleForLyrics(trackName) || trackName.trim();
  const useArtist = isUnknownArtist(artistName) ? '' : String(artistName || '').trim();
  const useAlbum =
    albumName && albumName !== 'Pi NAS Storage' && albumName !== 'Local Files'
      ? albumName.trim()
      : '';

  const queries = [];
  const pushQuery = (paramsObj) => {
    const qs = new URLSearchParams(paramsObj).toString();
    if (!queries.includes(qs)) queries.push(qs);
  };

  if (useArtist) {
    if (useAlbum) {
      pushQuery({ track_name: cleanedTrack, artist_name: useArtist, album_name: useAlbum });
    }
    pushQuery({ track_name: cleanedTrack, artist_name: useArtist });
  } else if (useAlbum) {
    pushQuery({ track_name: cleanedTrack, album_name: useAlbum });
  }
  pushQuery({ track_name: cleanedTrack });
  pushQuery({ q: useArtist ? `${useArtist} ${cleanedTrack}` : cleanedTrack });

  for (const qs of queries) {
    const searchRes = await fetch(`${LRCLIB_BASE_URL}/api/search?${qs}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });

    if (searchRes.ok) {
      const list = await searchRes.json();
      const best = pickBestLrclibCandidate(list, durationSec, useArtist, useAlbum);
      if (best) {
        return {
          found: true,
          syncedLyrics: best.syncedLyrics || null,
          plainLyrics: best.plainLyrics || null,
          instrumental: Boolean(best.instrumental),
        };
      }
    } else if (searchRes.status !== 404) {
      throw new Error(`LRCLIB search HTTP ${searchRes.status}`);
    }
  }

  return {
    found: false,
    syncedLyrics: null,
    plainLyrics: null,
    instrumental: false,
  };
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // --- 1. NAS Status & Free Disk Space ---
  if (req.method === 'GET' && pathname === '/api/nas/status') {
    const disk = getStorageStats();
    return sendJson(res, 200, {
      enabled: true,
      hostname: os.hostname(),
      musicDir: MUSIC_DIR,
      trackCount: trackRegistry.size,
      freeBytes: disk.freeBytes,
      totalBytes: disk.totalBytes,
    });
  }

  // --- 2. List All NAS Tracks (oldest first -> newly imported songs appear at the bottom) ---
  if (req.method === 'GET' && pathname === '/api/nas/tracks') {
    const tracks = sortNasTracksOldestFirst(Array.from(trackRegistry.values())).map(
      formatNasTrackForClient,
    );
    return sendJson(res, 200, { tracks });
  }

  // --- 3. Trigger Rescan of ~/Music ---
  if (req.method === 'POST' && pathname === '/api/nas/rescan') {
    const scanned = sortNasTracksOldestFirst(scanMusicDirectory());
    const disk = getStorageStats();
    return sendJson(res, 200, {
      tracks: scanned.map(formatNasTrackForClient),
      freeBytes: disk.freeBytes,
      totalBytes: disk.totalBytes,
    });
  }

  // --- 4. Stream Audio with HTTP 206 Partial Content & HEAD support (/api/nas/stream/:id & /api/stream/:id) ---
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    (pathname.startsWith('/api/nas/stream/') || pathname.startsWith('/api/stream/'))
  ) {
    const rawSegment = pathname.startsWith('/api/nas/stream/')
      ? pathname.slice('/api/nas/stream/'.length)
      : pathname.slice('/api/stream/'.length);
    const id = rawSegment.replace(/\.[a-z0-9]{2,5}$/i, '');
    const entry = trackRegistry.get(id);
    if (!entry || !fs.existsSync(entry.absPath)) {
      res.writeHead(404);
      return res.end(req.method === 'HEAD' ? undefined : 'Track not found');
    }

    const stat = fs.statSync(entry.absPath);
    const total = stat.size;
    const ext = path.extname(entry.absPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'audio/mpeg';
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
      if (start >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': mime,
        'Cache-Control': 'public, max-age=86400',
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(entry.absPath, { start, end }).pipe(res);
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=86400',
    });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(entry.absPath).pipe(res);
  }

  // --- 4b. Device Switcher (Spotify Connect-style): Discovery, Transfer & Control ---
  if (req.method === 'GET' && pathname === '/api/devices') {
    if (urlObj.searchParams.get('refresh') === '1') {
      // Non-blocking background refresh so GET /api/devices always returns immediately
      void deviceManager.refreshDevices();
    }
    return sendJson(res, 200, {
      devices: deviceManager.getDevices(),
      activeDeviceId: deviceManager.getActiveDeviceId(),
      lanHost: deviceManager.getLanHost(),
    });
  }

  if (req.method === 'POST' && pathname === '/api/playback/transfer') {
    try {
      const payload = await readJsonBody(req);
      const result = await deviceManager.transferPlayback({
        targetId: payload.targetId,
        trackId: payload.trackId,
        positionSec: payload.positionSec,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      const status = Number(err?.statusCode) || 500;
      return sendJson(res, status, { error: err?.message || 'Playback transfer failed' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/playback/control') {
    try {
      const payload = await readJsonBody(req);
      const result = await deviceManager.controlPlayback({
        targetId: payload.targetId,
        action: payload.action,
        value: payload.value,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      const status = Number(err?.statusCode) || 500;
      return sendJson(res, status, { error: err?.message || 'Playback control failed' });
    }
  }

  // --- 5. Serve Extracted Embedded Cover Art (with optional cached ?size=sm|md thumbnails) ---
  if (req.method === 'GET' && pathname.startsWith('/api/nas/cover/')) {
    const id = pathname.slice('/api/nas/cover/'.length);
    const entry = trackRegistry.get(id);
    if (!entry || !entry.coverExt) {
      res.writeHead(404);
      return res.end('No cover');
    }
    const coverPath = path.join(COVERS_DIR, `${entry.id}${entry.coverExt}`);
    if (!fs.existsSync(coverPath)) {
      res.writeHead(404);
      return res.end('No cover');
    }
    const sizeParam = urlObj.searchParams.get('size') || '';
    const resolved = await resolveCoverFile(coverPath, entry.id, sizeParam);
    res.writeHead(200, {
      'Content-Type': resolved.mime || MIME_TYPES[entry.coverExt] || 'image/jpeg',
      'Cache-Control': 'public, max-age=604800',
    });
    return fs.createReadStream(resolved.path).pipe(res);
  }

  // --- 5b. Custom Playlist Cover Art Upload / Serve / Delete ---
  if (pathname.startsWith('/api/nas/playlist-cover/')) {
    const rawId = pathname.slice('/api/nas/playlist-cover/'.length);
    const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) {
      return sendJson(res, 400, { error: 'Invalid playlist id' });
    }

    const coverExts = ['.jpg', '.png', '.webp'];
    const findExistingCover = () => {
      for (const ext of coverExts) {
        const p = path.join(COVERS_DIR, `playlist-${safeId}${ext}`);
        if (fs.existsSync(p)) return { path: p, ext };
      }
      return null;
    };

    if (req.method === 'GET') {
      const existing = findExistingCover();
      if (!existing) {
        res.writeHead(404);
        return res.end('No playlist cover');
      }
      const sizeParam = urlObj.searchParams.get('size') || '';
      const resolved = await resolveCoverFile(existing.path, `playlist-${safeId}`, sizeParam);
      res.writeHead(200, {
        'Content-Type': resolved.mime || MIME_TYPES[existing.ext] || 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      return fs.createReadStream(resolved.path).pipe(res);
    }

    if (req.method === 'DELETE') {
      clearCoverThumbs(`playlist-${safeId}`);
      for (const ext of coverExts) {
        const p = path.join(COVERS_DIR, `playlist-${safeId}${ext}`);
        try {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch {
          // Ignore unlink error
        }
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      const ct = String(req.headers['content-type'] || 'image/jpeg').toLowerCase();
      const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg';
      const chunks = [];
      let totalBytes = 0;
      const MAX_COVER_BYTES = 5 * 1024 * 1024;
      let aborted = false;

      req.on('data', (chunk) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_COVER_BYTES) {
          aborted = true;
          sendJson(res, 413, { error: 'Cover image exceeds 5 MB limit' });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (aborted) return;
        if (totalBytes === 0) {
          return sendJson(res, 400, { error: 'Empty image payload' });
        }
        try {
          for (const oldExt of coverExts) {
            const oldPath = path.join(COVERS_DIR, `playlist-${safeId}${oldExt}`);
            if (oldExt !== ext && fs.existsSync(oldPath)) {
              fs.unlinkSync(oldPath);
            }
          }
          const dest = path.join(COVERS_DIR, `playlist-${safeId}${ext}`);
          const tmp = `${dest}.tmp`;
          fs.writeFileSync(tmp, Buffer.concat(chunks));
          fs.renameSync(tmp, dest);
          clearCoverThumbs(`playlist-${safeId}`);
          sendJson(res, 200, {
            ok: true,
            coverUrl: `/api/nas/playlist-cover/${safeId}?v=${Date.now()}`,
          });
        } catch {
          sendJson(res, 500, { error: 'Failed to save playlist cover' });
        }
      });
      return;
    }
  }

  // --- 6. Stream Upload Audio File from PC or Phone Directly onto Pi SD Card ---
  if (req.method === 'POST' && pathname === '/api/nas/upload') {
    const rawHeaderName = req.headers['x-file-name']
      ? decodeURIComponent(String(req.headers['x-file-name']))
      : `track-${Date.now()}.mp3`;
    const base = path.basename(rawHeaderName).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
    const ext = path.extname(base).toLowerCase();
    if (!AUDIO_EXTENSIONS.has(ext)) {
      return sendJson(res, 400, { error: 'Unsupported audio extension' });
    }

    let destPath = path.join(MUSIC_DIR, base);
    if (fs.existsSync(destPath)) {
      const stem = path.basename(base, ext);
      destPath = path.join(MUSIC_DIR, `${stem}-${Date.now()}${ext}`);
    }

    const writeStream = fs.createWriteStream(destPath);
    let failed = false;

    req.on('error', () => {
      failed = true;
      writeStream.destroy();
    });

    writeStream.on('error', () => {
      failed = true;
      if (!res.headersSent) sendJson(res, 500, { error: 'Disk write failed' });
    });

    writeStream.on('finish', () => {
      if (failed) return;
      const scanned = scanMusicDirectory();
      const rel = path.relative(MUSIC_DIR, destPath).split(path.sep).join('/');
      const match = scanned.find((t) => t.relPath === rel);
      const disk = getStorageStats();
      sendJson(res, 201, {
        track: match ? formatNasTrackForClient(match) : null,
        freeBytes: disk.freeBytes,
        totalBytes: disk.totalBytes,
      });
    });

    req.pipe(writeStream);
    return;
  }

  // --- 7. Synced Cross-Device Playlists & Liked Songs (PC <-> Phone) ---
  if (pathname === '/api/nas/state') {
    if (req.method === 'GET') {
      try {
        if (fs.existsSync(SYNC_STATE_FILE)) {
          const data = JSON.parse(fs.readFileSync(SYNC_STATE_FILE, 'utf8'));
          return sendJson(res, 200, { exists: true, state: data });
        }
      } catch {
        // Ignore read error
      }
      return sendJson(res, 200, { exists: false, state: null });
    }

    if (req.method === 'PUT') {
      let body = '';
      req.on('data', (chunk) => {
        if (body.length < 2_000_000) body += chunk;
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          const tmp = `${SYNC_STATE_FILE}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2));
          fs.renameSync(tmp, SYNC_STATE_FILE);
          sendJson(res, 200, { ok: true });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON state' });
        }
      });
      return;
    }
  }

  // --- 7a. Listening Stats & SpotiFree Wrapped ---
  if (req.method === 'POST' && pathname === '/api/nas/stats/play') {
    try {
      const payload = await readJsonBody(req, 64_000);
      const trackId = String(payload.trackId || '').trim();
      const listenedSec = Math.max(0, Math.min(3600, Math.round(Number(payload.listenedSec) || 0)));
      if (!trackId || listenedSec < 10) {
        return sendJson(res, 200, { ok: true, skipped: true });
      }
      const reg = trackRegistry.get(trackId);
      const events = loadListeningEvents();
      events.push({
        trackId,
        title: reg?.title || String(payload.title || 'Unknown Track').slice(0, 200),
        artistName: reg?.artistName || String(payload.artistName || 'Local Artist').slice(0, 200),
        listenedSec,
        ts: Date.now(),
      });
      saveListeningEvents(events);
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { error: err?.message || 'Invalid stats payload' });
    }
  }

  if (req.method === 'GET' && pathname === '/api/nas/stats') {
    const rawRange = String(urlObj.searchParams.get('range') || 'all').toLowerCase();
    const range = ['week', 'month', 'year', 'all'].includes(rawRange) ? rawRange : 'all';
    const events = loadListeningEvents();
    return sendJson(res, 200, aggregateListeningStats(events, range));
  }

  // --- 7b. Lyrics Lookup (Local Pi Cache v2 -> LRCLIB with strict ±4s matching + Negative Caching) ---
  if (req.method === 'GET' && pathname === '/api/lyrics') {
    const rawTrackName = (urlObj.searchParams.get('track_name') || '').trim();
    const rawArtistName = (urlObj.searchParams.get('artist_name') || '').trim();
    const albumName = (urlObj.searchParams.get('album_name') || '').trim();
    const trackId = (urlObj.searchParams.get('track_id') || '').trim();
    const registryEntry = trackId ? trackRegistry.get(trackId) : null;
    const fileName =
      (urlObj.searchParams.get('file_name') || '').trim() || registryEntry?.fileName || '';
    const durationRaw = Number(urlObj.searchParams.get('duration') || registryEntry?.durationSec || 0);
    const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : 0;
    const bypassCache = urlObj.searchParams.get('refresh') === '1';

    if (!rawTrackName && !fileName) {
      return sendJson(res, 400, { error: 'track_name is required' });
    }

    const resolved = resolveLyricsQueryMetadata({
      trackName: rawTrackName || fileName,
      artistName: rawArtistName,
      fileName,
    });

    const cachePath = getLyricsCachePath(
      resolved.trackName,
      resolved.artistName,
      albumName,
      durationSec,
    );
    if (!bypassCache) {
      const cached = readLyricsCache(cachePath);
      if (cached) {
        return sendJson(res, 200, {
          found: Boolean(cached.found),
          syncedLyrics: cached.syncedLyrics || null,
          plainLyrics: cached.plainLyrics || null,
          instrumental: Boolean(cached.instrumental),
          source: cached.found ? 'cache' : 'cache-miss',
        });
      }
    }

    try {
      const result = await fetchLyricsFromLrclib({
        trackName: resolved.trackName,
        artistName: resolved.artistName,
        albumName,
        durationSec,
      });
      writeLyricsCache(cachePath, { ...result, cachedAt: Date.now() });
      return sendJson(res, 200, {
        ...result,
        source: result.found ? 'lrclib' : 'lrclib-miss',
      });
    } catch {
      // Do not negative-cache transient network/upstream errors
      return sendJson(res, 200, {
        found: false,
        syncedLyrics: null,
        plainLyrics: null,
        instrumental: false,
        source: 'error',
      });
    }
  }

  // --- 8. Serve Static PWA Bundle (dist/) ---
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('SpotiFree dist/ not built yet. Run "pnpm run build".');
  }

  const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(DIST_DIR, safeRel === '/' ? 'index.html' : safeRel);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'Cache-Control':
      path.basename(filePath) === 'sw.js' || ext === '.html' || ext === '.webmanifest'
        ? 'no-cache'
        : 'public, max-age=31536000, immutable',
  };

  if (path.basename(filePath) === 'sw.js') {
    headers['Service-Worker-Allowed'] = '/';
  }

  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
});

// Prevent Node from timing out long-lived audio streams on slow/backgrounded mobile connections
server.requestTimeout = 0;

server.listen(PORT, HOST, () => {
  const nets = os.networkInterfaces();
  const lanUrls = [];
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) {
        lanUrls.push(`http://${net.address}:${PORT}`);
      }
    }
  }
  const disk = getStorageStats();
  const freeGb = (disk.freeBytes / 1073741824).toFixed(1);

  console.log('\n======================================================');
  console.log('  SpotiFree Music NAS & PWA Server (100% Ad-Free)');
  console.log('======================================================');
  console.log(`  Music Folder : ${MUSIC_DIR} (${trackRegistry.size} tracks, ${freeGb} GB free)`);
  console.log(`  Hostname URL : http://${os.hostname()}.local:${PORT}`);
  for (const url of lanUrls) {
    console.log(`  Wi-Fi IP URL : ${url}`);
  }
  console.log('======================================================\n');
});
