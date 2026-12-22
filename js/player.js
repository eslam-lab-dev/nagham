// js/player.js — audio engine: queue, shuffle/repeat, node failover, Media Session.

import {
  createQueue,
  setShuffle,
  setRepeat,
  nextTrack,
  prevTrack,
  streamUrlFor,
  soundCloudWidgetUrl,
  soundCloudWidgetTarget,
  SC_WIDGET_EVENTS,
  APP_NAME,
} from './core.js';
import { streamCandidates, ensureNodes } from './audius.js';
import { youtubeEmbedSrc, preloadYouTubeApi, friendlyYouTubeError } from './youtube.js';
import { fetchYouTubeAudioStream } from './youtube-stream.js';
import { resolveSoundCloudUrl } from './soundcloud-api.js';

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
    this._scFrame = null;
    this._scWidget = null;
    this._scAutoplay = false;
    this._ytFrame = null;
    this._yt = null;
    this._ytTimer = null;
    this.quality = 'balanced';
    this.ytQuality = 'data';
    this._bindScMessages();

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

  setYouTubeQuality(quality) {
    this.ytQuality = quality === 'balanced' || quality === 'high' ? quality : 'data';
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
    a.addEventListener('ended', () => {
      // Ignore the tiny silent placeholder used to arm iOS before the real stream arrives.
      if (String(a.currentSrc || a.src || '').startsWith('data:audio/wav')) return;
      this.next({ manual: false });
    });
    a.addEventListener('error', () => {
      if (String(a.currentSrc || a.src || '').startsWith('data:audio/wav')) return;
      this._onAudioError();
    });
  }

  _scOn() {
    return !!(this._scWidget && this._scWidget.active);
  }

  _ytOn() {
    return !!(this._yt && this._yt.active);
  }

  get playing() {
    if (this._ytOn()) return !!this._yt.playing;
    if (this._scOn()) return !!this._scWidget.playing;
    return !!this.current && !this.audio.paused && !this.audio.ended;
  }

  get duration() {
    if (this._ytOn()) {
      const yms = this._yt.durationMs;
      if (yms > 0) return yms / 1000;
      return this.current && this.current.duration ? this.current.duration : 0;
    }
    if (this._scOn()) {
      const ms = this._scWidget.durationMs;
      if (ms > 0) return ms / 1000;
      return this.current && this.current.duration ? this.current.duration : 0;
    }
    const d = this.audio.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return this.current && this.current.duration ? this.current.duration : 0;
  }

  get currentTime() {
    if (this._ytOn()) return (this._yt.positionMs || 0) / 1000;
    if (this._scOn()) return (this._scWidget.positionMs || 0) / 1000;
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

    // SoundCloud on iOS/WebKit: the signed progressive MP3 plays in the <audio>
    // element (background playback + lock screen, no hidden-iframe autoplay block).
    // The official Widget iframe stays as the fallback if the stream won't resolve.
    if (track.source === 'soundcloud' && !track.streamUrl) {
      this._loadSoundCloudAudio(track, autoplay, token);
      return;
    }
    // YouTube plays AUDIO only: an offscreen official YouTube iframe, never shown.
    if (track.source === 'youtube' && track.youtube) {
      this._loadYouTubeAudio(track, autoplay, token);
      return;
    }
    this._stopScWidget();
    this._stopYouTubeEngine();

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

  _ensureScFrame() {
    if (this._scFrame) return this._scFrame;
    const f = document.createElement('iframe');
    f.id = 'scEngine';
    f.title = 'SoundCloud';
    f.setAttribute('allow', 'autoplay; encrypted-media');
    f.setAttribute('scrolling', 'no');
    f.setAttribute('frameborder', '0');
    f.style.cssText = 'position:fixed;right:4px;bottom:86px;width:160px;height:60px;border:0;opacity:0.01;pointer-events:none;z-index:-1;';
    // The widget sends no events until the parent subscribes with addEventListener;
    // subscribe on every load and again whenever it reports ready.
    f.addEventListener('load', () => this._subscribeSc());
    document.body.appendChild(f);
    this._scFrame = f;
    return f;
  }

  _subscribeSc() {
    const sec = this._scWidget;
    if (!sec || !sec.active) return;
    for (const ev of SC_WIDGET_EVENTS) this._postSc('addEventListener', ev);
  }

  _postSc(method, value) {
    const f = this._scFrame;
    if (!f || !f.contentWindow) return false;
    try {
      const payload = value === undefined ? { method } : { method, value };
      f.contentWindow.postMessage(JSON.stringify(payload), '*');
      return true;
    } catch {
      return false;
    }
  }

  _bindScMessages() {
    if (typeof window === 'undefined') return;
    window.addEventListener('message', (e) => {
      const f = this._scFrame;
      if (!f || !e || e.source !== f.contentWindow) return;
      let data = e.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== 'object' || !data.method) return;
      const sec = this._scWidget;
      if (!sec || !sec.active) return;
      switch (data.method) {
        case 'ready':
          sec.ready = true;
          this.isBuffering = false;
          this._subscribeSc();
          if (this._scAutoplay) this._postSc('play');
          this._postSc('getDuration');
          this._postSc('getPosition');
          this.emit('state');
          break;
        case 'play':
          if (this._scTimer) {
            clearTimeout(this._scTimer);
            this._scTimer = null;
          }
          sec.playing = true;
          sec.ready = true;
          this.isBuffering = false;
          this.errorStreak = 0;
          this._setPlaybackState('playing');
          this.emit('state');
          break;
        case 'pause':
          sec.playing = false;
          this._setPlaybackState('paused');
          this.emit('state');
          break;
        case 'seek': {
          const sv = data.value;
          const pos = sv && typeof sv === 'object' ? sv.currentPosition : sv;
          if (Number.isFinite(pos)) sec.positionMs = pos;
          this.emit('time');
          break;
        }
        case 'error':
          sec.playing = false;
          this.isBuffering = false;
          this.emit('state');
          this.emit('toast', `تعذّر تشغيل الأغنية من ساوند كلاود: ${this._soundCloudErrorText('widget_error')}`);
          break;
        case 'finish':
          sec.playing = false;
          this.emit('state');
          if (sec.token === this._loadToken) this.next({ manual: false });
          break;
        case 'playProgress': {
          const v = data.value || {};
          if (Number.isFinite(v.currentPosition)) sec.positionMs = v.currentPosition;
          if (Number.isFinite(v.duration) && v.duration > 0) sec.durationMs = v.duration;
          const wasPlaying = sec.playing;
          sec.playing = true;
          if (!wasPlaying) {
            this.isBuffering = false;
            this.errorStreak = 0;
            this._setPlaybackState('playing');
            this.emit('state');
          }
          this.emit('time');
          const now = Date.now();
          if (now - this._lastPosSync > 1000) {
            this._lastPosSync = now;
            this._updatePositionState();
          }
          break;
        }
        case 'buffer':
        case 'loadingProgress':
          this.isBuffering = true;
          this.emit('state');
          break;
        default:
          break;
      }
    });
  }

  // Primary SoundCloud path: resolve the signed progressive stream URL (api-v2 via
  // CORS relay) and play it in the audio element - works on iOS Safari/WebKit where a
  // hidden SoundCloud widget iframe cannot be started without a gesture inside it.
  _loadSoundCloudAudio(track, autoplay, token) {
    this._destroyHls();
    this._stopYouTubeEngine();
    this._stopScWidget();
    const a = this.audio;
    // Re-arm the media element inside the tap gesture so iOS starts it once the
    // stream URL resolves asynchronously.
    try {
      a.src = SILENT_WAV;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* noop */
    }
    this.candidates = [];
    this.candidateIndex = 0;
    this.isBuffering = true;
    this._ytFallback = null;
    this._scFallback = () => this._loadSoundCloudWidget(track, autoplay, token);
    this._updateMediaSession(track);
    this.emit('track', track);
    this.emit('state');
    resolveSoundCloudUrl(track, this.quality || 'balanced', { timeoutMs: 7000, rounds: 1 })
      .then((res) => {
        if (token !== this._loadToken) return;
        const url = res && res.url ? res.url : '';
        if (!url) throw new Error('no_stream_url');
        this.candidates = [url];
        this.candidateIndex = 0;
        this._playResolved(url, autoplay, token);
      })
      .catch((err) => {
        if (token !== this._loadToken) return;
        this._lastError = (err && err.message) || 'resolve_failed';
        // Stream couldn't resolve: fall back to the official widget iframe.
        if (this._tryScFallback()) return;
        this._failSoundCloud(token, this._lastError);
      });
  }

  _loadSoundCloudWidget(track, autoplay, token) {
    this._destroyHls();
    this._stopYouTubeEngine();
    try {
      this.audio.pause();
    } catch {
      /* noop */
    }
    this.candidates = [];
    this.candidateIndex = 0;
    this._scFallback = null;
    const target = soundCloudWidgetTarget(track);
    if (!target) {
      this._failSoundCloud(token, 'no_widget_url');
      return;
    }
    const frame = this._ensureScFrame();
    this._scWidget = {
      active: true,
      ready: false,
      playing: false,
      positionMs: 0,
      durationMs: (track.duration || 0) * 1000,
      token,
    };
    this._scAutoplay = !!autoplay;
    this.isBuffering = true;
    // Set src synchronously inside the user's tap so iOS Safari starts playback.
    frame.src = soundCloudWidgetUrl(target);
    // If the widget never reports ready/playing, surface the reason instead of hanging.
    if (this._scTimer) clearTimeout(this._scTimer);
    this._scTimer = setTimeout(() => {
      if (token !== this._loadToken || !this._scOn() || this._scWidget.token !== token) return;
      if (this._scWidget.playing || this._scWidget.ready) return;
      this._failSoundCloud(token, 'widget_timeout');
    }, 9000);
    // The load listener subscribes; belt and braces in case load fired before binding.
    const subToken = token;
    for (const delay of [400, 1200, 2600]) {
      setTimeout(() => {
        if (subToken === this._loadToken && this._scOn()) this._subscribeSc();
      }, delay);
    }
    this._updateMediaSession(track);
    this.emit('track', track);
    this.emit('state');
  }

  _stopScWidget() {
    if (this._scTimer) {
      clearTimeout(this._scTimer);
      this._scTimer = null;
    }
    if (!this._scFrame && !this._scWidget) return;
    this._scWidget = null;
    this.isBuffering = false;
    if (this._scFrame) {
      try {
        this._postSc('pause');
      } catch {
        /* noop */
      }
      try {
        this._scFrame.src = 'about:blank';
      } catch {
        /* noop */
      }
    }
  }

  /* ---------- YouTube audio-only engine (offscreen official iframe) ---------- */

  _ensureYtFrame() {
    if (this._ytFrame) return this._ytFrame;
    const f = document.createElement('iframe');
    f.id = 'ytAudioEngine';
    f.title = 'YouTube';
    f.setAttribute('allow', 'autoplay; encrypted-media');
    f.setAttribute('frameborder', '0');
    f.style.cssText = 'position:fixed;right:4px;bottom:86px;width:160px;height:90px;border:0;opacity:0.01;pointer-events:none;z-index:-1;';
    document.body.appendChild(f);
    this._ytFrame = f;
    return f;
  }

  _stopYouTubeEngine() {
    if (!this._ytFrame && !this._yt) return;
    if (this._ytTimer) {
      clearInterval(this._ytTimer);
      this._ytTimer = null;
    }
    const p = this._yt && this._yt.player;
    this._yt = null;
    if (p) {
      try {
        p.destroy();
      } catch {
        /* noop */
      }
    }
    if (this._ytFrame) {
      try {
        this._ytFrame.src = 'about:blank';
      } catch {
        /* noop */
      }
    }
  }

  _ytCommand(func, args = []) {
    const p = this._yt && this._yt.player;
    if (p && typeof p[func] === 'function') {
      try {
        p[func](...args);
        return true;
      } catch {
        /* fall through to postMessage */
      }
    }
    const f = this._ytFrame;
    if (!f || !f.contentWindow) return false;
    try {
      f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      return true;
    } catch {
      return false;
    }
  }

  _onYtState(token, data) {
    if (token !== this._loadToken || !this._ytOn() || this._yt.token !== token) return;
    const S = (typeof window !== 'undefined' && window.YT && window.YT.PlayerState) || {};
    const PLAYING = S.PLAYING ?? 1;
    const PAUSED = S.PAUSED ?? 2;
    const ENDED = S.ENDED ?? 0;
    const BUFFERING = S.BUFFERING ?? 3;
    const sec = this._yt;
    if (data === PLAYING) {
      sec.playing = true;
      sec.buffering = false;
      sec.ready = true;
      this.isBuffering = false;
      this.errorStreak = 0;
      this._setPlaybackState('playing');
      this.emit('state');
    } else if (data === PAUSED) {
      sec.playing = false;
      this._setPlaybackState('paused');
      this.emit('state');
    } else if (data === ENDED) {
      sec.playing = false;
      this.emit('state');
      if (sec.token === this._loadToken) this.next({ manual: false });
    } else if (data === BUFFERING) {
      sec.buffering = true;
      this.isBuffering = true;
      this.emit('state');
    }
  }

  _onYtError(token, code) {
    if (token !== this._loadToken || !this._ytOn() || this._yt.token !== token) return;
    this._yt.playing = false;
    this._yt.buffering = false;
    this.isBuffering = false;
    this._setPlaybackState('paused');
    this.emit('state');
    this.emit('toast', friendlyYouTubeError(code));
    this._onTrackFailed();
  }

  // Last-resort fallback: the official offscreen YouTube iframe (streams video too).
  _loadYouTubeAudioIframe(track, autoplay, token) {
    this._ytFallback = null;
    this._destroyHls();
    this._stopScWidget();
    try {
      this.audio.pause();
    } catch {
      /* noop */
    }
    const yt = track.youtube || {};
    const parsed = {
      kind: yt.kind || (yt.videoId ? 'video' : 'playlist'),
      videoId: yt.videoId || '',
      listId: yt.listId || yt.list || '',
      watchUrl: yt.watchUrl || (yt.videoId ? `https://www.youtube.com/watch?v=${yt.videoId}` : ''),
    };
    if (!parsed.videoId && !parsed.listId) {
      this._onYtError(token, 2);
      return;
    }
    const frame = this._ensureYtFrame();
    if (this._ytTimer) {
      clearInterval(this._ytTimer);
      this._ytTimer = null;
    }
    this._yt = {
      active: true,
      ready: false,
      playing: false,
      buffering: true,
      positionMs: 0,
      durationMs: (track.duration || 0) * 1000,
      token,
      player: null,
    };
    this.isBuffering = true;
    // src set synchronously inside the user's tap so iOS Safari starts playback,
    // and the iframe stays offscreen: audio only, no video on screen.
    frame.src = youtubeEmbedSrc(parsed, { autoplay: !!autoplay });
    const sec = this._yt;
    preloadYouTubeApi()
      .then((YT) => {
        if (token !== this._loadToken || !this._ytOn() || sec !== this._yt || !YT || !YT.Player) return;
        try {
          sec.player = new YT.Player(frame, {
            events: {
              onReady: () => {
                if (sec !== this._yt) return;
                sec.ready = true;
                if (autoplay) {
                  try {
                    sec.player && sec.player.playVideo && sec.player.playVideo();
                  } catch {
                    /* noop */
                  }
                }
              },
              onStateChange: (e) => this._onYtState(token, e && e.data),
              onError: (e) => this._onYtError(token, e && e.data),
            },
          });
        } catch {
          /* postMessage commands still work without the API object */
        }
      })
      .catch(() => {});
    this._ytTimer = setInterval(() => {
      if (token !== this._loadToken || !this._ytOn() || sec !== this._yt) return;
      const pl = sec.player;
      if (!pl) return;
      try {
        const d = typeof pl.getDuration === 'function' ? pl.getDuration() : 0;
        const t = typeof pl.getCurrentTime === 'function' ? pl.getCurrentTime() : 0;
        if (Number.isFinite(d) && d > 0) sec.durationMs = d * 1000;
        if (Number.isFinite(t) && t >= 0) sec.positionMs = t * 1000;
        this.emit('time');
        const now = Date.now();
        if (now - this._lastPosSync > 1000) {
          this._lastPosSync = now;
          this._updatePositionState();
        }
      } catch {
        /* noop */
      }
    }, 500);
    this._updateMediaSession(track);
    this.emit('track', track);
    this.emit('state');
  }

  // Primary YouTube path: audio-only stream (Invidious/Piped) in the <video id=audio>
  // engine — no video, no ads, background playback + Media Session. If no audio
  // stream resolves, falls back to the offscreen official iframe.
  _loadYouTubeAudio(track, autoplay, token) {
    this._destroyHls();
    this._stopScWidget();
    this._stopYouTubeEngine();
    try {
      this.audio.pause();
    } catch {
      /* noop */
    }
    const yt = track.youtube || {};
    const videoId = yt.videoId || '';
    if (!videoId) {
      // Playlist links have no single video id: use the iframe fallback.
      this._loadYouTubeAudioIframe(track, autoplay, token);
      return;
    }
    const a = this.audio;
    // Re-arm the media element inside the tap gesture so iOS starts it once the
    // audio URL resolves asynchronously.
    try {
      a.src = SILENT_WAV;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* noop */
    }
    this.candidates = [];
    this.candidateIndex = 0;
    this.isBuffering = true;
    this._updateMediaSession(track);
    this.emit('track', track);
    this.emit('state');
    this._ytFallback = () => this._loadYouTubeAudioIframe(track, autoplay, token);
    fetchYouTubeAudioStream(videoId, { quality: this.ytQuality || 'data', deadlineMs: 5200, timeoutMs: 2200 })
      .then((stream) => {
        if (token !== this._loadToken) return;
        if (!stream || !stream.url) throw new Error('no_stream');
        this.candidates = [stream.url];
        this.candidateIndex = 0;
        this._playResolved(stream.url, autoplay, token);
      })
      .catch(() => {
        if (token !== this._loadToken) return;
        // No audio-only stream: fall back to the official embed.
        this._loadYouTubeAudioIframe(track, autoplay, token);
      });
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

  _tryYtFallback() {
    const fb = this._ytFallback;
    if (typeof fb === 'function') {
      this._ytFallback = null;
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
    if (c === 'no_widget_url') return 'مفيش رابط للتراك ده';
    if (c === 'widget_error') return 'ساوند كلاود مش قادر يشغّل التراك ده';
    if (c === 'widget_timeout') return 'ساوند كلاود مافتحش في الوقت - جرّب تاني';
    if (c === 'play_failed' || c === 'NotAllowedError' || c === 'notAllowed') return 'اضغط تشغيل تاني (المتصفح منع التشغيل التلقائي)';
    return c ? `حصلت مشكلة (${c})` : 'حصلت مشكلة';
  }

  _failSoundCloud(token, code) {
    if (token !== this._loadToken) return;
    if (this._scTimer) {
      clearTimeout(this._scTimer);
      this._scTimer = null;
    }
    this.isBuffering = false;
    this._scFallback = null;
    if (this._scWidget) this._scWidget.playing = false;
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
        if (this.current && this.current.source === 'youtube' && this._tryYtFallback()) return;
        this.emit('toast', 'تعذّر تشغيل الأغنية دي');
        this._onTrackFailed();
      });
  }

  _onTrackFailed() {
    if (!this.current) return;
    if (this.current.isLive) return;
    this.errorStreak += 1;
    const total = Math.max(1, this.queue.tracks.length);
    if (this.errorStreak >= Math.min(total, 2)) {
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
    // SoundCloud: fall back to the widget (or next transcoding) before giving up.
    if (this.current.source === 'soundcloud' && this._tryScFallback()) return;
    // YouTube: if an audio-only stream loaded but the element rejected it, play the
    // official offscreen embed instead of skipping the track.
    if (this.current.source === 'youtube' && this._tryYtFallback()) return;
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
    if (this.errorStreak >= Math.min(total, 2)) {
      this.audio.pause();
      this.emit('state');
      this.emit('toast', 'تعذر تشغيل الأغنية، جرّب حاجة تانية');
      return;
    }
    this.next({ manual: false });
  }

  toggle() {
    if (!this.current) return;
    if (this._ytOn()) {
      if (this._yt.playing) this.pause();
      else this.play();
      return;
    }
    if (this._scOn()) {
      if (this._scWidget.playing) this.pause();
      else this.play();
      return;
    }
    if (this.audio.paused || this.audio.ended) {
      const p = this.audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else {
      this.audio.pause();
    }
  }

  play() {
    if (!this.current) return;
    if (this._ytOn()) {
      this._ytCommand('playVideo');
      this._yt.playing = true;
      this._setPlaybackState('playing');
      this.emit('state');
      return;
    }
    if (this._scOn()) {
      this._postSc('play');
      this._scWidget.playing = true;
      this._setPlaybackState('playing');
      this.emit('state');
      return;
    }
    const p = this.audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  pause() {
    if (this._ytOn()) {
      this._ytCommand('pauseVideo');
      this._yt.playing = false;
      this._setPlaybackState('paused');
      this.emit('state');
      return;
    }
    if (this._scOn()) {
      this._postSc('pause');
      this._scWidget.playing = false;
      this._setPlaybackState('paused');
      this.emit('state');
      return;
    }
    this.audio.pause();
  }

  next({ manual = true } = {}) {
    const res = nextTrack(this.queue, { manual });
    this.queue = res.queue;
    if (res.ended) {
      this.audio.pause();
      this._stopScWidget();
      this._stopYouTubeEngine();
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
      if (this._ytOn() || this._scOn()) {
        this.seekTo(0);
        this.play();
        return;
      }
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
      if (this._ytOn() || this._scOn()) {
        this.seekTo(0);
        return;
      }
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
      if (this._ytOn() || this._scOn()) {
        this.seekTo(0);
        return;
      }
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
    if (this._ytOn()) {
      this._ytCommand('seekTo', [target, true]);
      this._yt.positionMs = Math.round(target * 1000);
      this.emit('time');
      return;
    }
    if (this._scOn()) {
      const ms = Math.round(target * 1000);
      if (this._postSc('seekTo', ms)) this._scWidget.positionMs = ms;
      this.emit('time');
      return;
    }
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
        album: 'SHO-fy',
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
