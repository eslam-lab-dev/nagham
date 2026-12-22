// js/archive.js — Internet Archive client (free, no key, CORS): full-length Arabic audio.

import { fetchJson } from './core.js';
import {
  ARCHIVE_HOME_QUERY,
  archiveSearchUrl,
  archiveMetadataUrl,
  normalizeArchiveItem,
  archiveAudioFiles,
} from './catalog.js';

function docsOf(data) {
  return data && data.response && Array.isArray(data.response.docs) ? data.response.docs : [];
}

export async function searchItems(query, rows = 10) {
  const data = await fetchJson(archiveSearchUrl(query, { rows }), { timeoutMs: 8000 });
  return docsOf(data).map(normalizeArchiveItem).filter(Boolean).slice(0, rows);
}

export async function arabicItems(rows = 12) {
  const data = await fetchJson(archiveSearchUrl(ARCHIVE_HOME_QUERY, { rows }), { timeoutMs: 8000 });
  return docsOf(data).map(normalizeArchiveItem).filter(Boolean).slice(0, rows);
}

export async function itemTracks(identifier) {
  const meta = await fetchJson(archiveMetadataUrl(identifier), { timeoutMs: 9000 });
  const md = (meta && meta.metadata) || {};
  const title = String(md.title || identifier);
  const creator = Array.isArray(md.creator) ? md.creator[0] : md.creator || '';
  return {
    info: { title, creator: String(creator || ''), description: String(md.description || '').replace(/<[^>]+>/g, ' ').trim() },
    tracks: archiveAudioFiles(meta, identifier),
  };
}
