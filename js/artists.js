// js/artists.js — «الفنانين اللي بتحبهم»: curated artists, liked/disliked prefs,
// artist artwork (iTunes song art, free, no key) and cached artist songs (YouTube).

import { searchYouTube } from './youtube-search.js';

export const FEATURED_ARTISTS = [
  { id: 'amr-diab', name: 'عمرو دياب', query: 'عمرو دياب' },
  { id: 'tamer-hosny', name: 'تامر حسني', query: 'تامر حسني' },
  { id: 'tamer-ashour', name: 'تامر عاشور', query: 'تامر عاشور' },
  { id: 'mohamed-hamaki', name: 'محمد حماقي', query: 'محمد حماقي' },
  { id: 'elissa', name: 'إليسا', query: 'إليسا' },
  { id: 'nancy-ajram', name: 'نانسي عجرم', query: 'نانسي عجرم' },
  { id: 'sherine', name: 'شيرين', query: 'شيرين عبد الوهاب' },
  { id: 'ramy-sabry', name: 'رامي صبري', query: 'رامي صبري' },
  { id: 'bahaa-sultan', name: 'بهاء سلطان', query: 'بهاء سلطان' },
  { id: 'hamo-el-merghani', name: 'حمو المرشدي', query: 'حمو المرشدى' },
  { id: 'majed-al-mohandis', name: 'ماجد المهندس', query: 'ماجد المهندس' },
  { id: 'assala', name: 'أصالة', query: 'أصالة' },
  { id: 'fairuz', name: 'فيروز', query: 'فيروز' },
  { id: 'kadim-al-sahir', name: 'كاظم الساهر', query: 'كاظم الساهر' },
  { id: 'mohamed-mounir', name: 'محمد منير', query: 'محمد منير' },
  { id: 'angham', name: 'أنغام', query: 'أنغام' },
  { id: 'ruby', name: 'روبي', query: 'روبي' },
  { id: 'wegz', name: 'ويجز', query: 'ويجز' },
  { id: 'cairokee', name: 'كايروكي', query: 'كايروكي' },
  { id: 'mohamed-ramadan', name: 'محمد رمضان', query: 'محمد رمضان أغاني' },
];

const PREFS_KEY = 'nagham:fav_artists:v1';
const ART_KEY = 'nagham:artist_art:v1';
const SONGS_KEY = 'nagham:artist_songs:v1';
const ART_TTL = 30 * 24 * 3600 * 1000;
const SONGS_TTL = 6 * 3600 * 1000;

function readJson(key, fallback) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    return raw == null ? fallback : raw;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked */
  }
}

export function loadArtistPrefs() {
  const raw = readJson(PREFS_KEY, null) || {};
  const known = new Set(FEATURED_ARTISTS.map((a) => a.id));
  return {
    liked: (Array.isArray(raw.liked) ? raw.liked : []).filter((id) => known.has(id)),
    disliked: (Array.isArray(raw.disliked) ? raw.disliked : []).filter((id) => known.has(id)),
    done: !!raw.done,
    custom: Array.isArray(raw.custom) ? raw.custom : [],
  };
}

export function saveArtistPrefs(prefs) {
  writeJson(PREFS_KEY, prefs);
}

export function artistById(id) {
  return FEATURED_ARTISTS.find((a) => a.id === id) || null;
}

export function artistQuery(artist) {
  return `${artist.query || artist.name} أغاني`;
}

// Cached artwork for an artist: iTunes' own song art for the artist (free, CORS ok).
export async function artistArtwork(name, opts = {}) {
  const key = String(name || '').trim();
  if (!key) return '';
  const store = readJson(ART_KEY, {});
  const hit = store[key];
  if (!opts.force && hit && hit.url && Date.now() - (hit.at || 0) < ART_TTL) return hit.url;
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(key)}&entity=song&limit=1&country=eg`;
    const fetchImpl = opts.fetchImpl || fetch;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error('http');
    const data = await res.json();
    const row = data && Array.isArray(data.results) ? data.results[0] : null;
    const art = row && row.artworkUrl100 ? String(row.artworkUrl100).replace('100x100bb', '600x600bb') : '';
    if (art) {
      store[key] = { url: art, at: Date.now() };
      writeJson(ART_KEY, store);
      return art;
    }
  } catch {
    /* no art */
  }
  return hit && hit.url ? hit.url : '';
}

// Artist songs via the existing keyless YouTube search, cached for a few hours.
export async function fetchArtistSongs(artist, opts = {}) {
  const a = typeof artist === 'string' ? artistById(artist) || { id: artist, name: artist, query: artist } : artist;
  if (!a) return [];
  const store = readJson(SONGS_KEY, {});
  const hit = store[a.id];
  if (!opts.force && hit && Array.isArray(hit.tracks) && hit.tracks.length && Date.now() - (hit.at || 0) < SONGS_TTL) {
    return hit.tracks;
  }
  let list = [];
  try {
    list = await searchYouTube(artistQuery(a), opts.limit || 14, { deadlineMs: opts.deadlineMs || 8000 });
  } catch {
    list = [];
  }
  if (!list.length) {
    try {
      list = await searchYouTube(a.query || a.name, opts.limit || 14, { deadlineMs: opts.deadlineMs || 8000 });
    } catch {
      list = [];
    }
  }
  if (list.length) {
    store[a.id] = { at: Date.now(), tracks: list };
    writeJson(SONGS_KEY, store);
  } else if (hit && Array.isArray(hit.tracks)) {
    return hit.tracks;
  }
  return list;
}

export function cachedArtistSongs(id) {
  const store = readJson(SONGS_KEY, {});
  const hit = store[id];
  if (hit && Array.isArray(hit.tracks) && hit.tracks.length && Date.now() - (hit.at || 0) < SONGS_TTL) return hit.tracks;
  return [];
}

// Artist songs by search term, for the artist page when opened from a generic artist.
export async function searchArtistSongs(name, opts = {}) {
  const key = String(name || '').trim();
  if (!key) return [];
  const store = readJson(SONGS_KEY, {});
  const hit = store['q:' + key];
  if (hit && Array.isArray(hit.tracks) && hit.tracks.length && Date.now() - (hit.at || 0) < SONGS_TTL) return hit.tracks;
  const list = await searchYouTube(artistQuery({ name: key, query: key }), opts.limit || 14, { deadlineMs: opts.deadlineMs || 8000 });
  if (list.length) {
    store['q:' + key] = { at: Date.now(), tracks: list };
    writeJson(SONGS_KEY, store);
  }
  return list;
}
