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

// Which free CORS relays have been answering lately (higher = healthier).
const relayHealth = [0, 0, 0, 0, 0, 0, 0, 0];
// Recent successful searches, so a second search for the same words is instant.
const searchCache = new Map();
const inflightSearches = new Map();
const SEARCH_CACHE_TTL = 10 * 60 * 1000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Free, keyless CORS relays. Live traces: allorigins /raw is now the one that answers
// (~12 s for a search payload) and /get has started returning 408, so /raw goes first
// with a long timeout; corsproxy.io and cors.lol return 401 and codetabs/cors.eu.org
// fail CORS, so they stay last with short timeouts.
export const SC_PROXIES = [
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`,
  (url) => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(url)}`,
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url) => `https://api.cors.lol/?url=${encodeURIComponent(url)}`,
  (url) => `https://cors.eu.org/${url}`,
  (url) => `https://test.cors.workers.dev/?${url}`,
];
export const SC_PROXY_TIMEOUT_MS = [20000, 12000, 4000, 4000, 4000, 4000, 4000];
const RELAY_STORE_KEY = 'nagham:sc_relay_health';

function loadRelayHealth() {
  try {
    const raw = JSON.parse(localStorage.getItem(RELAY_STORE_KEY) || 'null');
    if (raw && Array.isArray(raw.scores) && raw.scores.length === relayHealth.length) {
      for (let i = 0; i < relayHealth.length; i++) {
        const v = Number(raw.scores[i]);
        if (Number.isFinite(v)) relayHealth[i] = Math.max(-5, Math.min(5, v));
      }
    }
  } catch {
    /* storage blocked */
  }
}
loadRelayHealth();

function saveRelayHealth() {
  try {
    localStorage.setItem(RELAY_STORE_KEY, JSON.stringify({ scores: relayHealth, at: Date.now() }));
  } catch {
    /* storage blocked */
  }
}

function orderedRelayIndexes(maxProxies) {
  return SC_PROXIES.map((_, i) => i)
    .sort((a, b) => (relayHealth[b] || 0) - (relayHealth[a] || 0) || a - b)
    .slice(0, Math.max(1, maxProxies));
}

function markRelay(index, ok) {
  const next = (relayHealth[index] || 0) + (ok ? 1 : -1);
  relayHealth[index] = Math.max(-5, Math.min(5, next));
  saveRelayHealth();
}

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
  searchCache.clear();
  inflightSearches.clear();
  for (let i = 0; i < relayHealth.length; i++) relayHealth[i] = 0;
}

export function relayHealthSnapshot() {
  return relayHealth.slice();
}

export async function fetchViaProxy(target, opts = {}) {
  const {
    as = 'json',
    timeoutMs = 0,
    fetchImpl = null,
    rounds = 1,
    backoffMs = 200,
    sleepImpl = sleep,
    maxProxies = SC_PROXIES.length,
  } = opts;
  const doFetch = fetchImpl || fetch;
  const errors = [];
  let authFailed = false;
  // When timeoutMs is given it is the overall budget for the whole call across relays.
  const budgetEnd = timeoutMs ? Date.now() + timeoutMs : 0;

  for (let round = 0; round < Math.max(1, rounds); round++) {
    if (budgetEnd && Date.now() >= budgetEnd) break;
    if (round > 0 && backoffMs > 0) await sleepImpl(backoffMs * round);
    for (const relayIndex of orderedRelayIndexes(maxProxies)) {
      if (budgetEnd && Date.now() >= budgetEnd) break;
      const wrap = SC_PROXIES[relayIndex];
      const url = wrap(target);
      // Per-relay timeout: allorigins /get gets 25 s so a big payload finishes arriving.
      const baseTimeout = SC_PROXY_TIMEOUT_MS[relayIndex] || 5000;
      let attemptTimeout = timeoutMs ? Math.min(baseTimeout, timeoutMs) : baseTimeout;
      if (budgetEnd) attemptTimeout = Math.min(attemptTimeout, Math.max(1, budgetEnd - Date.now()));
      let timer = null;
      let controller = null;
      let signal;
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        timer = setTimeout(() => controller.abort(), attemptTimeout);
        signal = controller.signal;
      }
      try {
        const res = await doFetch(url, { signal, headers: { Accept: 'application/json,text/plain,*/*' } });
        if (!res || !res.ok) {
          const status = res ? res.status : 0;
          if (status === 401 || status === 403) authFailed = true;
          markRelay(relayIndex, false);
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
        if (as === 'text') {
          markRelay(relayIndex, true);
          return body;
        }
        const parsed = JSON.parse(body);
        if (parsed && typeof parsed === 'object') {
          markRelay(relayIndex, true);
          return parsed;
        }
        markRelay(relayIndex, false);
        errors.push('bad_json');
      } catch (err) {
        markRelay(relayIndex, false);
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
    // Use the built-in public web id straight away (no extra round-trip before
    // search). It gets refreshed below only if SoundCloud answers 401/403.
    return SOUNDCLOUD_DEFAULT_CLIENT_ID;
  }
  if (clientIdPromise) return clientIdPromise;
  clientIdPromise = (async () => {
    try {
      const html = await fetchViaProxy('https://soundcloud.com/', {
        as: 'text',
        timeoutMs: 6000,
        rounds: 1,
        maxProxies: 2,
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

async function fetchSearchSoundCloud(q, limit, opts) {
  const base = soundCloudSearchUrl(q, { clientId: '__', limit });
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await scGet(base, opts);
      const collection = data && Array.isArray(data.collection) ? data.collection : null;
      if (collection) {
        const tracks = collection.map(normalizeSoundCloudTrack).filter(Boolean);
        searchCache.set(q, { at: Date.now(), tracks });
        return tracks;
      }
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

export async function searchSoundCloud(query, limit = 20, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  if (!opts.force) {
    const hit = searchCache.get(q);
    if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL) return hit.tracks.slice(0, limit);
    // Same query already on its way (e.g. started as a prefetch): share that request.
    const pending = inflightSearches.get(q);
    if (pending) {
      const tracks = await pending;
      return tracks.slice(0, limit);
    }
  }
  const p = fetchSearchSoundCloud(q, limit, opts);
  inflightSearches.set(q, p);
  try {
    const tracks = await p;
    return tracks.slice(0, limit);
  } finally {
    if (inflightSearches.get(q) === p) inflightSearches.delete(q);
  }
}

// Start a SoundCloud search early (as the user types) so the slow free relay has a
// head start; the real search reuses the same in-flight request or the cache.
export function prefetchSoundCloud(query, limit = 12) {
  const q = String(query || '').trim();
  if (!q || q.length < 2) return;
  const hit = searchCache.get(q);
  if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL) return;
  if (inflightSearches.has(q)) return;
  searchSoundCloud(q, limit).catch(() => {});
}

// Every transcoding worth trying for this track, best first: progressive MP3 (direct
// <audio>/<video> playback on every browser incl iOS Safari) before HLS, then the
// quality-matched pick, then the rest.
export function soundCloudTranscodingCandidates(track, quality = 'balanced') {
  const list = track && track.sc && Array.isArray(track.sc.transcodings) ? track.sc.transcodings.slice() : [];
  if (!list.length) return [];
  const rank = (t) => {
    const p = `${t.preset || ''} ${t.mime || ''}`.toLowerCase();
    if (/aac_256|mp3_256|hq/.test(p)) return 256;
    if (/aac_160|mp3_160/.test(p)) return 160;
    if (/abr_sq|aac_128|mp3_128/.test(p)) return 128;
    if (/aac_96|mp3_96/.test(p)) return 96;
    if (/aac_64|mp3_64/.test(p)) return 64;
    return 100;
  };
  const progressive = list.filter((t) => t.protocol === 'progressive').sort((a, b) => rank(b) - rank(a));
  const hls = list.filter((t) => t.protocol !== 'progressive').sort((a, b) => rank(b) - rank(a));
  const picked = chooseSoundCloudTranscoding(track, quality);
  const ordered = [];
  const add = (t) => {
    if (t && !ordered.some((x) => x.url === t.url)) ordered.push(t);
  };
  for (const t of progressive) add(t);
  add(picked);
  for (const t of hls) add(t);
  for (const t of list) add(t);
  return ordered;
}

// Resolve the signed stream URL for one transcoding of a normalized SoundCloud track.
export async function resolveSoundCloudStream(track, transcoding, opts = {}) {
  if (!track || track.source !== 'soundcloud' || !track.sc) throw new Error('not_soundcloud');
  if (!transcoding || !transcoding.url) throw new Error('no_transcoding');
  const base = soundCloudStreamResolveUrl(transcoding.url, {
    clientId: '__',
    authorization: track.sc.authorization,
  });
  const data = await scGet(base, opts);
  const url = data && typeof data.url === 'string' ? data.url : '';
  if (!/^https:\/\//.test(url)) throw new Error('no_stream_url');
  return { url, protocol: transcoding.protocol, preset: transcoding.preset };
}

// Resolve the signed stream URL for a normalized SoundCloud track.
export async function resolveSoundCloudUrl(track, quality = 'balanced', opts = {}) {
  const list = soundCloudTranscodingCandidates(track, quality);
  if (!list.length) throw new Error('no_transcoding');
  return resolveSoundCloudStream(track, list[0], opts);
}
