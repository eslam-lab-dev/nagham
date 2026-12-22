// js/audius.js — Audius API client: node discovery, failover, normalized results.

import {
  AUDIUS_API,
  AUDIUS_FALLBACK_NODES,
  NodePool,
  requestJson,
  normalizeNodes,
  normalizeTrack,
  normalizePlaylist,
  normalizeUser,
  streamUrlFor,
} from './core.js';

const pool = new NodePool([]);
let discoveryPromise = null;
let lastNode = '';

async function discover() {
  try {
    const res = await fetch(AUDIUS_API, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const json = await res.json();
      const nodes = normalizeNodes(json);
      if (nodes.length) {
        pool.setNodes(nodes);
        return pool.order();
      }
    }
  } catch {
    /* discovery failed: fall back to the API host itself */
  }
  if (pool.size() === 0) pool.setNodes(AUDIUS_FALLBACK_NODES);
  return pool.order();
}

export async function ensureNodes(force = false) {
  if (!force && pool.size() > 0) return pool.order();
  if (!discoveryPromise || force) {
    discoveryPromise = discover().finally(() => {
      discoveryPromise = null;
    });
  }
  return discoveryPromise;
}

export function nodeOrder() {
  return pool.size() ? pool.order() : AUDIUS_FALLBACK_NODES.slice();
}

// Synchronous so playback can start inside the user gesture (iOS Safari).
export function streamCandidates(trackId, limit = 4) {
  const out = [];
  for (const node of nodeOrder()) {
    if (out.length >= limit) break;
    out.push(streamUrlFor(trackId, node));
  }
  return out;
}

function unwrap(body) {
  if (Array.isArray(body)) return body;
  if (body && Array.isArray(body.data)) return body.data;
  if (body && body.data && typeof body.data === 'object') return body.data;
  return body;
}

function asList(body) {
  const data = unwrap(body);
  return Array.isArray(data) ? data : [];
}

async function api(path, params = {}) {
  await ensureNodes();
  try {
    const out = await requestJson(path, params, { pool });
    lastNode = out.node;
    return out.data;
  } catch (err) {
    if (err && err.kind === 'http') throw err;
    // refresh the node list once and retry
    await ensureNodes(true);
    const out = await requestJson(path, params, { pool });
    lastNode = out.node;
    return out.data;
  }
}

export async function trendingTracks(limit = 20) {
  const body = await api('/v1/tracks/trending', { time: 'week', limit });
  return asList(body).map(normalizeTrack).filter(Boolean);
}

export async function trendingPlaylists(limit = 12) {
  const body = await api('/v1/playlists/trending', { time: 'week', limit });
  return asList(body).map(normalizePlaylist).filter(Boolean);
}

export async function searchTracks(query, limit = 20) {
  const body = await api('/v1/tracks/search', { query, limit });
  return asList(body).map(normalizeTrack).filter(Boolean);
}

export async function searchPlaylists(query, limit = 10) {
  const body = await api('/v1/playlists/search', { query, limit });
  return asList(body).map(normalizePlaylist).filter(Boolean);
}

export async function searchUsers(query, limit = 10) {
  const body = await api('/v1/users/search', { query, limit });
  return asList(body).map(normalizeUser).filter(Boolean);
}

export async function userTracks(userId, limit = 30) {
  const body = await api(`/v1/users/${encodeURIComponent(userId)}/tracks`, { limit });
  return asList(body).map(normalizeTrack).filter(Boolean);
}

export async function getPlaylist(playlistId) {
  const body = await api(`/v1/playlists/${encodeURIComponent(playlistId)}`);
  return normalizePlaylist(unwrap(body));
}

export async function playlistTracks(playlistId, limit = 50) {
  const body = await api(`/v1/playlists/${encodeURIComponent(playlistId)}/tracks`, { limit });
  return asList(body).map(normalizeTrack).filter(Boolean);
}

export function lastNodeUsed() {
  return lastNode;
}
