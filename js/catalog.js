// js/catalog.js — pure helpers for the extra free/keyless sources:
// iTunes Search (30s previews), Radio Browser (live Arabic radio),
// Internet Archive (full-length Arabic recordings), YouTube links and SoundCloud web API.

export const RADIO_API = 'https://de1.api.radio-browser.info/json';
export const ITUNES_API = 'https://itunes.apple.com';
export const ARCHIVE_API = 'https://archive.org';

export const SOURCE_LABELS = {
  audius: 'أوديوس',
  itunes: 'آيتونز',
  archive: 'أرشيف',
  radio: 'راديو',
  youtube: 'يوتيوب',
  soundcloud: 'ساوند كلاود',
};

export const SOURCE_PRIORITY = { audius: 0, itunes: 1, soundcloud: 2, archive: 3, radio: 4 };

export const SOUNDCLOUD_API = 'https://api-v2.soundcloud.com';
export const SOUNDCLOUD_DEFAULT_CLIENT_ID = 'QhVEWrrJKvW4uSU5u5EoI0FTXYUGzy5k';

// Home-screen Arabic picks: a few broad terms so the iTunes grid is not one artist.
export const ARABIC_ITUNES_TERMS = ['arabic', 'مهرجانات', 'عمرو دياب', 'تامر حسني', 'شيرين', 'أم كلثوم'];

// Internet Archive query for the home «أرشيف عربي» block: full-length classics.
export const ARCHIVE_HOME_QUERY =
  'mediatype:audio AND (title:"Umm Kulthum" OR title:"Om Kalthoum" OR title:"Abdel Halim" OR title:"Abd El Halim" OR title:"Fairuz" OR title:"Fayrouz")';

export function cleanText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function httpsUrl(value) {
  const s = String(value ?? '').trim();
  return /^https:\/\//i.test(s) ? s : '';
}

/* ---------- iTunes Search API (free, no key, CORS) ---------- */

export function itunesSearchUrl(term, { entity = 'song', limit = 15, country = 'eg' } = {}) {
  const u = new URL(`${ITUNES_API}/search`);
  u.searchParams.set('term', String(term || '').trim());
  u.searchParams.set('media', 'music');
  u.searchParams.set('entity', entity);
  u.searchParams.set('country', country);
  u.searchParams.set('limit', String(limit));
  return u.toString();
}

export function itunesLookupUrl(id, { entity = 'song', limit = 50, country = 'eg' } = {}) {
  const u = new URL(`${ITUNES_API}/lookup`);
  u.searchParams.set('id', String(id));
  u.searchParams.set('entity', entity);
  u.searchParams.set('country', country);
  u.searchParams.set('limit', String(limit));
  return u.toString();
}

// Apple's artworkUrl100 can be resized by swapping the 100x100bb segment.
export function itunesArtwork(url, size = 480) {
  const src = httpsUrl(url);
  if (!src) return null;
  const resized = src.replace(/\d+x\d+bb\.(jpg|png|jpeg)/i, `${size}x${size}bb.$1`);
  const base = resized !== src ? resized : src;
  return {
    '150x150': base,
    '480x480': base,
    '1000x1000': base,
  };
}

export function normalizeItunesTrack(raw) {
  if (!raw || raw.trackId == null) return null;
  if (raw.wrapperType && raw.wrapperType !== 'track' && raw.wrapperType !== 'song') return null;
  const preview = httpsUrl(raw.previewUrl);
  const ms = Number(raw.trackTimeMillis);
  return {
    id: `itunes:${raw.trackId}`,
    source: 'itunes',
    title: cleanText(raw.trackName) || 'بدون عنوان',
    artist: cleanText(raw.artistName) || 'فنان',
    artistId: raw.artistId != null ? `itunes-artist:${raw.artistId}` : '',
    artwork: itunesArtwork(raw.artworkUrl100 || raw.artworkUrl60 || raw.artworkUrl30),
    // Apple previews are 30-second clips; show that rather than the full track length.
    duration: preview ? 30 : Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0,
    streamable: !!preview,
    streamUrl: preview,
    preview: true,
    sourceNote: 'مقطع تجربة 30 ثانية',
    externalUrl: httpsUrl(raw.trackViewUrl) || httpsUrl(raw.collectionViewUrl) || '',
    collectionId: raw.collectionId != null ? String(raw.collectionId) : '',
    collectionName: cleanText(raw.collectionName) || '',
    genre: cleanText(raw.primaryGenreName) || '',
    plays: 0,
    permalink: '',
  };
}

export function normalizeItunesAlbum(raw) {
  if (!raw || raw.collectionId == null) return null;
  if (raw.wrapperType && raw.wrapperType !== 'collection') return null;
  return {
    id: `itunes-album:${raw.collectionId}`,
    source: 'itunes',
    kind: 'itunes-album',
    collectionId: String(raw.collectionId),
    name: cleanText(raw.collectionName) || 'ألبوم',
    owner: cleanText(raw.artistName) || 'فنان',
    artwork: itunesArtwork(raw.artworkUrl100 || raw.artworkUrl60 || raw.artworkUrl30),
    trackCount: Number(raw.trackCount) || 0,
    description: cleanText(raw.primaryGenreName) || '',
  };
}

/* ---------- Radio Browser (free, no key, CORS *) ---------- */

export function radioHomeUrl(limit = 50) {
  const u = new URL(`${RADIO_API}/stations/search`);
  u.searchParams.set('countrycode', 'EG');
  u.searchParams.set('is_https', 'true');
  u.searchParams.set('hidebroken', 'true');
  u.searchParams.set('order', 'clickcount');
  u.searchParams.set('reverse', 'true');
  u.searchParams.set('limit', String(limit));
  return u.toString();
}

export function radioSearchUrl(query, limit = 20) {
  const u = new URL(`${RADIO_API}/stations/search`);
  u.searchParams.set('name', String(query || '').trim());
  u.searchParams.set('is_https', 'true');
  u.searchParams.set('hidebroken', 'true');
  u.searchParams.set('order', 'clickcount');
  u.searchParams.set('reverse', 'true');
  u.searchParams.set('limit', String(limit));
  return u.toString();
}

export function pickHttpsStream(raw) {
  if (!raw) return '';
  for (const candidate of [raw.url_resolved, raw.url]) {
    const u = httpsUrl(candidate);
    if (u) return u;
  }
  return '';
}

export function cleanRadioName(value) {
  return cleanText(String(value ?? '').replace(/[\t\r\n]+/g, ' '));
}

export function normalizeRadioStation(raw) {
  if (!raw || !raw.stationuuid) return null;
  const stream = pickHttpsStream(raw);
  const title = cleanRadioName(raw.name);
  if (!title) return null;
  return {
    id: `radio:${raw.stationuuid}`,
    source: 'radio',
    title,
    artist: cleanText(raw.country) || 'راديو',
    artwork: httpsUrl(raw.favicon) ? itunesArtwork(httpsUrl(raw.favicon), 480) : null,
    duration: 0,
    streamable: !!stream,
    streamUrl: stream,
    isLive: true,
    tags: cleanText(raw.tags) || '',
    plays: Number(raw.clickcount) || 0,
    externalUrl: httpsUrl(raw.homepage) || '',
    permalink: '',
  };
}

// Dedupe stations that share a stream (many mirrors) or the same name; keep API order.
export function selectRadioStations(list, limit = 12) {
  const out = [];
  const streams = new Set();
  const names = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const st = normalizeRadioStation(raw);
    if (!st || !st.streamable) continue;
    let streamKey = st.streamUrl;
    try {
      const u = new URL(st.streamUrl);
      streamKey = `${u.origin}${u.pathname}`;
    } catch {
      /* keep raw */
    }
    const nameKey = normalizeSearchText(st.title);
    if (streams.has(streamKey) || names.has(nameKey)) continue;
    streams.add(streamKey);
    names.add(nameKey);
    out.push(st);
    if (out.length >= limit) break;
  }
  return out;
}

/* ---------- Internet Archive (free, no key, CORS) ---------- */

export function archiveQueryFor(query) {
  const q = String(query || '').trim();
  if (!q) return ARCHIVE_HOME_QUERY;
  if (/mediatype\s*:/i.test(q)) return q;
  const safe = q.replace(/[()"]/g, ' ').replace(/\s+/g, ' ').trim();
  return `mediatype:audio AND (${safe})`;
}

export function archiveSearchUrl(query, { rows = 12, page = 1, sort = 'downloads desc' } = {}) {
  const u = new URL(`${ARCHIVE_API}/advancedsearch.php`);
  u.searchParams.set('q', archiveQueryFor(query));
  for (const field of ['identifier', 'title', 'creator', 'year', 'downloads']) {
    u.searchParams.append('fl[]', field);
  }
  if (sort) u.searchParams.append('sort[]', sort);
  u.searchParams.set('rows', String(rows));
  u.searchParams.set('page', String(page));
  u.searchParams.set('output', 'json');
  return u.toString();
}

export function archiveMetadataUrl(identifier) {
  return `${ARCHIVE_API}/metadata/${encodeURIComponent(identifier)}`;
}

export function archiveDetailsUrl(identifier) {
  return `https://archive.org/details/${encodeURIComponent(identifier)}`;
}

export function archiveImageUrl(identifier) {
  return `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
}

export function archiveDownloadUrl(identifier, fileName) {
  const safePath = String(fileName || '')
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `${ARCHIVE_API}/download/${encodeURIComponent(identifier)}/${safePath}`;
}

function firstCreator(value) {
  if (Array.isArray(value)) return cleanText(value[0]);
  return cleanText(value);
}

export function normalizeArchiveItem(doc) {
  const identifier = cleanText(doc && doc.identifier);
  if (!identifier) return null;
  const creator = firstCreator(doc.creator);
  const art = archiveImageUrl(identifier);
  return {
    id: `ia:${identifier}`,
    source: 'archive',
    kind: 'archive-item',
    identifier,
    name: cleanText(doc.title) || identifier,
    owner: creator || 'أرشيف الإنترنت',
    artwork: { '150x150': art, '480x480': art, '1000x1000': art },
    downloads: Number(doc.downloads) || 0,
    year: cleanText(doc.year) || '',
    description: '',
  };
}

// Turn an item's metadata response into playable full-length mp3 tracks.
export function archiveAudioFiles(meta, identifier) {
  const id = cleanText(identifier);
  if (!id) return [];
  const files = Array.isArray(meta && meta.files) ? meta.files : [];
  const md = meta && meta.metadata && typeof meta.metadata === 'object' ? meta.metadata : {};
  const creator = firstCreator(md.creator);
  const itemTitle = cleanText(md.title) || id;
  const out = [];
  const seen = new Set();
  for (const f of files) {
    if (!f || !f.name) continue;
    const name = String(f.name);
    if (!/\.mp3$/i.test(name)) continue;
    const format = String(f.format || '');
    if (format && !/mp3/i.test(format)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    const rawTitle = cleanText(f.title) || cleanText(name.replace(/\.mp3$/i, '').replace(/[_]+/g, ' '));
    const length = Number(String(f.length ?? '').split(':').pop());
    const artist = cleanText(f.artist) && cleanText(f.artist).toLowerCase() !== 'unknown' ? cleanText(f.artist) : creator || itemTitle;
    out.push({
      id: `archive:${id}:${name}`,
      source: 'archive',
      title: rawTitle || name,
      artist,
      artwork: null,
      duration: Number.isFinite(length) && length > 0 ? length : 0,
      streamable: true,
      streamUrl: archiveDownloadUrl(id, name),
      externalUrl: archiveDetailsUrl(id),
      plays: 0,
      permalink: '',
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
}

/* ---------- YouTube links (playback via official keyless IFrame Player) ---------- */

export function parseYouTubeUrl(input) {
  let u;
  try {
    u = new URL(String(input || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\.|^music\./, '');
  if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return null;
  let videoId = '';
  let listId = '';
  if (host === 'youtu.be') {
    videoId = u.pathname.split('/').filter(Boolean)[0] || '';
  } else if (u.pathname === '/watch') {
    videoId = u.searchParams.get('v') || '';
    listId = u.searchParams.get('list') || '';
  } else if (u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/live/') || u.pathname.startsWith('/embed/')) {
    videoId = u.pathname.split('/').filter(Boolean)[1] || '';
    listId = u.searchParams.get('list') || '';
  } else if (u.pathname === '/playlist') {
    listId = u.searchParams.get('list') || '';
  }
  videoId = /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : '';
  listId = /^[A-Za-z0-9_-]{10,}$/.test(listId) ? listId : '';
  if (!videoId && !listId) return null;
  return {
    kind: videoId ? 'video' : 'playlist',
    videoId,
    listId,
    watchUrl: videoId
      ? `https://www.youtube.com/watch?v=${videoId}${listId ? `&list=${listId}` : ''}`
      : `https://www.youtube.com/playlist?list=${listId}`,
    embedUrl: videoId
      ? `https://www.youtube-nocookie.com/embed/${videoId}`
      : `https://www.youtube-nocookie.com/embed/videoseries?list=${listId}`,
  };
}

export function isValidYouTubeUrl(input) {
  return !!parseYouTubeUrl(input);
}

/* ---------- SoundCloud public web API (public endpoints, no download) ---------- */

export function soundCloudSearchUrl(query, { clientId, limit = 24 } = {}) {
  const u = new URL(`${SOUNDCLOUD_API}/search/tracks`);
  u.searchParams.set('q', String(query || '').trim());
  u.searchParams.set('client_id', String(clientId || ''));
  u.searchParams.set('limit', String(limit));
  u.searchParams.set('offset', '0');
  u.searchParams.set('linked_partitioning', '0');
  return u.toString();
}

export function soundCloudStreamResolveUrl(transcodingUrl, { clientId, authorization } = {}) {
  const u = new URL(transcodingUrl);
  u.searchParams.set('client_id', String(clientId || ''));
  if (authorization) u.searchParams.set('track_authorization', authorization);
  return u.toString();
}

// SoundCloud embeds its current public web client id in the page hydration.
export function extractSoundCloudClientId(html) {
  const text = String(html || '');
  const hydration = /"apiClient"\s*,\s*"data"\s*:\s*\{[^}]*"id"\s*:\s*"([A-Za-z0-9]{32})"/.exec(text);
  if (hydration) return hydration[1];
  const direct = /client_id["'=:\s]+([A-Za-z0-9]{32})/.exec(text);
  return direct ? direct[1] : '';
}

export function soundCloudArtwork(url) {
  const src = httpsUrl(url);
  if (!src) return null;
  const big = src.replace(/-large\.(jpg|jpeg|png)/i, '-t500x500.$1').replace(/-tiny\.(jpg|jpeg|png)/i, '-t500x500.$1');
  return { '150x150': big, '480x480': big, '1000x1000': big };
}

export function isSoundCloudTrackPlayable(raw) {
  if (!raw || raw.kind === 'playlist' || !raw.id) return false;
  if (raw.streamable === false) return false;
  if (raw.policy === 'BLOCK') return false;
  if (raw.access && raw.access !== 'playable') return false;
  const transcodings = raw.media && Array.isArray(raw.media.transcodings) ? raw.media.transcodings : [];
  return transcodings.some((t) => t && t.url && t.format && (t.format.protocol === 'hls' || t.format.protocol === 'progressive'));
}

// Normalize a public, streamable SoundCloud search result. Go+/blocked tracks are skipped.
export function normalizeSoundCloudTrack(raw) {
  if (!isSoundCloudTrackPlayable(raw)) return null;
  const transcodings = raw.media.transcodings
    .filter((t) => t && t.url && t.format && (t.format.protocol === 'hls' || t.format.protocol === 'progressive'))
    .map((t) => ({
      url: t.url,
      preset: t.preset || '',
      protocol: t.format.protocol,
      mime: t.format.mime_type || '',
      quality: t.quality || '',
    }));
  const ms = Number(raw.full_duration || raw.duration);
  const user = raw.user || {};
  return {
    id: `sc:${raw.id}`,
    source: 'soundcloud',
    title: cleanText(raw.title) || 'بدون عنوان',
    artist: cleanText(user.username) || 'SoundCloud',
    artistId: user.id != null ? `sc-user:${user.id}` : '',
    artwork: soundCloudArtwork(raw.artwork_url || user.avatar_url),
    duration: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0,
    streamable: true,
    streamUrl: '',
    sc: {
      id: String(raw.id),
      transcodings,
      authorization: raw.track_authorization || '',
    },
    plays: Number(raw.playback_count) || 0,
    externalUrl: httpsUrl(raw.permalink_url) || '',
    permalink: '',
  };
}

// Pick the transcoding that best matches low | balanced | high.
export function chooseSoundCloudTranscoding(track, quality = 'balanced') {
  const list = track && track.sc && Array.isArray(track.sc.transcodings) ? track.sc.transcodings.slice() : [];
  if (!list.length) return null;
  const rankPreset = (t) => {
    const p = `${t.preset || ''} ${t.mime || ''}`.toLowerCase();
    if (/aac_256|mp3_256|hq/.test(p)) return 256;
    if (/aac_160|mp3_160/.test(p)) return 160;
    if (/abr_sq|aac_128|mp3_128/.test(p)) return 128;
    if (/aac_96|mp3_96/.test(p)) return 96;
    if (/aac_64|mp3_64/.test(p)) return 64;
    return 100;
  };
  const sorted = list.sort((a, b) => rankPreset(b) - rankPreset(a));
  if (quality === 'high') return sorted[0];
  if (quality === 'data') return sorted[sorted.length - 1];
  const mid = sorted.find((t) => rankPreset(t) <= 160 && rankPreset(t) >= 96);
  return mid || sorted[0];
}

/* ---------- Search text matching, ranking and merging ---------- */

export function normalizeSearchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function matchScore(track, query) {
  const q = normalizeSearchText(query);
  if (!q || !track) return 0;
  const title = normalizeSearchText(track.title);
  const artist = normalizeSearchText(track.artist);
  let score = 0;
  if (title === q) score += 120;
  else if (title.startsWith(q)) score += 90;
  else if (title.includes(q)) score += 70;
  if (artist === q) score += 80;
  else if (artist.includes(q)) score += 50;
  const tokens = q.split(' ').filter(Boolean);
  for (const tok of tokens) {
    if (title.includes(tok)) score += 10;
    if (artist.includes(tok)) score += 6;
  }
  return score || 1;
}

export function dedupeTracks(tracks) {
  const out = [];
  const ids = new Set();
  const keys = new Set();
  for (const t of Array.isArray(tracks) ? tracks : []) {
    if (!t || !t.id) continue;
    if (ids.has(t.id)) continue;
    const key = `${normalizeSearchText(t.title)}|${normalizeSearchText(t.artist)}`;
    if (keys.has(key)) continue;
    ids.add(t.id);
    keys.add(key);
    out.push(t);
  }
  return out;
}

export function mergeSearchTracks(lists, query, { limit = 30 } = {}) {
  const flat = [];
  for (const list of Array.isArray(lists) ? lists : []) {
    if (Array.isArray(list)) flat.push(...list.filter(Boolean));
  }
  const ranked = flat
    .map((track, index) => ({
      track,
      index,
      score: matchScore(track, query),
      priority: SOURCE_PRIORITY[track.source] ?? 9,
    }))
    .sort((a, b) => b.score - a.score || a.priority - b.priority || a.index - b.index)
    .map((x) => x.track);
  return dedupeTracks(ranked).slice(0, limit);
}

// Round-robin across result lists so one term/artist never fills the whole block.
export function interleaveLists(lists, limit = 18) {
  const queues = (Array.isArray(lists) ? lists : [])
    .filter(Array.isArray)
    .map((l) => l.filter(Boolean));
  const out = [];
  const seen = new Set();
  const seenKeys = new Set();
  let added = true;
  while (added && out.length < limit) {
    added = false;
    for (const q of queues) {
      if (!q.length) continue;
      const item = q.shift();
      const key = `${normalizeSearchText(item.title)}|${normalizeSearchText(item.artist || item.owner || '')}`;
      if (!item || !item.id || seen.has(item.id) || seenKeys.has(key)) continue;
      seen.add(item.id);
      seenKeys.add(key);
      out.push(item);
      added = true;
      if (out.length >= limit) break;
    }
  }
  return out;
}
