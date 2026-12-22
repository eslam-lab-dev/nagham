// js/youtube-stream.js — keyless audio-only stream resolution for YouTube videos.
// Uses the same public Invidious / Piped instances as search: Invidious
// /api/v1/videos/<id> exposes adaptiveFormats (audio-only m4a/AAC itag 139/140...),
// Piped /streams/<id> exposes audioStreams. The chosen audio-only URL plays in the
// <video id="audio"> engine: no video, no ads, background playback, Media Session.

import { INVIDIOUS_INSTANCES, PIPED_INSTANCES } from './youtube-search.js';

// Audio-bitrate picks. 'data' (default) = lowest audio-only bitrate to save data.
export const YOUTUBE_QUALITIES = ['data', 'balanced', 'high'];

export function invidiousVideoUrl(base, videoId) {
  return `${String(base).replace(/\/+$/, '')}/api/v1/videos/${encodeURIComponent(videoId)}?fields=adaptiveFormats,title,lengthSeconds`;
}

export function pipedStreamsUrl(base, videoId) {
  return `${String(base).replace(/\/+$/, '')}/streams/${encodeURIComponent(videoId)}`;
}

function absoluteUrl(url, base) {
  const s = String(url || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  try {
    return new URL(s, base).toString();
  } catch {
    return '';
  }
}

function isAudioOnlyM4a(mime) {
  return /^audio\/mp4/i.test(String(mime || '').trim());
}

function bitrateOf(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return n;
  // Piped sometimes puts it in a quality label like "128 kbps".
  const m = /(\d+)\s*k/i.exec(String(value || ''));
  return m ? Number(m[1]) * 1000 : 0;
}

// Invidious: adaptiveFormats entries with type audio/mp4 (AAC m4a, playable on iOS),
// keeping the universal m4a ones first. Returns [{url, itag, bitrate, mime, container}].
export function normalizeInvidiousAudio(payload, base = '') {
  const formats = payload && Array.isArray(payload.adaptiveFormats) ? payload.adaptiveFormats : [];
  const out = [];
  for (const f of formats) {
    if (!f || !f.url) continue;
    const mime = String(f.type || f.mimeType || '');
    if (!/^audio\//i.test(mime)) continue;
    const url = absoluteUrl(f.url, base);
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({
      url,
      itag: String(f.itag || ''),
      bitrate: bitrateOf(f.bitrate),
      mime,
      container: String(f.container || ''),
    });
  }
  return out;
}

// Piped: audioStreams entries (audio-only). Returns the same shape as Invidious.
export function normalizePipedAudio(payload, base = '') {
  const list = payload && Array.isArray(payload.audioStreams) ? payload.audioStreams : [];
  const out = [];
  for (const s of list) {
    if (!s || !s.url) continue;
    const url = absoluteUrl(s.url, base);
    if (!/^https?:\/\//i.test(url)) continue;
    const mime = String(s.mimeType || s.mime_type || '');
    if (mime && !/^audio\//i.test(mime)) continue;
    out.push({
      url,
      itag: '',
      bitrate: bitrateOf(s.bitrate ?? s.quality),
      mime: mime || 'audio/mp4',
      container: '',
    });
  }
  return out;
}

// Pick the stream for the requested quality. iOS-safe audio/mp4 (m4a AAC) is preferred;
// other audio-only formats only if no m4a exists.
//   data     → lowest bitrate (saves the most data; YouTube itag 139 ~48 kbps)
//   balanced → closest to ~128 kbps (itag 140)
//   high     → highest bitrate
export function pickYouTubeAudioStream(list, quality = 'data') {
  const all = Array.isArray(list) ? list.filter((s) => s && s.url) : [];
  if (!all.length) return null;
  const m4a = all.filter((s) => isAudioOnlyM4a(s.mime));
  const pool = (m4a.length ? m4a : all).slice();
  const byBitrate = (a, b) => (a.bitrate || 0) - (b.bitrate || 0);
  pool.sort(byBitrate);
  if (quality === 'high') return pool[pool.length - 1];
  if (quality === 'balanced') {
    let best = pool[0];
    let gap = Infinity;
    for (const s of pool) {
      const g = Math.abs((s.bitrate || 0) - 128000);
      if (g < gap) {
        gap = g;
        best = s;
      }
    }
    return best;
  }
  return pool[0];
}

async function getJsonWithTimeout(url, fetchImpl, timeoutMs) {
  let controller = null;
  let timer = null;
  let signal;
  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    timer = setTimeout(() => controller.abort(), timeoutMs);
    signal = controller.signal;
  }
  try {
    const res = await fetchImpl(url, { signal, headers: { Accept: 'application/json' } });
    if (!res || !res.ok) throw new Error(`http_${res ? res.status : 0}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Resolve an audio-only stream URL for a YouTube video. Tries Invidious instances
// first (adaptiveFormats), then Piped (/streams audioStreams), bounded by a deadline.
export async function fetchYouTubeAudioStream(videoId, opts = {}) {
  const id = String(videoId || '').trim();
  if (!id) throw new Error('no_video_id');
  const {
    quality = 'data',
    fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
    invidious = INVIDIOUS_INSTANCES,
    piped = PIPED_INSTANCES,
    deadlineMs = 9000,
    timeoutMs = 4500,
  } = opts;
  if (!fetchImpl) throw new Error('fetch_unavailable');
  const deadline = Date.now() + deadlineMs;
  const budget = () => Math.max(0, deadline - Date.now());
  const callTimeout = () => Math.min(timeoutMs, budget());
  const errors = [];
  let fallback = null;

  for (const base of invidious) {
    if (budget() < 500) break;
    try {
      const data = await getJsonWithTimeout(invidiousVideoUrl(base, id), fetchImpl, callTimeout());
      const streams = normalizeInvidiousAudio(data, base);
      const picked = pickYouTubeAudioStream(streams, quality);
      if (picked) return { ...picked, source: 'invidious', instance: base };
      errors.push(`${base}: no_audio`);
    } catch (err) {
      errors.push(`${base}: ${(err && err.message) || err}`);
    }
  }
  for (const base of piped) {
    if (budget() < 500) break;
    try {
      const data = await getJsonWithTimeout(pipedStreamsUrl(base, id), fetchImpl, callTimeout());
      const streams = normalizePipedAudio(data, base);
      const picked = pickYouTubeAudioStream(streams, quality);
      if (picked) return { ...picked, source: 'piped', instance: base };
      if (streams.length && !fallback) fallback = { ...streams[0], source: 'piped', instance: base };
      errors.push(`${base}: no_audio`);
    } catch (err) {
      errors.push(`${base}: ${(err && err.message) || err}`);
    }
  }
  if (fallback) return fallback;
  const err = new Error('youtube_audio_unavailable');
  err.errors = errors;
  throw err;
}
