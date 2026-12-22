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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Free, keyless CORS relays, tried in order. Several so one dead relay never kills search.
export const SC_PROXIES = [
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url) => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(url)}`,
  (url) => `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`,
  (url) => `https://api.cors.lol/?url=${encodeURIComponent(url)}`,
  (url) => `https://cors.eu.org/${url}`,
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

// Test hook: drop in-memory client-id state.
export function resetSoundCloudApiState() {
  memoryCid = '';
  clientIdPromise = null;
}

export async function fetchViaProxy(target, opts = {}) {
  const {
    as = 'json',
    timeoutMs = 5500,
    fetchImpl = null,
    rounds = 2,
    backoffMs = 200,
    sleepImpl = sleep,
    maxProxies = SC_PROXIES.length,
  } = opts;
  const doFetch = fetchImpl || fetch;
  const errors = [];
  let authFailed = false;

  for (let round = 0; round < Math.max(1, rounds); round++) {
    if (round > 0 && backoffMs > 0) await sleepImpl(backoffMs * round);
    for (const wrap of SC_PROXIES.slice(0, Math.max(1, maxProxies))) {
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
          const status = res ? res.status : 0;
          if (status === 401 || status === 403) authFailed = true;
          errors.push(`http_${status}`);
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
        if (err && err.name === 'SyntaxError') errors.push('bad_json');
        else errors.push(String((err && err.message) || err));
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    // A rejected client id (HTTP 401/403) will never fix itself by hitting other relays.
    if (authFailed) break;
  }
  const err = new Error('proxy_failed');
  err.errors = errors;
  err.authFailed = authFailed;
  throw err;
}

export async function soundCloudClientId(force = false, opts = {}) {
  if (!force) {
    const cached = readCachedCid();
    if (cached) return cached;
  }
  if (!force && clientIdPromise) return clientIdPromise;
  clientIdPromise = (async () => {
    try {
      const html = await fetchViaProxy('https://soundcloud.com/', {
        as: 'text',
        timeoutMs: 7000,
        rounds: 1,
        maxProxies: 3,
        fetchImpl: opts.fetchImpl,
      });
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

async function scGet(baseUrl, opts = {}) {
  let cid = await soundCloudClientId(false, opts);
  let refreshed = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetchViaProxy(withClientId(baseUrl, cid), opts);
    } catch (err) {
      // Only a rejected client id warrants a refresh; relay failures already exhausted retries.
      if (err && err.authFailed && !refreshed) {
        refreshed = true;
        cid = await soundCloudClientId(true, opts);
        continue;
      }
      throw err;
    }
  }
  throw new Error('proxy_failed');
}

export async function searchSoundCloud(query, limit = 20, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const base = soundCloudSearchUrl(q, { clientId: '__', limit });
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await scGet(base, opts);
      const collection = data && Array.isArray(data.collection) ? data.collection : null;
      if (collection) return collection.map(normalizeSoundCloudTrack).filter(Boolean).slice(0, limit);
      lastErr = new Error('bad_response');
    } catch (err) {
      lastErr = err;
      // A 401/403 was already handled inside scGet; don't hammer a dead relay stack twice.
      if (err && err.authFailed) throw err;
    }
    if (attempt === 0 && opts.retryDelayMs !== 0) {
      await (opts.sleepImpl || sleep)(opts.retryDelayMs || 350);
    }
  }
  throw lastErr || new Error('soundcloud_search_failed');
}

// Resolve the signed stream URL for a normalized SoundCloud track.
export async function resolveSoundCloudUrl(track, quality = 'balanced', opts = {}) {
  if (!track || track.source !== 'soundcloud' || !track.sc) throw new Error('not_soundcloud');
  const transcoding = chooseSoundCloudTranscoding(track, quality);
  if (!transcoding) throw new Error('no_transcoding');
  const base = soundCloudStreamResolveUrl(transcoding.url, {
    clientId: '__',
    authorization: track.sc.authorization,
  });
  const data = await scGet(base, opts);
  const url = data && typeof data.url === 'string' ? data.url : '';
  if (!/^https:\/\//.test(url)) throw new Error('no_stream_url');
  return { url, protocol: transcoding.protocol, preset: transcoding.preset };
}
