// js/core.js
// Pure, dependency-free helpers shared by the browser app and the node test suite.

export const AUDIUS_API = 'https://api.audius.co';
export const AUDIUS_FALLBACK_NODES = [AUDIUS_API];
export const APP_NAME = 'nagham';
export const ARTWORK_SIZES = ['150x150', '480x480', '1000x1000'];
// SoundCloud Widget events we subscribe to (via postMessage addEventListener).
export const SC_WIDGET_EVENTS = ['ready', 'play', 'pause', 'finish', 'playProgress', 'seek', 'error'];

/* ---------- URLs ---------- */

export function buildUrl(base, path, params = {}) {
  const cleanBase = String(base).replace(/\/+$/, '');
  const cleanPath = '/' + String(path).replace(/^\/+/, '').replace(/\/+$/, '');
  const url = new URL(cleanBase + cleanPath);
  const merged = { ...params };
  if (merged.app_name == null) merged.app_name = APP_NAME;
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === null || v === '') continue;
    url.searchParams.set(k, String(v));
  }
  return url.toString();
}

export function streamUrlFor(trackId, node) {
  return buildUrl(node, `/v1/tracks/${encodeURIComponent(trackId)}/stream`, { app_name: APP_NAME });
}

export function soundcloudEmbedUrl(trackUrl) {
  const params = {
    url: String(trackUrl).trim(),
    color: '#a855f7',
    auto_play: 'false',
    hide_related: 'true',
    show_comments: 'false',
    show_user: 'true',
    show_reposts: 'false',
    show_teaser: 'false',
    visual: 'true',
  };
  const u = new URL('https://w.soundcloud.com/player/');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

// Official SoundCloud Widget player URL for playing a track without any proxy:
// the iframe is served from soundcloud.com itself (no CORS), auto_play starts it,
// hide_related/visual=false keep it audio-only.
export function soundCloudWidgetUrl(trackUrl) {
  const params = {
    url: String(trackUrl).trim(),
    color: '#a855f7',
    auto_play: 'true',
    hide_related: 'true',
    show_comments: 'false',
    show_user: 'true',
    show_reposts: 'false',
    show_teaser: 'false',
    visual: 'false',
  };
  const u = new URL('https://w.soundcloud.com/player/');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

// The url SoundCloud's widget should play: the https permalink when we have it,
// otherwise the public api track URL built from the numeric id.
export function soundCloudWidgetTarget(track) {
  if (!track) return '';
  if (/^https:\/\//i.test(String(track.externalUrl || '').trim())) return String(track.externalUrl).trim();
  const scId = track.sc && track.sc.id ? String(track.sc.id) : '';
  const m = scId || (/^sc:(\d+)$/.exec(String(track.id || '')) || [])[1] || '';
  return m ? `https://api.soundcloud.com/tracks/${m}` : '';
}

export function soundcloudOEmbedUrl(trackUrl) {
  return `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(String(trackUrl).trim())}`;
}

export function isValidSoundCloudUrl(input) {
  let u;
  try {
    u = new URL(String(input || '').trim());
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'on.soundcloud.com') return true;
  if (host === 'soundcloud.com' || host === 'm.soundcloud.com') return u.pathname.length > 1;
  if (host.endsWith('.soundcloud.com')) {
    // player / api subdomains are not share links
    return false;
  }
  return false;
}

/* ---------- Audius node discovery + failover ---------- */

export function normalizeNodeHost(raw) {
  let value = raw;
  if (value && typeof value === 'object') {
    value = value.host || value.url || value.endpoint || value.apiEndpoint || '';
  }
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

export function normalizeNodes(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.data)
      ? payload.data
      : [];
  const out = [];
  for (const item of list) {
    const host = normalizeNodeHost(item);
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}

export class NodePool {
  constructor(nodes = []) {
    this.nodes = [];
    this.failures = new Map();
    this.setNodes(nodes);
  }

  setNodes(nodes) {
    this.nodes = [];
    for (const n of nodes || []) {
      const host = normalizeNodeHost(n);
      if (host && !this.nodes.includes(host)) this.nodes.push(host);
    }
    return this.nodes;
  }

  // Fewest recent failures first, original order as the tie-breaker.
  order() {
    return this.nodes
      .map((node, i) => ({ node, i, failures: this.failures.get(node) || 0 }))
      .sort((a, b) => a.failures - b.failures || a.i - b.i)
      .map((x) => x.node);
  }

  reportFailure(node) {
    this.failures.set(node, (this.failures.get(node) || 0) + 1);
  }

  reportSuccess(node) {
    this.failures.set(node, 0);
  }

  size() {
    return this.nodes.length;
  }
}

// Fetch JSON with node failover. Resolves to { data, node, url, attempts }.
export async function requestJson(path, params = {}, opts = {}) {
  const {
    pool = null,
    fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
    timeoutMs = 9000,
    init = {},
    maxAttempts = 4,
    signal,
  } = opts;
  if (!fetchImpl) throw new Error('fetch_unavailable');
  const nodes = pool ? pool.order() : opts.nodes || AUDIUS_FALLBACK_NODES;
  if (!nodes.length) {
    const err = new Error('no_audius_nodes');
    err.kind = 'no_nodes';
    throw err;
  }
  const errors = [];
  let attempts = 0;
  for (const node of nodes) {
    if (attempts >= maxAttempts) break;
    attempts += 1;
    const url = buildUrl(node, path, params);
    let controller = null;
    let timer = null;
    try {
      let reqSignal = signal;
      if (!reqSignal && typeof AbortController !== 'undefined') {
        controller = new AbortController();
        timer = setTimeout(() => controller.abort(), timeoutMs);
        reqSignal = controller.signal;
      }
      const res = await fetchImpl(url, { ...init, signal: reqSignal });
      if (!res) throw new Error('empty_response');
      const status = Number(res.status) || 0;
      // A 4xx (other than timeout / rate limit) is an API answer, not a node failure.
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        const err = new Error(`http_${status}`);
        err.kind = 'http';
        err.status = status;
        err.url = url;
        throw err;
      }
      if (!res.ok) throw new Error(`http_${status}`);
      const data = await res.json();
      if (pool && typeof pool.reportSuccess === 'function') pool.reportSuccess(node);
      return { data, node, url, attempts };
    } catch (err) {
      if (err && err.kind === 'http') throw err;
      if (pool && typeof pool.reportFailure === 'function') pool.reportFailure(node);
      errors.push(`${node}: ${err && err.message ? err.message : 'error'}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const err = new Error('audius_unreachable');
  err.kind = 'failover';
  err.errors = errors;
  throw err;
}

// Fetch JSON from a public, CORS-friendly endpoint with a hard timeout.
export async function fetchJson(url, opts = {}) {
  const {
    fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
    timeoutMs = 8000,
    init = {},
    signal,
  } = opts;
  if (!fetchImpl) throw new Error('fetch_unavailable');
  let controller = null;
  let timer = null;
  let reqSignal = signal;
  if (!reqSignal && typeof AbortController !== 'undefined') {
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), timeoutMs);
    reqSignal = controller.signal;
  }
  try {
    const res = await fetchImpl(url, { ...init, signal: reqSignal });
    if (!res || !res.ok) {
      const err = new Error(`http_${res ? res.status : 0}`);
      err.status = res ? res.status : 0;
      throw err;
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ---------- Display formatting ---------- */

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined || seconds === '' || typeof seconds === 'boolean') return '--:--';
  const n = Number(seconds);
  if (!Number.isFinite(n) || n < 0) return '--:--';
  const total = Math.floor(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

export function formatCount(value) {
  const n = Number(value) || 0;
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1000).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '')} ألف`;
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')} مليون`;
}

export function greetingForHour(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return 'أهلاً';
  if (h >= 5 && h < 12) return 'صباح الخير';
  if (h >= 12 && h < 17) return 'نهارك سعيد';
  if (h >= 17 && h < 22) return 'مساء الخير';
  return 'سهرة هادئة';
}

/* ---------- Artwork + API model normalizers ---------- */

export function artworkUrl(artwork, preferred = '480x480') {
  if (!artwork || typeof artwork !== 'object') return '';
  return (
    artwork[preferred] ||
    artwork['480x480'] ||
    artwork['150x150'] ||
    artwork['1000x1000'] ||
    artwork['640x480'] ||
    ''
  );
}

export function artworkSrcset(artwork) {
  if (!artwork || typeof artwork !== 'object') return '';
  const parts = [];
  for (const size of ARTWORK_SIZES) {
    const url = artwork[size];
    if (url) parts.push(`${url} ${size.split('x')[0]}w`);
  }
  return parts.join(', ');
}

export function normalizeTrack(raw) {
  if (!raw || !raw.id) return null;
  const duration = Number(raw.duration);
  return {
    id: String(raw.id),
    source: 'audius',
    title: raw.title || 'بدون عنوان',
    artistId: raw.user && raw.user.id ? String(raw.user.id) : '',
    artist: (raw.user && (raw.user.name || raw.user.handle)) || 'فنان',
    artistArtwork: raw.user && raw.user.profile_picture && typeof raw.user.profile_picture === 'object' ? raw.user.profile_picture : null,
    artwork: raw.artwork && typeof raw.artwork === 'object' ? raw.artwork : null,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    streamable: raw.is_streamable !== false && raw.is_delete !== true && raw.is_available !== false,
    genre: raw.genre || '',
    plays: Number(raw.play_count) || 0,
    permalink: raw.permalink || '',
  };
}

export function normalizePlaylist(raw) {
  if (!raw || !raw.id) return null;
  const tracks = Array.isArray(raw.tracks)
    ? raw.tracks.map(normalizeTrack).filter(Boolean)
    : [];
  return {
    id: String(raw.id),
    source: 'audius',
    kind: 'playlist',
    name: raw.playlist_name || raw.name || 'قائمة',
    owner: (raw.user && (raw.user.name || raw.user.handle)) || '',
    ownerId: raw.user && raw.user.id ? String(raw.user.id) : '',
    artwork: raw.artwork && typeof raw.artwork === 'object' ? raw.artwork : (tracks[0] && tracks[0].artwork) || null,
    trackCount: Number(raw.total_track_count ?? raw.track_count ?? tracks.length) || 0,
    description: raw.description || '',
    tracks,
  };
}

export function normalizeUser(raw) {
  if (!raw || !raw.id) return null;
  return {
    id: String(raw.id),
    source: 'audius',
    name: raw.name || raw.handle || 'فنان',
    handle: raw.handle || '',
    artwork: raw.profile_picture && typeof raw.profile_picture === 'object' ? raw.profile_picture : null,
    followers: Number(raw.follower_count) || 0,
    trackCount: Number(raw.track_count) || 0,
  };
}

/* ---------- Queue / shuffle / repeat ---------- */

export function createQueue(tracks = [], startIndex = 0) {
  const list = Array.isArray(tracks) ? [...tracks] : [];
  const len = list.length;
  const current = len ? Math.max(0, Math.min(startIndex, len - 1)) : -1;
  return {
    tracks: list,
    order: list.map((_, i) => i),
    position: current,
    currentIndex: current,
    shuffle: false,
    repeat: 'off',
  };
}

export function shuffleIndices(length, rng = Math.random, first = 0) {
  if (length <= 0) return [];
  const safeFirst = Math.max(0, Math.min(first, length - 1));
  const rest = [];
  for (let i = 0; i < length; i++) if (i !== safeFirst) rest.push(i);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [safeFirst, ...rest];
}

export function setShuffle(queue, enabled, rng = Math.random) {
  const q = { ...queue, order: [...queue.order] };
  q.shuffle = !!enabled;
  if (!q.tracks.length) {
    q.order = [];
    q.position = -1;
    q.currentIndex = -1;
    return q;
  }
  const current = q.order[q.position] ?? 0;
  if (q.shuffle) {
    q.order = shuffleIndices(q.tracks.length, rng, current);
    q.position = 0;
  } else {
    q.order = q.tracks.map((_, i) => i);
    q.position = current;
  }
  q.currentIndex = q.order[q.position];
  return q;
}

export function setRepeat(queue, mode) {
  const allowed = ['off', 'all', 'one'];
  return { ...queue, repeat: allowed.includes(mode) ? mode : 'off' };
}

export function jumpTo(queue, trackIndex) {
  const position = queue.order.indexOf(trackIndex);
  if (position < 0) return queue;
  return { ...queue, position, currentIndex: trackIndex };
}

// manual === true when the user pressed "next"; repeat "one" only repeats on natural end.
export function nextTrack(queue, { manual = false } = {}) {
  if (!queue.tracks.length) return { queue, index: -1, ended: true, same: false };
  if (!manual && queue.repeat === 'one') {
    return { queue, index: queue.order[queue.position], ended: false, same: true };
  }
  if (queue.position < queue.order.length - 1) {
    const position = queue.position + 1;
    const next = { ...queue, position, currentIndex: queue.order[position] };
    return { queue: next, index: next.currentIndex, ended: false, same: false };
  }
  if (queue.repeat === 'all') {
    const next = { ...queue, position: 0, currentIndex: queue.order[0] };
    return { queue: next, index: next.currentIndex, ended: false, same: false };
  }
  return { queue, index: queue.order[queue.position], ended: true, same: false };
}

export function prevTrack(queue) {
  if (!queue.tracks.length) return { queue, index: -1, same: true };
  if (queue.position <= 0) {
    if (queue.repeat === 'all') {
      const position = queue.order.length - 1;
      const next = { ...queue, position, currentIndex: queue.order[position] };
      return { queue: next, index: next.currentIndex, same: false };
    }
    return { queue, index: queue.order[queue.position], same: true };
  }
  const position = queue.position - 1;
  const next = { ...queue, position, currentIndex: queue.order[position] };
  return { queue: next, index: next.currentIndex, same: false };
}

/* ---------- Debounce + stale-response guard ---------- */

export class Debouncer {
  constructor(delay = 300, timers = null) {
    this.delay = delay;
    this.timers = timers || {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id),
    };
    this.timer = null;
    this.seq = 0;
  }

  // Schedule fn; returns the request token. Earlier pending calls are cancelled.
  schedule(fn) {
    this.cancel();
    const token = ++this.seq;
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      fn(token);
    }, this.delay);
    return token;
  }

  cancel() {
    if (this.timer != null) {
      this.timers.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  // Invalidate every in-flight token without scheduling anything (e.g. when leaving search).
  invalidate() {
    this.cancel();
    return ++this.seq;
  }

  isCurrent(token) {
    return token === this.seq;
  }
}
