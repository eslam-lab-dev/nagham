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
import { resolveSoundCloudStream, soundCloudTranscodingCandidates } from './soundcloud-api.js';

const AUDIUS_HOST = 'https://api.audius.co';
const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

let hlsPromise = null;
function loadHlsJs() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.Hls) return Promise.resolve(window.Hls);
  if (hlsPromise) return hlsPromise;
  hlsPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = HLS_CDN;
    script.async = true;
    script.onload = () => resolve(window.Hls || null);
    script.onerror = () => {
      hlsPromise = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });
  return hlsPromise;
}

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
    this._loadToken = 0;
    this._hls = null;
    this._scFallback = null;
    this._lastError = '';
    this.quality = 'balanced';

    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    this._bindAudio();
    this._bindMediaSession();
    ensureNodes().catch(() => {});
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  setQuality(quality) {
    this.quality = quality || 'balanced';
  }

  _destroyHls() {
    if (this._hls) {
      try {
        this._hls.destroy();
      } catch {
        /* noop */
      }
      this._hls = null;
    }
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
    this._loadToken += 1;
    const token = this._loadToken;
    this._destroyHls();
    this._scFallback = null;

    // SoundCloud tracks resolve a short-lived signed stream URL on demand.
    if (track.source === 'soundcloud' && !track.streamUrl) {
      this.candidates = [];
      this.candidateIndex = 0;
      this.isBuffering = true;
      this._scFallback = null;
      this._lastError = '';
      const a = this.audio;
      // Re-arm the media element inside the tap gesture every time: iOS Safari only
      // lets the element play later if it was started during the user's tap, and the
      // signed stream URL arrives asynchronously.
      try {
        a.src = SILENT_WAV;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        /* noop */
      }
      this._updateMediaSession(track);
      this.emit('track', track);
      this.emit('state');
      const transcodings = soundCloudTranscodingCandidates(track, this.quality);
      if (!transcodings.length) {
        this._failSoundCloud(token, 'no_transcoding');
        return;
      }
      const tryResolve = (i) => {
        if (token !== this._loadToken) return;
        if (i >= transcodings.length) {
          this._failSoundCloud(token, this._lastError || 'resolve_failed');
          return;
        }
        resolveSoundCloudStream(track, transcodings[i])
          .then((res) => {
            if (token !== this._loadToken) return;
            this.candidates = [res.url];
            this.candidateIndex = 0;
            this._scFallback = () => tryResolve(i + 1);
            this._playResolved(res.url, autoplay, token);
          })
          .catch((err) => {
            if (token !== this._loadToken) return;
            this._lastError = (err && err.message) || 'resolve_failed';
            tryResolve(i + 1);
          });
      };
      tryResolve(0);
      return;
    }

    const direct = [];
    if (Array.isArray(track.streamUrls)) {
      for (const u of track.streamUrls) if (typeof u === 'string' && u) direct.push(u);
    }
    if (track.streamUrl && !direct.includes(track.streamUrl)) direct.push(track.streamUrl);
    // Audius tracks have no direct URL: build node stream candidates. Other sources
    // (iTunes previews, archive.org mp3s, radio streams) carry their own stream URL.
    this.candidates = direct.length ? direct : streamCandidates(track.id);
    if (!this.candidates.length) this.candidates = [streamUrlFor(track.id, AUDIUS_HOST)];
    this.candidateIndex = 0;
    this.isBuffering = false;

    const a = this.audio;
    if (this._isHlsUrl(this.candidates[0]) && !this._nativeHls()) {
      this._playResolved(this.candidates[0], autoplay, token);
    } else {
      a.src = this.candidates[0];
      a.load();
      if (autoplay) {
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => this.emit('state'));
      }
    }
    this._updateMediaSession(track);
    this.emit('track', track);
    this.emit('state');
  }

  _isHlsUrl(url) {
    return /\.m3u8(\?|#|$)/i.test(String(url || ''));
  }

  _nativeHls() {
    try {
      return !!this.audio.canPlayType('application/vnd.apple.mpegurl');
    } catch {
      return false;
    }
  }

  _tryScFallback() {
    const fb = this._scFallback;
    if (typeof fb === 'function') {
      this._scFallback = null;
      fb();
      return true;
    }
    return false;
  }

  _soundCloudErrorText(code) {
    const c = String(code || '');
    if (c === 'proxy_failed' || c === 'resolve_failed') return 'السيرفر الوسيط مش راد، جرّب تاني';
    if (c === 'no_stream_url') return 'ساوند كلاود مرجّعش رابط تشغيل';
    if (c === 'no_transcoding') return 'التراك ده مفيهوش نسخة قابلة للتشغيل';
    if (c === 'hls_unsupported') return 'المتصفح مش عارف يشغّل الصيغة دي';
    if (c === 'notAllowed') return 'اضغط تشغيل تاني (المتصفح منع التشغيل التلقائي)';
    return c ? `حصلت مشكلة (${c})` : 'حصلت مشكلة';
  }

  _failSoundCloud(token, code) {
    if (token !== this._loadToken) return;
    this.isBuffering = false;
    this._scFallback = null;
    this.emit('state');
    this.emit('toast', `تعذّر تشغيل الأغنية من ساوند كلاود: ${this._soundCloudErrorText(code || this._lastError)}`);
    this._onTrackFailed();
  }

  // Play a resolved stream URL, attaching hls.js when the browser lacks native HLS.
  _playResolved(url, autoplay, token) {
    const a = this.audio;
    const start = () => {
      if (token !== this._loadToken) return;
      a.load();
      if (autoplay) {
        const p = a.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            if (token !== this._loadToken) return;
            if (this.current && this.current.source === 'soundcloud') {
              this._lastError = (err && err.name) || 'play_failed';
              this.emit('toast', `اضغط تشغيل تاني: ${this._soundCloudErrorText(this._lastError)}`);
            }
            this.emit('state');
          });
        }
      }
    };
    if (!this._isHlsUrl(url) || this._nativeHls()) {
      a.src = url;
      start();
      return;
    }
    loadHlsJs()
      .then((Hls) => {
        if (token !== this._loadToken) return;
        if (!Hls || !Hls.isSupported()) throw new Error('hls_unsupported');
        this._destroyHls();
        return new Promise((resolve, reject) => {
          const hls = new Hls({ maxBufferLength: 30, enableWorker: true });
          this._hls = hls;
          let settled = false;
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (settled) return;
            settled = true;
            resolve();
          });
          hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (!data || !data.fatal) return;
            if (settled) {
              if (token === this._loadToken) this._onAudioError();
            } else {
              settled = true;
              reject(new Error('hls_error'));
            }
          });
          hls.loadSource(url);
          hls.attachMedia(a);
        }).then(start);
      })
      .catch((err) => {
        if (token !== this._loadToken) return;
        this.isBuffering = false;
        this.emit('state');
        const code = (err && err.message) || 'hls_unsupported';
        if (this.current && this.current.source === 'soundcloud') {
          this._lastError = code;
          if (this._tryScFallback()) return;
          this._failSoundCloud(token, code);
          return;
        }
        this.emit('toast', 'تعذّر تشغيل الأغنية دي');
        this._onTrackFailed();
      });
  }

  _onTrackFailed() {
    if (!this.current) return;
    if (this.current.isLive) return;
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

  _onAudioError() {
    if (!this.current) return;
    this._destroyHls();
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
    // SoundCloud: try the next transcoding (progressive mp3 / other HLS rendition).
    if (this.current.source === 'soundcloud' && this._tryScFallback()) return;
    // A live stream that will not start should stop cleanly instead of skipping stations.
    if (this.current.isLive) {
      this.audio.pause();
      this.emit('state');
      this.emit('toast', 'تعذّر تشغيل البث المباشر، جرّب محطة تانية');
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
