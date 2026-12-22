// js/store.js — likes, user playlists and recent searches in localStorage.

const STORAGE_KEY = 'nagham:v1';

function defaults() {
  return { likes: {}, playlists: [], recentSearches: [] };
}

let cache = null;

function load() {
  if (cache) return cache;
  let parsed = null;
  try {
    parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    parsed = null;
  }
  cache = parsed && typeof parsed === 'object' ? { ...defaults(), ...parsed } : defaults();
  if (!cache.likes || typeof cache.likes !== 'object' || Array.isArray(cache.likes)) cache.likes = {};
  if (!Array.isArray(cache.playlists)) cache.playlists = [];
  if (!Array.isArray(cache.recentSearches)) cache.recentSearches = [];
  return cache;
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(load()));
  } catch {
    /* storage full or blocked: keep in-memory only */
  }
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export const store = {
  isLiked(id) {
    return !!load().likes[id];
  },

  likedTracks() {
    return Object.values(load().likes).sort((a, b) => (b.likedAt || 0) - (a.likedAt || 0));
  },

  toggleLike(track) {
    if (!track || !track.id) return false;
    const data = load();
    if (data.likes[track.id]) {
      delete data.likes[track.id];
      save();
      return false;
    }
    data.likes[track.id] = { ...track, likedAt: Date.now() };
    save();
    return true;
  },

  playlists() {
    return load().playlists;
  },

  getPlaylist(id) {
    return load().playlists.find((p) => p.id === id) || null;
  },

  createPlaylist(name) {
    const data = load();
    const playlist = {
      id: uid('pl'),
      name: String(name || '').trim() || 'قائمة جديدة',
      createdAt: Date.now(),
      tracks: [],
    };
    data.playlists.unshift(playlist);
    save();
    return playlist;
  },

  addToPlaylist(playlistId, track) {
    const playlist = this.getPlaylist(playlistId);
    if (!playlist || !track) return false;
    if (playlist.tracks.some((t) => t.id === track.id)) return false;
    playlist.tracks.push(track);
    save();
    return true;
  },

  removeFromPlaylist(playlistId, trackId) {
    const playlist = this.getPlaylist(playlistId);
    if (!playlist) return false;
    const before = playlist.tracks.length;
    playlist.tracks = playlist.tracks.filter((t) => t.id !== trackId);
    if (playlist.tracks.length !== before) {
      save();
      return true;
    }
    return false;
  },

  deletePlaylist(playlistId) {
    const data = load();
    const before = data.playlists.length;
    data.playlists = data.playlists.filter((p) => p.id !== playlistId);
    if (data.playlists.length !== before) {
      save();
      return true;
    }
    return false;
  },

  recentSearches() {
    return load().recentSearches;
  },

  addRecentSearch(query) {
    const term = String(query || '').trim();
    if (!term) return;
    const data = load();
    data.recentSearches = [term, ...data.recentSearches.filter((x) => x !== term)].slice(0, 8);
    save();
  },

  clearRecentSearches() {
    const data = load();
    data.recentSearches = [];
    save();
  },
};
