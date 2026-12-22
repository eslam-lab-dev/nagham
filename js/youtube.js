// js/youtube.js — YouTube playback via the free, keyless official IFrame Player.
// The iframe is created synchronously inside the tap so iOS Safari starts playback
// (it blocks async playVideo()/autoplay calls made after the gesture ends). The JS API
// is preloaded and attached for state changes and error codes; playback itself never
// waits on it.

import { parseYouTubeUrl } from './catalog.js';

const YT_API = 'https://www.youtube.com/iframe_api';
let apiPromise = null;

function loadIframeApi() {
  if (typeof window !== 'undefined' && window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') {
        try {
          prev();
        } catch {
          /* noop */
        }
      }
      if (window.YT && window.YT.Player) resolve(window.YT);
      else reject(new Error('yt_api_missing'));
    };
    const script = document.createElement('script');
    script.src = YT_API;
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error('yt_api_failed'));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

// Warm the API up at app start so the first tap already has it loaded.
export function preloadYouTubeApi() {
  return loadIframeApi().catch(() => null);
}

export function youtubeEmbedSrc(parsed, { autoplay = false } = {}) {
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
  const base = parsed.videoId
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(parsed.videoId)}`
    : 'https://www.youtube-nocookie.com/embed/videoseries';
  const params = {
    autoplay: autoplay ? '1' : '0',
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    enablejsapi: '1',
    origin,
  };
  if (!parsed.videoId) params.list = parsed.listId;
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  return u.toString();
}

export function friendlyYouTubeError(code) {
  const n = Number(code);
  if (n === 101 || n === 150) return 'الفيديو ده مش مسموح يتشغّل جوه التطبيق — جرّب النتيجة اللي بعدها';
  if (n === 100) return 'الفيديو ده مش موجود خلاص — جرّب النتيجة اللي بعدها';
  if (n === 2) return 'رابط الفيديو مش صالح';
  if (n === 5) return 'المتصفح مش عارف يشغّل الفيديو ده';
  return 'تعذّر تشغيل الفيديو، جرّب واحد تاني';
}

export class YouTubePlayerController {
  constructor({ mountEl, toggleBtn, onPlay, onState, onError }) {
    this.mountEl = mountEl;
    this.toggleBtn = toggleBtn;
    this.onPlay = onPlay || (() => {});
    this.onState = onState || (() => {});
    this.onError = onError || (() => {});
    this.player = null;
    this.iframe = null;
    this.url = '';
    this.videoId = '';
    this.state = 'idle';
    this.token = 0;
    this.autoplay = false;
    this.errorCode = 0;
  }

  // Synchronous: the iframe is in the DOM before this returns, still inside the tap.
  mount(input, { autoplay = false } = {}) {
    const parsed = parseYouTubeUrl(input);
    if (!parsed) {
      this.state = 'error';
      this.onState('invalid');
      return false;
    }
    this.url = parsed.watchUrl;
    this.videoId = parsed.videoId || '';
    this.autoplay = !!autoplay;
    this.errorCode = 0;
    this.state = 'loading';
    this.onState('loading');
    this.destroyPlayer();
    const token = ++this.token;

    this.mountEl.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.className = 'yt-iframe';
    iframe.title = 'مشغل يوتيوب';
    iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('frameborder', '0');
    iframe.src = youtubeEmbedSrc(parsed, { autoplay: this.autoplay });
    this.mountEl.appendChild(iframe);
    this.iframe = iframe;

    // Attach the official API in the background for state + error codes.
    loadIframeApi()
      .then((YT) => {
        if (token !== this.token || !YT || !YT.Player || !this.iframe) return;
        try {
          this.player = new YT.Player(this.iframe, {
            events: {
              onStateChange: (e) => {
                if (token !== this.token) return;
                const S = (window.YT && window.YT.PlayerState) || {};
                if (e.data === (S.PLAYING ?? 1)) {
                  this.state = 'playing';
                  this.onPlay();
                  this.onState('playing');
                } else if (e.data === (S.PAUSED ?? 2) || e.data === (S.ENDED ?? 0)) {
                  this.state = 'paused';
                  this.onState('paused');
                } else if (e.data === (S.BUFFERING ?? 3)) {
                  this.onState('loading');
                }
              },
              onError: (e) => {
                if (token !== this.token) return;
                this.errorCode = Number(e && e.data) || 0;
                this.state = 'error';
                this.onError(this.errorCode);
                this.onState('error');
              },
            },
          });
        } catch {
          /* postMessage controls still work without the API object */
        }
      })
      .catch(() => {});
    return true;
  }

  destroyPlayer() {
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        /* noop */
      }
      this.player = null;
    }
    this.iframe = null;
    if (this.mountEl) this.mountEl.innerHTML = '';
  }

  _post(func) {
    if (!this.iframe || !this.iframe.contentWindow) return false;
    try {
      this.iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
      return true;
    } catch {
      return false;
    }
  }

  play() {
    if (this.player) {
      try {
        this.player.playVideo();
        return true;
      } catch {
        /* fall through to postMessage */
      }
    }
    return this._post('playVideo');
  }

  toggle() {
    if (this.player && typeof this.player.getPlayerState === 'function') {
      try {
        const st = this.player.getPlayerState();
        if (st === 1) this.player.pauseVideo();
        else this.player.playVideo();
        return true;
      } catch {
        /* fall through */
      }
    }
    return this._post(this.state === 'playing' ? 'pauseVideo' : 'playVideo');
  }

  pause() {
    if (this.player) {
      try {
        this.player.pauseVideo();
      } catch {
        /* noop */
      }
    }
    this._post('pauseVideo');
  }
}
