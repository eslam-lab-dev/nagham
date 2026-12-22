// js/radio.js — Radio Browser API client (free, no key, CORS *): live Arabic stations.

import { fetchJson } from './core.js';
import { radioHomeUrl, radioSearchUrl, selectRadioStations } from './catalog.js';

export async function arabicStations(limit = 12) {
  const data = await fetchJson(radioHomeUrl(50), { timeoutMs: 7000 });
  return selectRadioStations(Array.isArray(data) ? data : [], limit);
}

export async function searchStations(query, { limit = 10 } = {}) {
  const q = String(query || '').trim();
  if (!q) return arabicStations(limit);
  let stations = [];
  try {
    const data = await fetchJson(radioSearchUrl(q, Math.max(limit * 2, 20)), { timeoutMs: 7000 });
    stations = selectRadioStations(Array.isArray(data) ? data : [], limit);
  } catch {
    stations = [];
  }
  if (stations.length < 3) {
    try {
      const base = await arabicStations(limit);
      const have = new Set(stations.map((s) => s.id));
      const haveStream = new Set(stations.map((s) => s.streamUrl));
      stations = stations.concat(base.filter((s) => !have.has(s.id) && !haveStream.has(s.streamUrl))).slice(0, limit);
    } catch {
      /* keep what we have */
    }
  }
  return stations;
}
