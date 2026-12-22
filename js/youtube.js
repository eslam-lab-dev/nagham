// js/youtube.js — YouTube playback via the free, keyless official IFrame Player API.
// Search lives in js/youtube-search.js (Invidious/Piped public JSON APIs, keyless).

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

export class YouTubePlayerController {
  constructor({ mountEl, toggleBtn, onPlay, onState }) {
    this.mountEl = mountEl;
    this.toggleBtn = toggleBtn;
    this.onPlay = onPlay || (() => {});
    this.onState = onState || (() => {});
    this.player = null;
    this.url = '';
    this.videoId = '';
    this.state = 'idle';
    this.token = 0;
    this.autoplay = false;
  }

  async mount(input, { autoplay = false } = {}) {
    const parsed = parseYouTubeUrl(input);
    if (!parsed) {
      this.state = 'error';
      this.onState('invalid');
      return false;
    }
    this.url = parsed.watchUrl;
    this.videoId = parsed.videoId || '';
    this.autoplay = !!autoplay;
    this.state = 'loading';
    this.onState('loading');
    this.destroyPlayer();
    const token = ++this.token;

    // A fresh host node for every mount: YT.Player replaces the element it is given.
    this.mountEl.innerHTML = '<div class="yt-host"></div>';
    const host = this.mountEl.firstElementChild;
    let YT;
    try {
      YT = await loadIframeApi();
    } catch {
      if (token === this.token) {
        this.state = 'error';
        this.onState('error');
      }
      return false;
    }
    if (token !== this.token) return false;

    const playerVars = {
      playsinline: 1,
      rel: 0,
      modestbranding: 1,
      controls: 1,
      enablejsapi: 1,
      autoplay: this.autoplay ? 1 : 0,
      origin: window.location.origin,
    };
    const options = {
      width: '100%',
      height: '100%',
      host: 'https://www.youtube-nocookie.com',
      playerVars,
      events: {
        onReady: () => {
          if (token !== this.token) return;
          if (this.state === 'loading') {
            this.state = 'ready';
            this.onState('ready');
          }
          // Autoplay needs a user gesture on iOS; the tap that opened this track counts.
          if (this.autoplay && this.player && typeof this.player.playVideo === 'function') {
            try {
              this.player.playVideo();
            } catch {
              /* noop */
            }
          }
        },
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
        onError: () => {
          if (token !== this.token) return;
          this.state = 'error';
          this.onState('error');
        },
      },
    };
    if (parsed.videoId) options.videoId = parsed.videoId;
    else options.playerVars = { ...playerVars, list: parsed.listId, listType: 'playlist' };

    try {
      this.player = new YT.Player(host, options);
      return true;
    } catch {
      this.state = 'error';
      this.onState('error');
      return false;
    }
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
  }

  play() {
    if (!this.player) return false;
    try {
      this.player.playVideo();
      return true;
    } catch {
      return false;
    }
  }

  toggle() {
    if (!this.player) return false;
    try {
      const st = typeof this.player.getPlayerState === 'function' ? this.player.getPlayerState() : -1;
      if (st === 1) this.player.pauseVideo();
      else this.player.playVideo();
      return true;
    } catch {
      return false;
    }
  }

  pause() {
    if (!this.player) return;
    try {
      this.player.pauseVideo();
    } catch {
      /* noop */
    }
  }
}
