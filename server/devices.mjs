import os from 'node:os';
import path from 'node:path';

const DISCOVERY_INTERVAL_MS = 45_000;
const STALE_DEVICE_TTL_MS = 5 * 60_000;
const CONTROL_TIMEOUT_MS = 6_500;

function isTailscaleIp(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return false;
  // Tailscale CGNAT range: 100.64.0.0/10 (100.64.0.0 - 100.127.255.255)
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function isLinkLocalIp(ip) {
  return ip.startsWith('169.254.');
}

function ipPriority(ip) {
  if (ip.startsWith('192.168.')) return 1;
  if (ip.startsWith('10.')) return 2;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 3;
  return 4;
}

/**
 * Resolve the Raspberry Pi's local Wi-Fi/LAN IPv4 address (never Tailscale ts.net / 100.64.x.x).
 */
export function resolveLanIp(envHost = process.env.LAN_HOST) {
  const override = String(envHost || '').trim();
  if (override) return override;

  const nets = os.networkInterfaces();
  const candidates = [];
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (isTailscaleIp(net.address) || isLinkLocalIp(net.address)) continue;
      candidates.push(net.address);
    }
  }

  candidates.sort((a, b) => ipPriority(a) - ipPriority(b));
  return candidates[0] || '127.0.0.1';
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatDidlDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function buildDidlMetadata({ id, streamUrl, mimeType, title, artist, album, coverUrl, durationSec }) {
  const protocolInfo = `http-get:*:${mimeType || 'audio/mpeg'}:DLNA.ORG_OP=01;DLNA.ORG_CI=0`;
  const durAttr = durationSec > 0 ? ` duration="${formatDidlDuration(durationSec)}"` : '';
  const artTag = coverUrl
    ? `<upnp:albumArtURI>${escapeXml(coverUrl)}</upnp:albumArtURI>`
    : '';
  return [
    '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">',
    `<item id="${escapeXml(id)}" parentID="0" restricted="true">`,
    `<dc:title>${escapeXml(title || 'SpotiFree Track')}</dc:title>`,
    `<dc:creator>${escapeXml(artist || 'SpotiFree')}</dc:creator>`,
    `<upnp:album>${escapeXml(album || 'SpotiFree')}</upnp:album>`,
    artTag,
    '<upnp:class>object.item.audioItem.musicTrack</upnp:class>',
    `<res protocolInfo="${escapeXml(protocolInfo)}"${durAttr}>${escapeXml(streamUrl)}</res>`,
    '</item>',
    '</DIDL-Lite>',
  ].join('');
}

function withTimeout(promise, ms = CONTROL_TIMEOUT_MS, label = 'Device timed out') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function createDeviceManager({
  port,
  getTrackById,
  mimeTypes = {},
  enableDiscovery = true,
  adapters = null,
}) {
  /** @type {Map<string, any>} */
  const discovered = new Map();
  /** @type {Map<string, { client: any, player: any }>} */
  const castSessions = new Map();
  /** @type {Map<string, Promise<{ client: any, player: any }>>} */
  const castConnectPromises = new Map();
  /** @type {Map<string, { streamInfo: any, lastPosSec: number }>} */
  const lastCastState = new Map();

  let activeDeviceId = 'local';
  let isRefreshing = false;
  let refreshTimer = null;

  let sonosModPromise = null;
  let castModPromise = null;
  let bonjourModPromise = null;

  const loadSonos = () => {
    if (!sonosModPromise) {
      sonosModPromise = import('sonos').catch(() => null);
    }
    return sonosModPromise;
  };

  const loadCast = () => {
    if (!castModPromise) {
      castModPromise = import('castv2-client').then((m) => m.default || m).catch(() => null);
    }
    return castModPromise;
  };

  const loadBonjour = () => {
    if (!bonjourModPromise) {
      bonjourModPromise = import('bonjour-service').catch(() => null);
    }
    return bonjourModPromise;
  };

  function getLanHost() {
    return resolveLanIp();
  }

  function buildTrackStreamInfo(entry) {
    const lanIp = getLanHost();
    const ext = path.extname(entry.fileName || entry.absPath || '').toLowerCase() || '.mp3';
    const mimeType = (mimeTypes[ext] || 'audio/mpeg').split(';')[0];
    const baseUrl = `http://${lanIp}:${port}`;
    return {
      id: entry.id,
      title: entry.title,
      artist: entry.artistName,
      album: entry.albumTitle,
      durationSec: entry.durationSec || 0,
      mimeType,
      streamUrl: `${baseUrl}/api/stream/${encodeURIComponent(entry.id)}${ext}`,
      coverUrl: entry.coverExt ? `${baseUrl}/api/nas/cover/${encodeURIComponent(entry.id)}` : undefined,
    };
  }

  async function discoverSonosDevices() {
    const sonosMod = await loadSonos();
    if (!sonosMod?.AsyncDeviceDiscovery) return [];

    const results = [];
    const seenHosts = new Set();
    try {
      const discovery = new sonosMod.AsyncDeviceDiscovery();
      const rawDevices = await withTimeout(
        discovery.discoverMultiple({ timeout: 3500 }),
        4500,
        'Sonos discovery timeout',
      );
      const list = Array.isArray(rawDevices) ? rawDevices : rawDevices ? [rawDevices] : [];

      // Try to read zone groups from the first Sonos speaker so surround pairs collapse to their coordinator
      let groupCoordinators = [];
      if (list.length > 0 && typeof list[0].getAllGroups === 'function') {
        try {
          const groups = await withTimeout(list[0].getAllGroups(), 3000, 'Sonos groups timeout');
          if (Array.isArray(groups) && groups.length > 0) {
            groupCoordinators = groups;
          }
        } catch {
          // Fall back to per-device descriptions below
        }
      }

      if (groupCoordinators.length > 0) {
        for (const group of groupCoordinators) {
          const coord = typeof group.CoordinatorDevice === 'function' ? group.CoordinatorDevice() : null;
          const host = coord?.host || group.host;
          const devPort = coord?.port || group.port || 1400;
          if (!host || seenHosts.has(host)) continue;
          seenHosts.add(host);
          const cleanName = String(group.Name || `Sonos (${host})`).replace(/\s*\+\s*\d+$/, '').trim();
          results.push({
            id: `sonos-${host.replace(/[^a-zA-Z0-9]/g, '-')}`,
            name: cleanName || `Sonos (${host})`,
            type: 'sonos',
            available: true,
            host,
            port: devPort,
          });
        }
      } else {
        for (const dev of list) {
          const host = dev?.host;
          if (!host || seenHosts.has(host)) continue;
          seenHosts.add(host);
          let name = `Sonos (${host})`;
          try {
            const desc = await withTimeout(dev.deviceDescription(), 2000, 'Sonos desc timeout');
            if (desc?.roomName) name = desc.roomName;
            else if (desc?.displayName) name = desc.displayName;
          } catch {
            // Keep IP fallback name
          }
          results.push({
            id: `sonos-${host.replace(/[^a-zA-Z0-9]/g, '-')}`,
            name,
            type: 'sonos',
            available: true,
            host,
            port: dev.port || 1400,
          });
        }
      }
    } catch {
      // No Sonos devices found or network interface unavailable
    }
    return results;
  }

  async function discoverCastDevices() {
    const bonjourMod = await loadBonjour();
    const BonjourCtor = bonjourMod?.Bonjour || bonjourMod?.default;
    if (!BonjourCtor) return [];

    return new Promise((resolve) => {
      const found = new Map();
      let instance = null;
      let browser = null;

      const finish = () => {
        try {
          browser?.stop();
        } catch {
          // Ignore stop error
        }
        try {
          instance?.destroy();
        } catch {
          // Ignore destroy error
        }
        resolve(Array.from(found.values()));
      };

      try {
        instance = new BonjourCtor();
        browser = instance.find({ type: 'googlecast' }, (service) => {
          const ipv4List = (service.addresses || []).filter(
            (addr) => /^\d+\.\d+\.\d+\.\d+$/.test(addr) && !isTailscaleIp(addr) && !isLinkLocalIp(addr),
          );
          const refIp =
            service.referer?.address && /^\d+\.\d+\.\d+\.\d+$/.test(service.referer.address)
              ? service.referer.address
              : '';
          const host = ipv4List[0] || (!isTailscaleIp(refIp) ? refIp : '');
          if (!host) return;

          const txt = service.txt || {};
          const rawId = txt.id || host.replace(/[^a-zA-Z0-9]/g, '-');
          const id = `cast-${String(rawId).slice(0, 24)}`;
          const friendlyName = String(txt.fn || service.name || `Cast (${host})`).trim();

          found.set(id, {
            id,
            name: friendlyName,
            type: 'cast',
            available: true,
            host,
            port: Number(service.port) || 8009,
          });
        });

        setTimeout(finish, 3500);
      } catch {
        finish();
      }
    });
  }

  async function refreshDevices() {
    if (isRefreshing) return;
    isRefreshing = true;
    const now = Date.now();
    try {
      const [sonosList, castList] = await Promise.all([
        discoverSonosDevices(),
        discoverCastDevices(),
      ]);
      const seenIds = new Set();

      for (const dev of [...sonosList, ...castList]) {
        seenIds.add(dev.id);
        discovered.set(dev.id, { ...dev, available: true, lastSeenMs: now });
      }

      // Mark unseen devices unavailable and eventually prune stale ones
      for (const [id, existing] of discovered.entries()) {
        if (!seenIds.has(id)) {
          if (now - (existing.lastSeenMs || 0) > STALE_DEVICE_TTL_MS) {
            discovered.delete(id);
            closeCastSession(id);
          } else {
            discovered.set(id, { ...existing, available: false });
          }
        }
      }
    } finally {
      isRefreshing = false;
    }
  }

  function closeCastSession(deviceId) {
    const sess = castSessions.get(deviceId);
    if (!sess) return;
    castSessions.delete(deviceId);
    try {
      sess.client?.close();
    } catch {
      // Ignore close error
    }
  }

  function isCastTransportError(err) {
    const msg = String(err?.message || err || '').toLowerCase();
    return (
      msg.includes('timeout') ||
      msg.includes('timed out') ||
      msg.includes('econn') ||
      msg.includes('ehost') ||
      msg.includes('epipe') ||
      msg.includes('closed') ||
      msg.includes('socket') ||
      msg.includes('not connected')
    );
  }

  async function hydrateCastMediaSession(player, device) {
    if (!player) return false;
    if (player.media?.currentSession?.mediaSessionId != null) {
      return true;
    }
    try {
      const status = await withTimeout(
        new Promise((resolve, reject) => {
          player.getStatus((err, res) => {
            if (err) reject(err);
            else resolve(res);
          });
        }),
        4000,
        `Cast "${device.name}" status timeout`,
      );
      if (status && status.mediaSessionId != null) {
        if (player.media) {
          player.media.currentSession = status;
        }
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function getCastSession(device) {
    const existing = castSessions.get(device.id);
    if (existing?.client && existing?.player) {
      return existing;
    }
    const inflight = castConnectPromises.get(device.id);
    if (inflight) {
      return inflight;
    }
    const castMod = await loadCast();
    if (!castMod?.Client || !castMod?.DefaultMediaReceiver) {
      throw new Error('Google Cast driver is not available');
    }

    const connectPromise = withTimeout(
      new Promise((resolve, reject) => {
        const client = new castMod.Client();
        let settled = false;

        const fail = (err) => {
          closeCastSession(device.id);
          try {
            client.close();
          } catch {
            // Ignore
          }
          if (!settled) {
            settled = true;
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        };

        client.on('error', fail);

        client.on('close', () => {
          if (castSessions.get(device.id)?.client === client) {
            castSessions.delete(device.id);
          }
        });

        const onPlayerReady = (playerErr, player, joinedExisting) => {
          if (playerErr || !player) {
            fail(playerErr || new Error('Failed to launch Cast receiver'));
            return;
          }
          player.on?.('close', () => {
            if (castSessions.get(device.id)?.player === player) {
              castSessions.delete(device.id);
            }
          });
          const sess = { client, player };
          castSessions.set(device.id, sess);

          const finish = () => {
            if (!settled) {
              settled = true;
              resolve(sess);
            }
          };

          if (joinedExisting) {
            // Populate mediaSessionId immediately after joining an active receiver
            player.getStatus((_statusErr, status) => {
              if (status && status.mediaSessionId != null && player.media) {
                player.media.currentSession = status;
              }
              finish();
            });
          } else {
            finish();
          }
        };

        client.connect({ host: device.host, port: device.port || 8009 }, () => {
          // Prefer joining an already-running DefaultMediaReceiver session so we don't reset playback
          if (typeof client.getSessions === 'function' && typeof client.join === 'function') {
            client.getSessions((sessErr, sessions) => {
              const running =
                !sessErr && Array.isArray(sessions)
                  ? sessions.find((s) => s?.appId === castMod.DefaultMediaReceiver.APP_ID)
                  : null;
              if (running) {
                client.join(running, castMod.DefaultMediaReceiver, (joinErr, player) => {
                  if (!joinErr && player) {
                    onPlayerReady(null, player, true);
                  } else {
                    client.launch(castMod.DefaultMediaReceiver, (lErr, p) =>
                      onPlayerReady(lErr, p, false),
                    );
                  }
                });
                return;
              }
              client.launch(castMod.DefaultMediaReceiver, (lErr, p) =>
                onPlayerReady(lErr, p, false),
              );
            });
          } else {
            client.launch(castMod.DefaultMediaReceiver, (lErr, p) =>
              onPlayerReady(lErr, p, false),
            );
          }
        });
      }),
      CONTROL_TIMEOUT_MS,
      `Timed out connecting to ${device.name}`,
    ).finally(() => {
      castConnectPromises.delete(device.id);
    });

    castConnectPromises.set(device.id, connectPromise);
    return connectPromise;
  }

  async function getSonosClient(device) {
    const sonosMod = await loadSonos();
    const SonosCtor = sonosMod?.Sonos;
    if (!SonosCtor) throw new Error('Sonos driver is not available');
    return new SonosCtor(device.host, device.port || 1400);
  }

  const defaultAdapters = {
    sonos: {
      async transfer(device, streamInfo, positionSec) {
        const sonos = await getSonosClient(device);
        const metadata = buildDidlMetadata(streamInfo);
        await withTimeout(
          sonos.setAVTransportURI({
            uri: streamInfo.streamUrl,
            metadata,
            onlySetUri: false,
          }),
          CONTROL_TIMEOUT_MS,
          `Sonos "${device.name}" did not respond`,
        );
        const startSec = Math.max(0, Math.floor(Number(positionSec) || 0));
        if (startSec > 1) {
          try {
            await withTimeout(sonos.seek(startSec), 3000, 'Sonos seek timeout');
          } catch {
            // Some firmware rejects seek before buffer ready; playback still started
          }
        }
      },
      async getVolume(device) {
        const sonos = await getSonosClient(device);
        const v = await withTimeout(sonos.getVolume(), 2500, 'Sonos getVolume timeout');
        return Number.isFinite(Number(v)) ? clamp(Number(v) / 100, 0, 1) : null;
      },
      async control(device, action, value) {
        const sonos = await getSonosClient(device);
        switch (action) {
          case 'play':
            await withTimeout(sonos.play(), CONTROL_TIMEOUT_MS, `Sonos "${device.name}" play failed`);
            return;
          case 'pause':
            await withTimeout(sonos.pause(), CONTROL_TIMEOUT_MS, `Sonos "${device.name}" pause failed`);
            return;
          case 'seek':
            await withTimeout(
              sonos.seek(Math.max(0, Math.floor(Number(value) || 0))),
              CONTROL_TIMEOUT_MS,
              `Sonos "${device.name}" seek failed`,
            );
            return;
          case 'volume':
            await withTimeout(
              sonos.setVolume(Math.round(clamp(value, 0, 1) * 100)),
              CONTROL_TIMEOUT_MS,
              `Sonos "${device.name}" volume failed`,
            );
            return;
          case 'next':
            await withTimeout(sonos.next(), CONTROL_TIMEOUT_MS, `Sonos "${device.name}" next failed`);
            return;
          case 'prev':
            await withTimeout(sonos.previous(), CONTROL_TIMEOUT_MS, `Sonos "${device.name}" previous failed`);
            return;
          default:
            throw new Error(`Unsupported action: ${action}`);
        }
      },
    },
    cast: {
      async transfer(device, streamInfo, positionSec) {
        const { player } = await getCastSession(device);
        const media = {
          contentId: streamInfo.streamUrl,
          contentType: streamInfo.mimeType || 'audio/mpeg',
          streamType: 'BUFFERED',
          metadata: {
            type: 3,
            metadataType: 3,
            title: streamInfo.title,
            artist: streamInfo.artist,
            albumName: streamInfo.album,
            images: streamInfo.coverUrl ? [{ url: streamInfo.coverUrl }] : [],
          },
        };
        const startSec = Math.max(0, Number(positionSec) || 0);
        const options = {
          autoplay: true,
          currentTime: startSec,
        };

        const status = await withTimeout(
          new Promise((resolve, reject) => {
            player.load(media, options, (err, st) => {
              if (err) reject(err);
              else resolve(st);
            });
          }),
          CONTROL_TIMEOUT_MS,
          `Cast "${device.name}" failed to load track`,
        );

        // castv2-client's MediaController.load() does NOT store status on currentSession;
        // populate it immediately so subsequent pause/play/seek calls always have mediaSessionId.
        if (status && status.mediaSessionId != null && player.media) {
          player.media.currentSession = status;
        } else {
          await hydrateCastMediaSession(player, device);
        }

        lastCastState.set(device.id, { streamInfo, lastPosSec: startSec });
      },
      async getVolume(device) {
        const { client } = await getCastSession(device);
        const vol = await withTimeout(
          new Promise((resolve, reject) => {
            client.getVolume((err, res) => {
              if (err) reject(err);
              else resolve(res);
            });
          }),
          2500,
          'Cast getVolume timeout',
        );
        if (!vol) return null;
        return vol.muted ? 0 : clamp(vol.level, 0, 1);
      },
      async control(device, action, value) {
        const { client, player } = await getCastSession(device);
        const callPlayer = (method, ...args) =>
          withTimeout(
            new Promise((resolve, reject) => {
              player[method](...args, (err, status) => {
                if (err) {
                  reject(err);
                } else {
                  if (status && status.mediaSessionId != null && player.media) {
                    player.media.currentSession = status;
                  }
                  resolve(status);
                }
              });
            }),
            CONTROL_TIMEOUT_MS,
            `Cast "${device.name}" ${method} failed`,
          );

        const runMediaCommand = async (method, ...args) => {
          const hasSession = await hydrateCastMediaSession(player, device);
          if (!hasSession) {
            if (method === 'pause') {
              // Receiver has no active media session; already paused/idle
              return;
            }
            const last = lastCastState.get(device.id);
            if (last?.streamInfo) {
              const targetSec = method === 'seek' ? Math.max(0, Number(args[0]) || 0) : last.lastPosSec;
              await defaultAdapters.cast.transfer(device, last.streamInfo, targetSec);
              return;
            }
            throw new Error('No active media session on TV');
          }

          try {
            await callPlayer(method, ...args);
          } catch (firstErr) {
            // If session ID went stale between commands, refresh via getStatus and retry once
            if (player.media) {
              player.media.currentSession = null;
            }
            const refreshed = await hydrateCastMediaSession(player, device);
            if (refreshed) {
              await callPlayer(method, ...args);
              return;
            }
            if (method === 'pause') {
              return;
            }
            const last = lastCastState.get(device.id);
            if (last?.streamInfo && (method === 'seek' || method === 'play')) {
              const targetSec = method === 'seek' ? Math.max(0, Number(args[0]) || 0) : last.lastPosSec;
              await defaultAdapters.cast.transfer(device, last.streamInfo, targetSec);
              return;
            }
            throw firstErr;
          }
        };

        switch (action) {
          case 'play':
            await runMediaCommand('play');
            return;
          case 'pause':
            await runMediaCommand('pause');
            return;
          case 'seek': {
            const targetSec = Math.max(0, Number(value) || 0);
            const last = lastCastState.get(device.id);
            if (last) last.lastPosSec = targetSec;
            await runMediaCommand('seek', targetSec);
            return;
          }
          case 'volume': {
            const level = clamp(value, 0, 1);
            await withTimeout(
              new Promise((resolve, reject) => {
                client.setVolume({ level, muted: level <= 0 }, (err, vol) => {
                  if (err) reject(err);
                  else resolve(vol);
                });
              }),
              CONTROL_TIMEOUT_MS,
              `Cast "${device.name}" volume failed`,
            );
            return;
          }
          case 'next':
          case 'prev':
            // Track queue is managed by SpotiFree client via /api/playback/transfer
            return;
          default:
            throw new Error(`Unsupported action: ${action}`);
        }
      },
    },
  };

  const activeAdapters = adapters || defaultAdapters;

  function getDevices() {
    const external = Array.from(discovered.values())
      .map((d) => ({
        id: d.id,
        name: d.name,
        type: d.type,
        available: Boolean(d.available),
      }))
      .sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name));

    return [
      { id: 'local', name: 'This phone', type: 'local', available: true },
      ...external,
    ];
  }

  function registerDeviceForTest(dev) {
    discovered.set(dev.id, { ...dev, available: dev.available ?? true, lastSeenMs: Date.now() });
  }

  async function pauseQuietly(deviceId) {
    if (!deviceId || deviceId === 'local') return;
    const dev = discovered.get(deviceId);
    if (!dev) return;
    const adapter = activeAdapters[dev.type];
    if (!adapter) return;
    try {
      await adapter.control(dev, 'pause');
    } catch {
      // Ignore failure when pausing a previous/offline speaker
    }
  }

  async function transferPlayback({ targetId, trackId, positionSec = 0 }) {
    const target = String(targetId || 'local').trim();
    const prevTarget = activeDeviceId;

    if (prevTarget && prevTarget !== 'local' && prevTarget !== target) {
      await pauseQuietly(prevTarget);
    }

    if (target === 'local') {
      activeDeviceId = 'local';
      return { ok: true, targetId: 'local', positionSec: Math.max(0, Number(positionSec) || 0) };
    }

    const device = discovered.get(target);
    if (!device) {
      const err = new Error('Target device not found on the local network');
      err.statusCode = 404;
      throw err;
    }

    const entry = trackId ? getTrackById(trackId) : null;
    if (!entry) {
      const err = new Error('Only tracks stored on your Raspberry Pi NAS can stream to network speakers');
      err.statusCode = 400;
      throw err;
    }

    const adapter = activeAdapters[device.type];
    if (!adapter) {
      const err = new Error(`Unsupported device type: ${device.type}`);
      err.statusCode = 400;
      throw err;
    }

    const streamInfo = buildTrackStreamInfo(entry);

    try {
      await adapter.transfer(device, streamInfo, positionSec);
      device.available = true;
      device.lastSeenMs = Date.now();
      activeDeviceId = target;

      let currentVolume = null;
      if (typeof adapter.getVolume === 'function') {
        try {
          currentVolume = await adapter.getVolume(device);
        } catch {
          // Non-fatal: keep client slider unchanged if speaker doesn't report volume
        }
      }

      return {
        ok: true,
        targetId: target,
        deviceName: device.name,
        streamUrl: streamInfo.streamUrl,
        positionSec: Math.max(0, Number(positionSec) || 0),
        volume: currentVolume,
      };
    } catch (cause) {
      device.available = false;
      if (device.type === 'cast') closeCastSession(device.id);
      const err = new Error(
        `Could not start playback on "${device.name}": ${cause?.message || 'speaker unreachable'}`,
      );
      err.statusCode = 502;
      throw err;
    }
  }

  async function controlPlayback({ targetId, action, value }) {
    const target = String(targetId || activeDeviceId || 'local').trim();
    const act = String(action || '').trim().toLowerCase();
    const validActions = new Set(['play', 'pause', 'seek', 'next', 'prev', 'volume']);
    if (!validActions.has(act)) {
      const err = new Error(`Unsupported playback action: ${action}`);
      err.statusCode = 400;
      throw err;
    }

    if (target === 'local') {
      return { ok: true, targetId: 'local', action: act };
    }

    const device = discovered.get(target);
    if (!device) {
      const err = new Error('Target device not found');
      err.statusCode = 404;
      throw err;
    }

    const adapter = activeAdapters[device.type];
    if (!adapter) {
      const err = new Error(`Unsupported device type: ${device.type}`);
      err.statusCode = 400;
      throw err;
    }

    try {
      await adapter.control(device, act, value);
      device.available = true;
      device.lastSeenMs = Date.now();
      return { ok: true, targetId: target, action: act, value };
    } catch (cause) {
      if (device.type === 'cast' && isCastTransportError(cause)) {
        device.available = false;
        closeCastSession(device.id);
      } else if (device.type !== 'cast') {
        device.available = false;
      }
      const err = new Error(
        `Could not control "${device.name}": ${cause?.message || 'speaker unreachable'}`,
      );
      err.statusCode = 502;
      throw err;
    }
  }

  function start() {
    if (!enableDiscovery) return;
    void refreshDevices();
    refreshTimer = setInterval(() => {
      void refreshDevices();
    }, DISCOVERY_INTERVAL_MS);
    refreshTimer.unref?.();
  }

  function stop() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    for (const id of Array.from(castSessions.keys())) {
      closeCastSession(id);
    }
  }

  return {
    start,
    stop,
    refreshDevices,
    getDevices,
    getActiveDeviceId: () => activeDeviceId,
    getLanHost,
    transferPlayback,
    controlPlayback,
    registerDeviceForTest,
  };
}
