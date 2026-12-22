// js/itunes.js — iTunes Search API client (free, no key, CORS): 30s previews.

import { fetchJson } from './core.js';
import {
  ARABIC_ITUNES_TERMS,
  itunesSearchUrl,
  itunesLookupUrl,
  normalizeItunesTrack,
  normalizeItunesAlbum,
  interleaveLists,
} from './catalog.js';

function resultsOf(data) {
  return data && Array.isArray(data.results) ? data.results : [];
}

export async function searchTracks(query, limit = 15) {
  const term = String(query || '').trim();
  if (!term) return [];
  const data = await fetchJson(itunesSearchUrl(term, { entity: 'song', limit }), { timeoutMs: 7000 });
  return resultsOf(data).map(normalizeItunesTrack).filter(Boolean).slice(0, limit);
}

export async function searchAlbums(query, limit = 8) {
  const term = String(query || '').trim();
  if (!term) return [];
  const data = await fetchJson(itunesSearchUrl(term, { entity: 'album', limit }), { timeoutMs: 7000 });
  return resultsOf(data).map(normalizeItunesAlbum).filter(Boolean).slice(0, limit);
}

export async function lookupAlbum(collectionId, limit = 50) {
  const data = await fetchJson(itunesLookupUrl(collectionId, { entity: 'song', limit }), { timeoutMs: 7000 });
  const rows = resultsOf(data);
  const tracks = rows.map(normalizeItunesTrack).filter(Boolean);
  const albumRow = rows.find((r) => r && r.wrapperType === 'collection') || rows[0];
  return {
    album: normalizeItunesAlbum(albumRow) || { id: `itunes-album:${collectionId}`, name: 'ألبوم', owner: '' },
    tracks,
  };
}

// Home block: a handful of terms fetched in parallel, interleaved for variety.
export async function arabicTracks(terms = ARABIC_ITUNES_TERMS, perTerm = 6, limit = 18) {
  const settled = await Promise.allSettled(terms.map((term) => searchTracks(term, perTerm)));
  const lists = settled.filter((r) => r.status === 'fulfilled').map((r) => r.value.slice());
  if (!lists.some((l) => l.length)) {
    const failed = settled.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    return [];
  }
  return interleaveLists(lists, limit);
}
