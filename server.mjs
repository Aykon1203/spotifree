import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const MUSIC_DIR = path.resolve(process.env.MUSIC_DIR || path.join(os.homedir(), 'Music'));
const DATA_DIR = path.join(MUSIC_DIR, '.spotifree');
const COVERS_DIR = path.join(DATA_DIR, 'covers');
const INDEX_CACHE_FILE = path.join(DATA_DIR, 'track-index.json');
const SYNC_STATE_FILE = path.join(DATA_DIR, 'library-state.json');

fs.mkdirSync(COVERS_DIR, { recursive: true });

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
      record = cached.record;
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
        color,
        secondaryColor,
        coverExt: parsed.coverExt || '',
        fileName: path.basename(absPath),
        relPath,
        bytes: stat.size,
      };
    }

    nextCache[relPath] = { size: stat.size, mtimeMs: stat.mtimeMs, record };
    trackRegistry.set(trackId, { ...record, absPath });
  }

  saveIndexCache(nextCache);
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
  };
}

const server = http.createServer((req, res) => {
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

  // --- 2. List All NAS Tracks ---
  if (req.method === 'GET' && pathname === '/api/nas/tracks') {
    const tracks = Array.from(trackRegistry.values())
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.title.localeCompare(b.title))
      .map(formatNasTrackForClient);
    return sendJson(res, 200, { tracks });
  }

  // --- 3. Trigger Rescan of ~/Music ---
  if (req.method === 'POST' && pathname === '/api/nas/rescan') {
    const scanned = scanMusicDirectory();
    const disk = getStorageStats();
    return sendJson(res, 200, {
      tracks: scanned.map(formatNasTrackForClient),
      freeBytes: disk.freeBytes,
      totalBytes: disk.totalBytes,
    });
  }

  // --- 4. Stream Audio with HTTP 206 Partial Content (Range seeking for iOS/Android/Desktop) ---
  if (req.method === 'GET' && pathname.startsWith('/api/nas/stream/')) {
    const id = pathname.slice('/api/nas/stream/'.length);
    const entry = trackRegistry.get(id);
    if (!entry || !fs.existsSync(entry.absPath)) {
      res.writeHead(404);
      return res.end('Track not found');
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
      return fs.createReadStream(entry.absPath, { start, end }).pipe(res);
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=86400',
    });
    return fs.createReadStream(entry.absPath).pipe(res);
  }

  // --- 5. Serve Extracted Embedded Cover Art ---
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
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[entry.coverExt] || 'image/jpeg',
      'Cache-Control': 'public, max-age=604800',
    });
    return fs.createReadStream(coverPath).pipe(res);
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
