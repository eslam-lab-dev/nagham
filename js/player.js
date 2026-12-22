// js/player.js — audio engine: queue, shuffle/repeat, node failover, Media Session.

import {
  createQueue,
  setShuffle,
  setRepeat,
  nextTrack,
  prevTrack,
  streamUrlFor,
  APP_NAME,
} from './core.js';
import { streamCandidates, ensureNodes } from './audius.js';

const AUDIUS_HOST = 'https://api.audius.co';

export class Player extends EventTarget {
  constructor(audio) {
    super();
    this.audio = audio;
    this.queue = createQueue([], -1);
    this.current = null;
    this.candidates = [];
    this.candidateIndex = 0;
    this.isBuffering = false;
    this.errorStreak = 0;
    this._lastPosSync = 0;
    this._seeking = false;

    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    this._bindAudio();
    this._bindMediaSession();
    ensureNodes().catch(() => {});
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _bindAudio() {
    const a = this.audio;
    a.addEventListener('timeupdate', () => {
      this.emit('time');
      const now = Date.now();
      if (now - this._lastPosSync > 1000) {
        this._lastPosSync = now;
        this._updatePositionState();
      }
    });
    a.addEventListener('durationchange', () => this.emit('time'));
    a.addEventListener('loadedmetadata', () => {
      this.emit('time');
      this._updatePositionState();
    });
    a.addEventListener('play', () => {
      this.emit('state');
      this._setPlaybackState('playing');
    });
    a.addEventListener('pause', () => {
      this.emit('state');
      this._setPlaybackState('paused');
    });
    a.addEventListener('playing', () => {
      this.isBuffering = false;
      this.errorStreak = 0;
      this.emit('state');
    });
    a.addEventListener('waiting', () => {
      this.isBuffering = true;
      this.emit('state');
    });
    a.addEventListener('canplay', () => {
      this.isBuffering = false;
      this.emit('state');
    });
    a.addEventListener('ended', () => this.next({ manual: false }));
    a.addEventListener('error', () => this._onAudioError());
  }

  get playing() {
    return !!this.current && !this.audio.paused && !this.audio.ended;
  }

  get duration() {
    const d = this.audio.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return this.current && this.current.duration ? this.current.duration : 0;
  }

  get currentTime() {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
  }

  playList(tracks, startIndex = 0) {
    const source = Array.isArray(tracks) ? tracks.filter(Boolean) : [];
    const startTrack = source[startIndex] || null;
    const playable = source.filter((t) => t.streamable !== false);
    if (!playable.length) {
      this.emit('toast', 'مفيش أغاني قابلة للتشغيل هنا');
      return;
    }
    let index = startTrack ? playable.findIndex((t) => t.id === startTrack.id) : 0;
    if (index < 0) index = Math.min(Math.max(0, startIndex), playable.length - 1);
    this.queue = createQueue(playable, index);
    this.errorStreak = 0;
    this.emit('queue');
    this._loadTrack(index, true);
  }

  playTrack(track, context = null) {
    if (!track) return;
    if (Array.isArray(context) && context.length) {
      const index = context.findIndex((t) => t.id === track.id);
      this.playList(context, index >= 0 ? index : 0);
    } else {
      this.playList([track], 0);
    }
  }

  _loadTrack(index, autoplay = true) {
    const track = this.queue.tracks[index];
    if (!track) return;
    this.current = track;
    this.candidates = streamCandidates(track.id);
    if (!this.candidates.length) this.candidates = [streamUrlFor(track.id, AUDIUS_HOST)];
    this.candidateIndex = 0;
    this.isBuffering = false;

    const a = this.audio;
    a.src = this.candidates[0];
    a.load();
    if (autoplay) {
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => this.emit('state'));
    }
    this._updateMediaSession(track);
    this.emit('track', track);
    this.emit('state');
  }

  _onAudioError() {
    if (!this.current) return;
    // Try the next Audius node for the same track first.
    if (this.candidateIndex + 1 < this.candidates.length) {
      this.candidateIndex += 1;
      const a = this.audio;
      a.src = this.candidates[this.candidateIndex];
      a.load();
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return;
    }
    // Every node failed for this track: move on.
    this.errorStreak += 1;
    const total = Math.max(1, this.queue.tracks.length);
    if (this.errorStreak >= total) {
      this.audio.pause();
      this.emit('state');
      this.emit('toast', 'تعذر تشغيل الأغنية، جرّب حاجة تانية');
      return;
    }
    this.next({ manual: false });
  }

  toggle() {
    if (!this.current) return;
    if (this.audio.paused || this.audio.ended) {
      const p = this.audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else {
      this.audio.pause();
    }
  }

  play() {
    if (!this.current) return;
    const p = this.audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  pause() {
    this.audio.pause();
  }

  next({ manual = true } = {}) {
    const res = nextTrack(this.queue, { manual });
    this.queue = res.queue;
    if (res.ended) {
      this.audio.pause();
      try {
        this.audio.currentTime = 0;
      } catch {
        /* noop */
      }
      this.emit('state');
      if (manual) this.emit('toast', 'دي آخر أغنية في القائمة');
      return;
    }
    if (res.same) {
      try {
        this.audio.currentTime = 0;
      } catch {
        /* noop */
      }
      this.play();
      return;
    }
    this.emit('queue');
    this._loadTrack(res.index, true);
  }

  prev() {
    if (this.currentTime > 3) {
      try {
        this.audio.currentTime = 0;
      } catch {
        /* noop */
      }
      this.emit('time');
      return;
    }
    const res = prevTrack(this.queue);
    this.queue = res.queue;
    if (res.same) {
      try {
        this.audio.currentTime = 0;
      } catch {
        /* noop */
      }
      this.emit('time');
      return;
    }
    this.emit('queue');
    this._loadTrack(res.index, true);
  }

  toggleShuffle() {
    this.queue = setShuffle(this.queue, !this.queue.shuffle);
    this.emit('queue');
  }

  cycleRepeat() {
    const order = ['off', 'all', 'one'];
    const mode = order[(order.indexOf(this.queue.repeat) + 1) % order.length];
    this.queue = setRepeat(this.queue, mode);
    this.emit('queue');
  }

  seekTo(seconds) {
    const duration = this.duration;
    if (!duration) return;
    const target = Math.max(0, Math.min(Number(seconds) || 0, duration));
    try {
      this.audio.currentTime = target;
    } catch {
      /* noop */
    }
    this.emit('time');
  }

  /* ---------- Media Session (lock screen / control center) ---------- */

  _bindMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safe = (action, handler) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        /* unsupported action */
      }
    };
    safe('play', () => this.play());
    safe('pause', () => this.pause());
    safe('previoustrack', () => this.prev());
    safe('nexttrack', () => this.next({ manual: true }));
    safe('seekto', (details) => {
      if (details && typeof details.seekTime === 'number') this.seekTo(details.seekTime);
    });
    safe('seekbackward', (details) => this.seekTo(this.currentTime - ((details && details.seekOffset) || 10)));
    safe('seekforward', (details) => this.seekTo(this.currentTime + ((details && details.seekOffset) || 10)));
  }

  _updateMediaSession(track) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const artwork = [];
      for (const size of ['96x96', '150x150', '480x480', '1000x1000']) {
        const src = track.artwork && track.artwork[size];
        if (src) artwork.push({ src, sizes: size, type: 'image/jpeg' });
      }
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: 'نغم',
        artwork,
      });
    } catch {
      /* MediaMetadata unavailable */
    }
    this._updatePositionState();
  }

  _updatePositionState() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      if (typeof navigator.mediaSession.setPositionState !== 'function') return;
      const duration = this.duration;
      if (!(duration > 0)) return;
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.audio.playbackRate || 1,
        position: Math.min(this.currentTime, duration),
      });
    } catch {
      /* ignore invalid state */
    }
  }

  _setPlaybackState(state) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      /* noop */
    }
  }
}

export { APP_NAME };
