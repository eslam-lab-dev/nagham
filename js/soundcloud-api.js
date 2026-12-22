// js/soundcloud-api.js — direct SoundCloud search + stream resolution for public,
// streamable tracks, using SoundCloud's public web API (api-v2) the way the SoundCloud
// web player does. The official developer API requires an Artist Pro subscription, so
// no app key is used; requests go through free public CORS relays because api-v2 does
// not allow cross-origin reads from other sites. Nothing is downloaded or stored:
// the resolved signed HLS/MP3 URL is played directly in the player.

import {
  soundCloudSearchUrl,
  soundCloudStreamResolveUrl,
  extractSoundCloudClientId,
  normalizeSoundCloudTrack,
  chooseSoundCloudTranscoding,
  SOUNDCLOUD_DEFAULT_CLIENT_ID,
} from './catalog.js';

const CID_KEY = 'nagham:sc_cid';
let clientIdPromise = null;
let memoryCid = '';

// Free, keyless CORS relays, tried in order.
export const SC_PROXIES = [
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url) => `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`,
];

function readCachedCid() {
  try {
    const raw = JSON.parse(localStorage.getItem(CID_KEY) || 'null');
    if (raw && raw.id && Date.now() - (raw.at || 0) < 12 * 3600 * 1000) return raw.id;
  } catch {
    /* storage blocked */
  }
  return memoryCid;
}

function saveCid(id) {
  memoryCid = id;
  try {
    localStorage.setItem(CID_KEY, JSON.stringify({ id, at: Date.now() }));
  } catch {
    /* storage blocked: keep in memory */
  }
}

async function fetchViaProxy(target, { as = 'json', timeoutMs = 6500, fetchImpl = null } = {}) {
  const doFetch = fetchImpl || fetch;
  const errors = [];
  for (const wrap of SC_PROXIES) {
    const url = wrap(target);
    let timer = null;
    let controller = null;
    let signal;
    if (typeof AbortController !== 'undefined') {
      controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);
      signal = controller.signal;
    }
    try {
      const res = await doFetch(url, { signal, headers: { Accept: 'application/json,text/plain,*/*' } });
      if (!res || !res.ok) {
        errors.push(`http_${res ? res.status : 0}`);
        continue;
      }
      const text = await res.text();
      let body = text;
      if (url.includes('allorigins.win/get')) {
        try {
          const wrapped = JSON.parse(text);
          if (wrapped && typeof wrapped.contents === 'string') body = wrapped.contents;
        } catch {
          /* fall through and try raw text */
        }
      }
      if (as === 'text') return body;
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object') return parsed;
      errors.push('bad_json');
    } catch (err) {
      errors.push(String((err && err.message) || err));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const err = new Error('proxy_failed');
  err.errors = errors;
  err.authFailed = errors.some((e) => /^http_(401|403|404)$/.test(String(e)));
  throw err;
}

export async function soundCloudClientId(force = false) {
  if (!force) {
    const cached = readCachedCid();
    if (cached) return cached;
  }
  if (!force && clientIdPromise) return clientIdPromise;
  clientIdPromise = (async () => {
    try {
      const html = await fetchViaProxy('https://soundcloud.com/', { as: 'text', timeoutMs: 10000 });
      const id = extractSoundCloudClientId(html);
      if (id) {
        saveCid(id);
        return id;
      }
    } catch {
      /* fall back to the built-in public web client id */
    }
    if (memoryCid) return memoryCid;
    saveCid(SOUNDCLOUD_DEFAULT_CLIENT_ID);
    return SOUNDCLOUD_DEFAULT_CLIENT_ID;
  })().finally(() => {
    clientIdPromise = null;
  });
  return clientIdPromise;
}

function withClientId(url, cid) {
  const u = new URL(url);
  u.searchParams.set('client_id', cid);
  return u.toString();
}

async function scGet(baseUrl) {
  let cid = await soundCloudClientId();
  try {
    return await fetchViaProxy(withClientId(baseUrl, cid));
  } catch (err) {
    // Only a rejected client id warrants a refresh; plain relay failures fail fast.
    if (!err || !err.authFailed) throw err;
    cid = await soundCloudClientId(true);
    return fetchViaProxy(withClientId(baseUrl, cid));
  }
}

export async function searchSoundCloud(query, limit = 20) {
  const q = String(query || '').trim();
  if (!q) return [];
  const base = soundCloudSearchUrl(q, { clientId: '__', limit });
  const data = await scGet(base);
  const collection = data && Array.isArray(data.collection) ? data.collection : [];
  return collection.map(normalizeSoundCloudTrack).filter(Boolean).slice(0, limit);
}

// Resolve the signed stream URL for a normalized SoundCloud track.
export async function resolveSoundCloudUrl(track, quality = 'balanced') {
  if (!track || track.source !== 'soundcloud' || !track.sc) throw new Error('not_soundcloud');
  const transcoding = chooseSoundCloudTranscoding(track, quality);
  if (!transcoding) throw new Error('no_transcoding');
  const base = soundCloudStreamResolveUrl(transcoding.url, {
    clientId: '__',
    authorization: track.sc.authorization,
  });
  const data = await scGet(base);
  const url = data && typeof data.url === 'string' ? data.url : '';
  if (!/^https:\/\//.test(url)) throw new Error('no_stream_url');
  return { url, protocol: transcoding.protocol, preset: transcoding.preset };
}
