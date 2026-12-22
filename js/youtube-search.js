// js/youtube-search.js — keyless, free YouTube search.
// Uses public Invidious / Piped JSON APIs (no key), with YouTube's own public search
// page read through free CORS relays as a last resort. Returns the same track shape
// the app uses everywhere, tagged source: 'youtube', playable in the official
// keyless IFrame player.

import { cleanText } from './catalog.js';

// Public instances that answer /api/v1/search with CORS (order: most reliable first).
export const INVIDIOUS_INSTANCES = [
  'https://yt.chocolatemoo53.com',
  'https://invidious.nerdvpn.de',
  'https://inv.nadeko.net',
  'https://invidious.tiekoetter.com',
];

// Public Piped API instances: /search?q=...&filter=videos → { items: [...] }.
export const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
  'https://pipedapi.drgns.space',
];

// Free keyless CORS relays for reading youtube.com's own search page.
export const YT_HTML_PROXIES = [
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`,
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url) => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(url)}`,
];

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function youTubeSearchPageUrl(query) {
  const u = new URL('https://www.youtube.com/results');
  u.searchParams.set('search_query', String(query || '').trim());
  // sp=EgIQAQ%3D%3D = videos only
  u.searchParams.set('sp', 'EgIQAQ%3D%3D');
  u.searchParams.set('hl', 'ar');
  return u.toString();
}

export function invidiousSearchUrl(base, query) {
  const root = String(base || '').replace(/\/+$/, '');
  const u = new URL(`${root}/api/v1/search`);
  u.searchParams.set('q', String(query || '').trim());
  u.searchParams.set('type', 'video');
  return u.toString();
}

export function pipedSearchUrl(base, query) {
  const root = String(base || '').replace(/\/+$/, '');
  const u = new URL(`${root}/search`);
  u.searchParams.set('q', String(query || '').trim());
  u.searchParams.set('filter', 'videos');
  return u.toString();
}

export function youTubeThumbnails(videoId) {
  const id = String(videoId || '');
  if (!VIDEO_ID_RE.test(id)) return null;
  return {
    '150x150': `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    '480x480': `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    '1000x1000': `https://i.ytimg.com/vi/${id}/sddefault.jpg`,
  };
}

function parseDurationText(text) {
  const s = String(text || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map((x) => parseInt(x, 10));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function parseViewCount(text) {
  const s = String(text || '').toLowerCase();
  const m = /([\d.,]+)\s*([kmb])?/.exec(s);
  if (!m) return 0;
  const n = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2] || ''] || 1;
  return Math.round(n * mult);
}

export function youTubeTrackFromVideo({ videoId, title, author, duration, plays, isLive = false }) {
  const id = String(videoId || '').trim();
  if (!VIDEO_ID_RE.test(id)) return null;
  const cleanTitle = cleanText(title) || 'فيديو يوتيوب';
  const cleanAuthor = cleanText(author) || 'يوتيوب';
  return {
    id: `yt:${id}`,
    source: 'youtube',
    kind: 'youtube',
    title: cleanTitle,
    artist: cleanAuthor,
    artwork: youTubeThumbnails(id),
    duration: Number.isFinite(Number(duration)) && Number(duration) > 0 ? Math.round(Number(duration)) : 0,
    streamable: true,
    streamUrl: '',
    isLive: !!isLive,
    plays: Number(plays) || 0,
    externalUrl: `https://www.youtube.com/watch?v=${id}`,
    permalink: '',
    youtube: { videoId: id },
  };
}

// Invidious /api/v1/search returns a flat array of video objects.
export function normalizeInvidiousResults(list, limit = 12) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || (item.type && item.type !== 'video')) continue;
    const track = youTubeTrackFromVideo({
      videoId: item.videoId,
      title: item.title,
      author: item.author,
      duration: item.lengthSeconds,
      plays: item.viewCount,
      isLive: item.liveNow,
    });
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
    if (out.length >= limit) break;
  }
  return out;
}

// Piped /search returns { items: [{ url: '/watch?v=ID', title, uploaderName, duration, views }] }.
export function normalizePipedResults(payload, limit = 12) {
  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (!item || typeof item.url !== 'string') continue;
    if (item.type && item.type !== 'stream' && item.type !== 'video') continue;
    const m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(item.url);
    if (!m) continue;
    const track = youTubeTrackFromVideo({
      videoId: m[1],
      title: item.title,
      author: item.uploaderName || item.uploader,
      duration: item.duration,
      plays: item.views,
      isLive: item.isLive,
    });
    if (track && !seen.has(track.id)) {
      seen.add(track.id);
      out.push(track);
      if (out.length >= limit) break;
    }
  }
  return out;
}

// Pull the `var ytInitialData = {...};` object out of YouTube's search HTML.
export function extractYouTubeInitialData(html) {
  const text = String(html || '');
  const marker = text.indexOf('ytInitialData');
  if (marker < 0) return null;
  const brace = text.indexOf('{', marker);
  if (brace < 0) return null;
  // Balanced-brace scan that respects JSON strings and escapes.
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = brace; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const raw = text.slice(brace, i + 1);
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function pickText(value) {
  if (!value || typeof value !== 'object') return typeof value === 'string' ? value : '';
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (Array.isArray(value.runs)) return value.runs.map((r) => (r && r.text) || '').join('');
  return '';
}

export function collectVideoRenderers(node, out = [], limit = 60) {
  if (!node || typeof node !== 'object' || out.length >= limit) return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (out.length >= limit) break;
      collectVideoRenderers(item, out, limit);
    }
    return out;
  }
  if (node.videoRenderer && typeof node.videoRenderer === 'object') {
    out.push(node.videoRenderer);
    if (out.length >= limit) return out;
  }
  for (const key of Object.keys(node)) {
    if (key === 'videoRenderer') continue;
    const value = node[key];
    if (value && typeof value === 'object') collectVideoRenderers(value, out, limit);
    if (out.length >= limit) break;
  }
  return out;
}

export function normalizeRenderer(r) {
  if (!r || typeof r !== 'object') return null;
  const videoId = r.videoId || '';
  const authorText = pickText(r.ownerText) || pickText(r.longBylineText) || pickText(r.shortBylineText);
  const track = youTubeTrackFromVideo({
    videoId,
    title: pickText(r.title),
    author: authorText,
    duration: parseDurationText(pickText(r.lengthText)),
    plays: parseViewCount(pickText(r.viewCountText)),
    isLive: !!(r.badges || []).some((b) => /live/i.test(JSON.stringify(b || {}))),
  });
  if (!track) return null;
  return track;
}

export function parseYouTubeHtmlResults(html, limit = 12) {
  const data = extractYouTubeInitialData(html);
  if (!data) return [];
  const renderers = collectVideoRenderers(data, [], Math.max(limit * 4, 40));
  const out = [];
  const seen = new Set();
  for (const r of renderers) {
    const track = normalizeRenderer(r);
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
    if (out.length >= limit) break;
  }
  return out;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getJson(url, { fetchImpl, timeoutMs = 6000 } = {}) {
  const doFetch = fetchImpl || fetch;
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
    if (!res || !res.ok) throw new Error(`http_${res ? res.status : 0}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function getText(url, { fetchImpl, timeoutMs = 8000 } = {}) {
  const doFetch = fetchImpl || fetch;
  let timer = null;
  let controller = null;
  let signal;
  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), timeoutMs);
    signal = controller.signal;
  }
  try {
    const res = await doFetch(url, { signal, headers: { Accept: 'text/html,application/json,*/*' } });
    if (!res || !res.ok) throw new Error(`http_${res ? res.status : 0}`);
    return await res.text();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Try every public source in order until one returns real videos.
// Bounded by an overall deadline so a stack of dead instances never stalls search.
export async function searchYouTube(query, limit = 12, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const { fetchImpl, invidious = INVIDIOUS_INSTANCES, piped = PIPED_INSTANCES, proxies = YT_HTML_PROXIES } = opts;
  const errors = [];
  const deadline = Date.now() + (opts.deadlineMs || 9000);
  const budget = () => Math.max(0, deadline - Date.now());
  const callTimeout = () => Math.min(opts.timeoutMs || 4500, budget());

  for (const base of invidious) {
    if (budget() < 600) break;
    try {
      const data = await getJson(invidiousSearchUrl(base, q), { fetchImpl, timeoutMs: callTimeout() });
      const list = normalizeInvidiousResults(data, limit);
      if (list.length) return list;
      errors.push(`${base}: empty`);
    } catch (err) {
      errors.push(`${base}: ${(err && err.message) || err}`);
    }
  }

  for (const base of piped) {
    if (budget() < 600) break;
    try {
      const data = await getJson(pipedSearchUrl(base, q), { fetchImpl, timeoutMs: callTimeout() });
      const list = normalizePipedResults(data, limit);
      if (list.length) return list;
      errors.push(`${base}: empty`);
    } catch (err) {
      errors.push(`${base}: ${(err && err.message) || err}`);
    }
  }

  // Last resort: YouTube's own public search page through free CORS relays.
  const page = youTubeSearchPageUrl(q);
  for (const wrap of proxies) {
    if (budget() < 800) break;
    try {
      const wrappedUrl = wrap(page);
      const body = await getText(wrappedUrl, { fetchImpl, timeoutMs: Math.min(opts.timeoutMs || 6000, budget()) });
      let html = body;
      if (String(wrappedUrl).includes('allorigins.win/get')) {
        try {
          const wrapped = JSON.parse(body);
          if (wrapped && typeof wrapped.contents === 'string') html = wrapped.contents;
        } catch {
          /* use raw body */
        }
      }
      const list = parseYouTubeHtmlResults(html, limit);
      if (list.length) return list;
      errors.push('html_proxy: empty');
    } catch (err) {
      errors.push(`html_proxy: ${(err && err.message) || err}`);
    }
  }

  const err = new Error('youtube_search_failed');
  err.errors = errors;
  throw err;
}

export { parseDurationText, parseViewCount, sleep };
