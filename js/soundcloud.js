// js/soundcloud.js — SoundCloud tab powered by the free, keyless official Widget.

import { isValidSoundCloudUrl, soundcloudEmbedUrl, soundcloudOEmbedUrl } from './core.js';

const SC_WIDGET_API = 'https://w.soundcloud.com/player/api.js';
let widgetApiPromise = null;

function loadWidgetApi() {
  if (typeof window !== 'undefined' && window.SC && window.SC.Widget) return Promise.resolve(window.SC);
  if (widgetApiPromise) return widgetApiPromise;
  widgetApiPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SC_WIDGET_API;
    script.async = true;
    script.onload = () => {
      if (window.SC && window.SC.Widget) resolve(window.SC);
      else reject(new Error('widget_api_missing'));
    };
    script.onerror = () => {
      widgetApiPromise = null;
      reject(new Error('widget_api_failed'));
    };
    document.head.appendChild(script);
  });
  return widgetApiPromise;
}

export async function fetchSoundCloudMeta(url) {
  try {
    const res = await fetch(soundcloudOEmbedUrl(url));
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: data.title || '',
      author: data.author_name || '',
      thumbnail: typeof data.thumbnail_url === 'string' ? data.thumbnail_url : '',
    };
  } catch {
    return null;
  }
}

export class SoundCloudWidgetController {
  constructor({ frame, metaEl, toggleBtn, onPlay, onState }) {
    this.frame = frame;
    this.metaEl = metaEl;
    this.toggleBtn = toggleBtn;
    this.onPlay = onPlay || (() => {});
    this.onState = onState || (() => {});
    this.url = '';
    this.widget = null;
    this.state = 'idle'; // idle | loading | ready | playing | paused | error
    this._listenersBound = false;
  }

  async mount(url) {
    if (!isValidSoundCloudUrl(url)) {
      this.state = 'error';
      this.onState('invalid');
      return false;
    }
    this.url = url.trim();
    this.state = 'loading';
    this.onState('loading');

    const iframe = this.frame;
    iframe.setAttribute('allow', 'autoplay; encrypted-media; fullscreen');
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('frameborder', '0');
    iframe.title = 'مشغل ساوند كلاود';
    iframe.src = soundcloudEmbedUrl(this.url);
    this.widget = null;
    this._bindWidget();
    return true;
  }

  async _bindWidget() {
    const launched = this.url;
    let SC;
    try {
      SC = await loadWidgetApi();
    } catch {
      // The iframe still works with its native controls even without the JS API.
      if (this.url === launched) {
        this.state = 'ready';
        this.onState('ready');
      }
      return;
    }
    if (this.url !== launched || !SC || !SC.Widget) return;

    const bind = () => {
      if (this.url !== launched) return;
      try {
        const widget = SC.Widget(this.frame);
        this.widget = widget;
        widget.bind(SC.Widget.Events.READY, () => {
          if (this.url !== launched) return;
          if (this.state === 'loading') {
            this.state = 'paused';
            this.onState('ready');
          }
        });
        widget.bind(SC.Widget.Events.PLAY, () => {
          if (this.url !== launched) return;
          this.state = 'playing';
          this.onPlay();
          this.onState('playing');
        });
        widget.bind(SC.Widget.Events.PAUSE, () => {
          if (this.url !== launched) return;
          this.state = 'paused';
          this.onState('paused');
        });
        widget.bind(SC.Widget.Events.FINISH, () => {
          if (this.url !== launched) return;
          this.state = 'paused';
          this.onState('paused');
        });
        widget.bind(SC.Widget.Events.ERROR, () => {
          if (this.url !== launched) return;
          this.state = 'error';
          this.onState('error');
        });
      } catch {
        if (this.url === launched) {
          this.state = 'ready';
          this.onState('ready');
        }
      }
    };

    if (this.frame.contentWindow && SC.Widget.Events && SC.Widget.Events.READY) {
      bind();
    } else {
      this.frame.addEventListener('load', bind, { once: true });
    }
  }

  toggle() {
    if (!this.widget) return false;
    try {
      this.widget.toggle();
      return true;
    } catch {
      return false;
    }
  }

  pause() {
    if (this.widget) {
      try {
        this.widget.pause();
      } catch {
        /* noop */
      }
    }
  }
}
