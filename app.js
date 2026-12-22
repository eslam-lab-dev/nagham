// app.js — SHO-fy UI. Sources: YouTube (audio only) + SoundCloud + قرآن وأناشيد وخطب + إذاعة القرآن الكريم من القاهرة.

import {
  artworkUrl,
  artworkSrcset,
  formatDuration,
  formatCount,
  greetingForHour,
  isValidSoundCloudUrl,
  Debouncer,
} from './js/core.js';
import { SOURCE_LABELS, parseYouTubeUrl } from './js/catalog.js';
import * as soundcloudApi from './js/soundcloud-api.js';
import * as artists from './js/artists.js';
import { prefetchYouTubeAudioStream } from './js/youtube-stream.js';
import { store } from './js/store.js';
import { Player } from './js/player.js';
import { SoundCloudWidgetController, fetchSoundCloudMeta } from './js/soundcloud.js';
import { preloadYouTubeApi } from './js/youtube.js';
import * as youtubeSearch from './js/youtube-search.js';
import { icons } from './js/icons.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const TABS = ['home', 'search', 'library'];
const HOME_CACHE_KEY = 'nagham:home:v4';
const SETTINGS_KEY = 'nagham:settings:v1';
const SEARCH_SOURCE_KEY = 'nagham:search_source';
const SC_HOME_QUERY = 'عمرو دياب';
const THEMES = [
  ['glass', 'SHO-fy الزجاجي'],
  ['spotify', 'سبوتيفاي'],
  ['anghami', 'أنغامي'],
  ['midnight', 'أزرق ليلي'],
];
const QUALITIES = [
  ['data', 'موفر ~96'],
  ['balanced', 'متوازن ~128'],
  ['high', 'عالي ~160'],
];
const QURAN_RADIO = {
  id: 'quran-radio-cairo',
  title: 'إذاعة القرآن الكريم من القاهرة',
  artist: 'بث مباشر',
  source: 'radio',
  streamUrl: 'https://stream.radiojar.com/8s5u5tpdtwzuv',
  isLive: true,
  streamable: true,
  artwork: null,
};
const QURAN_CATEGORIES = [
  { id: 'quran', title: 'قرآن كريم', sub: 'تلاوات خاشعة', query: 'قرآن كريم تلاوة' },
  { id: 'anasheed', title: 'أناشيد', sub: 'أناشيد إسلامية', query: 'أناشيد إسلامية' },
  { id: 'khutba', title: 'خطب', sub: 'خطب الجمعة', query: 'خطب الجمعة' },
];
const BROWSE = [
  { label: 'طرب', q: 'طرب' },
  { label: 'راب', q: 'rap' },
  { label: 'مهرجانات', q: 'مهرجانات' },
  { label: 'قرآن', q: 'قرآن كريم' },
  { label: 'أناشيد', q: 'أناشيد إسلامية' },
  { label: 'خطب', q: 'خطب الجمعة' },
];

function loadSearchSource() {
  try {
    const v = localStorage.getItem(SEARCH_SOURCE_KEY);
    if (v === 'soundcloud' || v === 'youtube' || v === 'all') return v;
  } catch {
    /* storage blocked */
  }
  return 'all';
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return {
      theme: raw && THEMES.some((t) => t[0] === raw.theme) ? raw.theme : 'glass',
      quality: raw && QUALITIES.some((q) => q[0] === raw.quality) ? raw.quality : 'balanced',
    };
  } catch {
    return { theme: 'glass', quality: 'balanced' };
  }
}
const settings = loadSettings();

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage blocked */
  }
}

const state = {
  tab: 'home',
  page: null,
  home: { status: 'idle', sc: [], cacheAt: 0, sessionLoaded: false },
  favArtists: artists.loadArtistPrefs(),
  artistArt: {},
  artistSongs: new Map(),
  likedSongs: { status: 'idle', tracks: [], key: '' },
  search: { query: '', results: null, source: loadSearchSource() },
  sc: { status: 'idle' },
  yt: { status: 'idle' },
  seeking: false,
  toastTimer: null,
};

const listRegistry = new Map();
const playlistRegistry = new Map();
let listCounter = 0;
let player = null;
let scController = null;
let homePromise = null;
let searchSeq = 0;
let debouncer = null;
let artFetching = false;
let likedSongsPromise = null;

/* ---------- helpers ---------- */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeUrl(value) {
  const s = String(value || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function registerList(tracks, prefix = 'list') {
  const key = `${prefix}-${++listCounter}`;
  listRegistry.set(key, tracks);
  return key;
}

function artHtml(artwork, alt = '', size = '480x480') {
  const src = safeUrl(artworkUrl(artwork, size));
  if (!src) return `<div class="art art-ph">${icons.note}</div>`;
  const srcset = artworkSrcset(artwork);
  return `<img class="art" src="${esc(src)}"${srcset ? ` srcset="${esc(srcset)}" sizes="180px"` : ''} alt="${esc(alt)}" loading="lazy" decoding="async" data-art-fallback="1">`;
}

function setArt(el, artwork, alt = '', size = '1000x1000') {
  if (!el) return;
  const src = safeUrl(artworkUrl(artwork, size));
  if (!src) {
    el.innerHTML = `<div class="art art-ph">${icons.note}</div>`;
    return;
  }
  el.innerHTML = `<img class="art" src="${esc(src)}" alt="${esc(alt)}" decoding="async" data-art-fallback="1">`;
}

function showToast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}

function sourceBadge(source) {
  const label = SOURCE_LABELS[source];
  return label ? `<span class="src-badge src-${esc(source)}">${esc(label)}</span>` : '';
}

function trackRowHtml(t, listKey, i) {
  const liked = store.isLiked(t.id);
  const disabled = t.streamable === false;
  const active = player && player.current && player.current.id === t.id;
  const bits = [];
  if (t.artist) bits.push(esc(t.artist));
  if (t.plays && !t.isLive) bits.push(`${formatCount(t.plays)} تشغيل`);
  const sub = `${bits.join(' · ')}${sourceBadge(t.source)}`;
  const dur = disabled ? 'غير متاح' : t.isLive ? '<span class="live-badge">بث مباشر</span>' : formatDuration(t.duration);
  return `<div class="trow${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}" data-track-id="${esc(t.id)}">
    <button class="trow-main" type="button" data-action="track" data-list="${esc(listKey)}" data-index="${i}" ${disabled ? 'disabled' : ''} aria-label="تشغيل ${esc(t.title)} — ${esc(t.artist)}">
      <span class="trow-art-wrap">${artHtml(t.artwork, t.title)}<span class="trow-eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
      <span class="trow-text"><span class="trow-title">${esc(t.title)}</span><span class="trow-artist">${sub}</span></span>
    </button>
    <button class="trow-like${liked ? ' active' : ''}" type="button" data-action="like" data-id="${esc(t.id)}" aria-label="${liked ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}" aria-pressed="${liked}">${liked ? icons.heartFill : icons.heart}</button>
    <span class="trow-dur">${dur}</span>
  </div>`;
}

function trackListHtml(tracks, listKey) {
  if (!tracks.length) return '';
  return `<div class="tlist">${tracks.map((t, i) => trackRowHtml(t, listKey, i)).join('')}</div>`;
}

function playlistCardHtml(pl) {
  playlistRegistry.set(pl.id, pl);
  const count = Array.isArray(pl.tracks) ? pl.tracks.length : Number(pl.trackCount) || 0;
  return `<button class="pcard" type="button" data-action="playlist" data-id="${esc(pl.id)}" aria-label="فتح قائمة ${esc(pl.name)}">
    <span class="pcard-art">${artHtml(pl.artwork, pl.name)}${count ? `<span class="pcard-count">${count} أغنية</span>` : ''}</span>
    <span class="pcard-name">${esc(pl.name)}</span>
    <span class="pcard-sub">${esc(pl.owner || 'قائمة خاصة')}</span>
  </button>`;
}

function trackSkeletons(n = 5) {
  return `<div class="tlist">${Array.from({ length: n }, () => `<div class="skel-row"><div class="skel skel-art"></div><div class="skel-lines"><div class="skel skel-line" style="width:${45 + Math.round(Math.random() * 35)}%"></div><div class="skel skel-line short"></div></div></div>`).join('')}</div>`;
}

function cardSkeletons(n = 4) {
  return `<div class="skel-cards">${Array.from({ length: n }, () => `<div class="skel-card"><div class="skel skel-cover"></div><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>`).join('')}</div>`;
}

/* ---------- home ---------- */

function isFavArtist(id) {
  return (state.favArtists.liked || []).includes(id);
}

function heroHtml() {
  const likedCount = store.likedTracks().length;
  return `<section class="hero">
    <p class="hello">${esc(greetingForHour(new Date().getHours()))} 👋</p>
    <h1>إيه اللي <span>نفسك تسمعه</span> النهارده؟</h1>
    <div class="quick-row">
      <button class="quick-card" type="button" data-action="play-liked">
        <span class="q-ic">${icons.heartFill}</span>
        <span class="q-text"><span class="q-title">المفضلة</span><span class="q-sub">${likedCount ? `${likedCount} أغنية` : 'لسه فاضية'}</span></span>
      </button>
      <button class="quick-card" type="button" data-action="quran-radio">
        <span class="q-ic">${icons.spark}</span>
        <span class="q-text"><span class="q-title">إذاعة القرآن الكريم</span><span class="q-sub">بث مباشر من القاهرة</span></span>
      </button>
    </div>
  </section>`;
}

function favArtistCardHtml(a) {
  const art = state.artistArt[a.name] || '';
  const liked = isFavArtist(a.id);
  return `<button class="favcard${liked ? ' is-liked' : ''}" type="button" data-action="fav-artist" data-id="${esc(a.id)}" aria-label="افتح صفحة ${esc(a.name)}">
    <span class="favcard-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" data-art-fallback="1">` : `<span class="art art-ph">${icons.note}</span>`}${liked ? `<span class="favcard-heart">${icons.heartFill}</span>` : ''}</span>
    <span class="favcard-name">${esc(a.name)}</span>
  </button>`;
}

function artistRowHtml() {
  const list = artists.FEATURED_ARTISTS.slice().sort((x, y) => {
    const lx = isFavArtist(x.id) ? 0 : (state.favArtists.disliked || []).includes(x.id) ? 2 : 1;
    const ly = isFavArtist(y.id) ? 0 : (state.favArtists.disliked || []).includes(y.id) ? 2 : 1;
    return lx - ly;
  });
  const likedCount = (state.favArtists.liked || []).length;
  return `<section class="section">
    <div class="section-head"><h2>الفنانون</h2>
      <button class="text-btn" type="button" data-action="open-onboard">${likedCount ? 'الفنانين اللي بتحبهم' : 'اختار فنانين'} </button>
    </div>
    <div class="hscroll">${list.map(favArtistCardHtml).join('')}</div>
  </section>`;
}

function likedRowHtml() {
  const tracks = state.likedSongs.tracks || [];
  if (!tracks.length) {
    if (state.likedSongs.status === 'loading' && (state.favArtists.liked || []).length) {
      return `<section class="section"><div class="section-head"><h2>لك</h2><span class="section-sub">بنجهّز أغانيك…</span></div>${trackSkeletons(3)}</section>`;
    }
    return '';
  }
  const top = tracks.slice(0, 8);
  const key = registerList(top, 'home-liked-artists');
  return `<section class="section">
    <div class="section-head"><h2>لك</h2><span class="section-sub">أغاني الفنانين اللي بتحبهم</span></div>
    ${trackListHtml(top, key)}
  </section>`;
}

function quranCardHtml(c) {
  return `<button class="qcard" type="button" data-action="quran-cat" data-id="${esc(c.id)}" aria-label="فتح ${esc(c.title)}">
    <span class="qcard-ic">${c.id === 'quran' ? icons.note : c.id === 'anasheed' ? icons.spark : icons.library}</span>
    <span class="qcard-text"><span class="qcard-title">${esc(c.title)}</span><span class="qcard-sub">${esc(c.sub)}</span></span>
  </button>`;
}

function quranSectionHtml() {
  return `<section class="section quran-section">
    <div class="section-head"><h2>قرآن وأناشيد وخطب</h2></div>
    <div class="qgrid">${QURAN_CATEGORIES.map(quranCardHtml).join('')}</div>
    <div class="qradio">${trackRowHtml(QURAN_RADIO, registerList([QURAN_RADIO], 'quran-radio'), 0)}</div>
  </section>`;
}

function soundCloudHomeHtml() {
  const sc = state.home.sc || [];
  if (!sc.length) return '';
  const key = registerList(sc, 'home-sc');
  return `<section class="section">
    <div class="section-head"><h2>ساوند كلاود</h2><span class="section-sub">أغاني كاملة</span></div>
    ${trackListHtml(sc.slice(0, 12), key)}
  </section>`;
}

function renderHome() {
  const root = $('#view-home');
  if (!root) return;
  root.innerHTML = [
    heroHtml(),
    likedRowHtml(),
    artistRowHtml(),
    quranSectionHtml(),
    soundCloudHomeHtml(),
  ].join('');
}

function readHomeCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || 'null');
    if (!raw || !Array.isArray(raw.sc)) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeHomeCache() {
  try {
    localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({ at: Date.now(), sc: (state.home.sc || []).slice(0, 12) }));
  } catch {
    /* storage blocked */
  }
}

const artAttempted = new Set();
let artRenderTimer = null;
let artPaused = false;

function scheduleHomeRender() {
  if (artRenderTimer) return;
  artRenderTimer = setTimeout(() => {
    artRenderTimer = null;
    try {
      if (state.tab === 'home' && !state.page) renderHome();
    } catch {
      /* never break the page for a thumbnail */
    }
  }, 500);
}

// Fill in a loaded artist photo in place (no full re-render, no re-fetch).
function updateArtistArtInDom(a) {
  const url = state.artistArt[a.name];
  if (!url || !a || !a.id) return;
  try {
    const img = `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-art-fallback="1">`;
    const obPh = document.querySelector(`.ob-card[data-id="${a.id}"] .ob-art .art-ph`);
    if (obPh) obPh.outerHTML = img;
    const favPh = document.querySelector(`.favcard[data-id="${a.id}"] .favcard-art .art-ph`);
    if (favPh) favPh.outerHTML = img;
  } catch {
    /* ignore */
  }
}

// Load artist photos once per artist, one at a time. Never re-enters, never re-renders
// the onboarding grid: each photo is swapped in where it already sits.
async function loadArtistArtworks(force = false) {
  if (artFetching) return;
  artFetching = true;
  try {
    const queue = artists.FEATURED_ARTISTS.filter(
      (a) => a && a.id && !state.artistArt[a.name] && (force || !artAttempted.has(a.id)),
    );
    if (!queue.length) {
      artFetching = false;
      return;
    }
    while (queue.length && !artPaused) {
      const a = queue.shift();
      artAttempted.add(a.id);
      try {
        const url = await artists.artistArtwork(a.query || a.name, { force });
        if (url) {
          state.artistArt[a.name] = url;
          updateArtistArtInDom(a);
          scheduleHomeRender();
        }
      } catch {
        /* skip this artist */
      }
      await new Promise((r) => setTimeout(r, 30));
    }
  } catch {
    /* ignore */
  }
  artFetching = false;
}

// Load a small «لك» row: strictly one liked artist at a time, stop after 8 tracks.
// Everything else loads lazily when the user opens that artist.
async function loadLikedArtistSongs(force = false) {
  const likedIds = (state.favArtists.liked || []).slice();
  const liked = likedIds.map((id) => artists.artistById(id)).filter(Boolean);
  if (!liked.length) {
    state.likedSongs = { status: 'idle', tracks: [], key: '' };
    return;
  }
  const key = likedIds.join(',');
  if (!force && state.likedSongs.key === key && state.likedSongs.tracks && state.likedSongs.tracks.length) return;
  if (likedSongsPromise && !force) return likedSongsPromise;
  state.likedSongs = { status: 'loading', tracks: [], key };
  if (state.tab === 'home' && !state.page) renderHome();
  likedSongsPromise = (async () => {
    const seen = new Set();
    const out = [];
    try {
      for (const a of liked) {
        if (out.length >= 8) break;
        try {
          const tracks = await artists.fetchArtistSongs(a, { limit: 8 });
          if (Array.isArray(tracks)) {
            for (const t of tracks) {
              if (!t || !t.id || seen.has(t.id)) continue;
              seen.add(t.id);
              out.push(t);
              if (out.length >= 8) break;
            }
          }
        } catch {
          /* skip this artist */
        }
        await new Promise((r) => setTimeout(r, 30));
      }
    } catch {
      /* ignore */
    }
    state.likedSongs = { status: 'ready', tracks: out.slice(0, 8), key };
    if (state.tab === 'home' && !state.page) renderHome();
  })();
  try {
    await likedSongsPromise;
  } finally {
    likedSongsPromise = null;
  }
}

async function fetchSoundCloudHome() {
  try {
    const sc = await soundcloudApi.searchSoundCloud(SC_HOME_QUERY, 12);
    if (Array.isArray(sc) && sc.length) {
      state.home.sc = sc;
      writeHomeCache();
      if (state.tab === 'home' && !state.page) renderHome();
    }
  } catch {
    /* SoundCloud relay may be down: home still works */
  }
}

async function loadHome(force = false) {
  const h = state.home;
  if (force) homePromise = null;
  if (homePromise) return homePromise;
  if (!force && h.sessionLoaded && h.status === 'ready') return;
  if (!force && !h.sessionLoaded) {
    const cached = readHomeCache();
    if (cached) {
      h.sc = cached.sc;
      h.cacheAt = Number(cached.at) || 0;
    }
  }
  h.status = 'ready';
  h.sessionLoaded = true;
  if (state.tab === 'home' && !state.page) renderHome();
  homePromise = (async () => {
    // SoundCloud home row and the liked row may both run; keep photo loading off until
    // the first-liked-artist songs are done so iOS never juggles many requests at once.
    await Promise.allSettled([fetchSoundCloudHome(), loadLikedArtistSongs(force)]);
    try {
      if (!artPaused) loadArtistArtworks(force);
    } catch {
      /* ignore */
    }
  })();
  try {
    await homePromise;
  } finally {
    homePromise = null;
  }
}

/* ---------- search ---------- */

function renderSearchIdle() {
  const body = $('#searchBody');
  if (!body) return;
  const recent = store.recentSearches();
  body.innerHTML = `<div class="search-idle">
    <button class="arabic-banner glass-panel" type="button" data-action="quran-cat" data-id="quran">
      <span class="ab-ic">${icons.spark}</span>
      <span class="ab-text"><span class="ab-title">قرآن وأناشيد وخطب</span><span class="ab-sub">قرآن كريم · أناشيد · خطب · إذاعة القرآن الكريم</span></span>
      <span class="ab-go">افتح</span>
    </button>
    ${recent.length ? `<div class="label-row"><h3>آخر عمليات البحث</h3><button class="text-btn" type="button" data-action="clear-recent">مسح الكل</button></div>
      <div class="chips">${recent.map((q) => `<button class="chip" type="button" data-action="search-term" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : ''}
    <div class="label-row"${recent.length ? ' style="margin-top:24px"' : ''}><h3>اكتشف</h3></div>
    <div class="browse-grid">
      ${BROWSE.map((b, i) => `<button class="browse-tile t${(i % 6) + 1}" type="button" data-action="search-term" data-q="${esc(b.q)}">${esc(b.label)}</button>`).join('')}
    </div>
  </div>`;
}

function renderSearchLoading() {
  const body = $('#searchBody');
  if (!body) return;
  body.innerHTML = `<section class="results-block"><div class="section-head"><h2>بيدوّر…</h2></div>${trackSkeletons(5)}</section>`;
}

function searchSegHtml() {
  const opts = [
    ['all', 'الكل'],
    ['soundcloud', 'ساوند كلاود'],
    ['youtube', 'يوتيوب'],
  ];
  return `<div class="seg" role="group" aria-label="مصدر البحث">${opts
    .map(
      ([id, label]) =>
        `<button class="seg-btn${state.search.source === id ? ' is-on' : ''}" type="button" data-action="search-source" data-source="${id}" aria-pressed="${state.search.source === id}">${label}</button>`,
    )
    .join('')}</div>`;
}

function renderSearchResults() {
  const r = state.search.results;
  const body = $('#searchBody');
  if (!body || !r) return;
  const seg = searchSegHtml();
  const source = state.search.source || 'all';
  const loading = r.loading || {};
  const scTracks = r.scTracks || [];
  const ytItems = r.youtube || [];

  if (source === 'soundcloud' || source === 'youtube') {
    const list = source === 'soundcloud' ? scTracks : ytItems;
    const title = source === 'soundcloud' ? 'ساوند كلاود' : 'يوتيوب';
    if (!list.length) {
      if (loading[source === 'soundcloud' ? 'sc' : 'youtube']) {
        body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>${title}</h2><span class="section-sub">بيدوّر…</span></div>${trackSkeletons(4)}</section>`;
      } else {
        body.innerHTML = `${seg}<div class="state-card glass-panel"><div class="empty-ic">${icons.search}</div><h3>مفيش نتايج على ${title} لـ «${esc(r.query)}»</h3><p>جرّب «الكل» أو كلمة تانية</p></div>`;
      }
      return;
    }
    const key = registerList(list, 'search-' + source);
    body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>${title}</h2><span class="section-sub">${list.length} نتيجة</span></div>${trackListHtml(list, key)}</section>`;
    return;
  }

  const total = scTracks.length + ytItems.length;
  if (!total) {
    if (loading.sc || loading.youtube) {
      const waits = [];
      if (loading.youtube) waits.push('بيدوّر في يوتيوب…');
      if (loading.sc) waits.push('بيدوّر في ساوند كلاود…');
      body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>بيدوّر…</h2></div>${trackSkeletons(4)}<p class="sc-search-hint">${esc(waits.join(' · '))}</p></section>`;
      return;
    }
    if (!r.anyOk) {
      renderSearchError();
      return;
    }
    body.innerHTML = `${seg}<div class="state-card glass-panel"><div class="empty-ic">${icons.search}</div><h3>مفيش نتايج لـ «${esc(r.query)}»</h3><p>جرّب كلمة تانية أو اسم فنان</p></div>`;
    return;
  }

  const parts = [];
  if (ytItems.length) {
    const key = registerList(ytItems, 'search-youtube');
    parts.push(`<section class="results-block"><div class="section-head"><h2>يوتيوب</h2><span class="section-sub">${ytItems.length} نتيجة</span></div>${trackListHtml(ytItems, key)}</section>`);
  } else if (loading.youtube) {
    parts.push(`<p class="sc-search-hint">بيدوّر في يوتيوب…</p>`);
  }
  if (scTracks.length) {
    const key = registerList(scTracks, 'search-sc');
    parts.push(`<section class="results-block"><div class="section-head"><h2>ساوند كلاود</h2><span class="section-sub">${scTracks.length} نتيجة</span></div>${trackListHtml(scTracks, key)}</section>`);
  } else if (loading.sc) {
    parts.push(`<p class="sc-search-hint">بيدوّر في ساوند كلاود…</p>`);
  }
  body.innerHTML = `${seg}${parts.join('')}`;
}

function renderSearchError() {
  const body = $('#searchBody');
  if (!body) return;
  body.innerHTML = `<div class="state-card glass-panel"><div class="empty-ic">${icons.retry}</div><h3>تعذّر البحث دلوقتي</h3><p>تأكد من الاتصال وجرّب تاني</p><button class="btn-primary" type="button" data-action="retry-search">${icons.retry} حاول تاني</button></div>`;
}

async function runSearch(query) {
  const q = String(query || '').trim();
  state.search.query = q;
  if (!q) {
    state.search.results = null;
    renderSearchIdle();
    return;
  }
  const seq = ++searchSeq;
  renderSearchLoading();
  const r = { query: q, scTracks: [], youtube: [], loading: { sc: true, youtube: true }, anyOk: false };
  state.search.results = r;
  const live = () => seq === searchSeq && state.search.query === q;
  const paint = () => {
    if (live()) renderSearchResults();
  };
  const source = (key, promise, apply) => {
    promise
      .then((val) => {
        if (!live()) return;
        apply(val || []);
        r.loading[key] = false;
        r.anyOk = true;
        paint();
      })
      .catch(() => {
        if (!live()) return;
        r.loading[key] = false;
        paint();
      });
  };

  source('youtube', youtubeSearch.searchYouTube(q, 12, { deadlineMs: 7000 }), (v) => {
    r.youtube = v;
    const first = v.find((t) => t && t.youtube && t.youtube.videoId);
    if (first) prefetchYouTubeAudioStream(first.youtube.videoId, { quality: 'data' });
  });
  source('sc', soundcloudApi.searchSoundCloud(q, 12), (v) => {
    r.scTracks = v;
  });
}

function onSearchInput(value) {
  const q = value.trim();
  state.search.query = q;
  const clearBtn = $('#searchClear');
  if (clearBtn) clearBtn.hidden = !value;
  if (!q) {
    debouncer.cancel();
    searchSeq += 1;
    state.search.results = null;
    renderSearchIdle();
    return;
  }
  debouncer.schedule(() => {
    runSearch(q);
  });
}

function submitSearchTerm(term) {
  const q = String(term || '').trim();
  if (!q) return;
  const input = $('#searchInput');
  if (input) input.value = q;
  const clearBtn = $('#searchClear');
  if (clearBtn) clearBtn.hidden = false;
  debouncer.cancel();
  store.addRecentSearch(q);
  runSearch(q);
}

/* ---------- library ---------- */

function renderLibrary() {
  const root = $('#view-library');
  if (!root) return;
  const liked = store.likedTracks();
  const playlists = store.playlists();
  const likedKey = registerList(liked, 'liked');
  const parts = [
    `<div class="lib-head"><h1>مكتبتك</h1><p>${liked.length ? `${liked.length} أغنية مفضلة` : 'المفضلة والقوائم بتاعتك'}</p></div>`,
    `<div class="lib-tools">
      <button class="btn-primary" type="button" data-action="play-liked" ${liked.length ? '' : 'disabled'}>${icons.play} تشغيل المفضلة</button>
      <button class="btn-glass" type="button" data-action="new-playlist">${icons.plus} قائمة جديدة</button>
    </div>`,
  ];
  parts.push(`<section class="section">
    <div class="section-head"><h2>المفضلة</h2><span class="section-sub">${liked.length} أغنية</span></div>
    ${liked.length
      ? trackListHtml(liked, likedKey)
      : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.heart}</div><h3>لسه مفيش أغاني مفضلة</h3><p>اضغط على القلب جنب أي أغنية وهتلاقيها هنا.</p><button class="btn-primary" type="button" data-action="tab" data-tab="home">اكتشف أغاني</button></div>`}
  </section>`);
  const cards = playlists.map((pl) => playlistCardHtml({ ...pl, owner: 'قائمة خاصة' })).join('');
  parts.push(`<section class="section">
    <div class="section-head"><h2>قوائمك</h2><span class="section-sub">${playlists.length} قائمة</span></div>
    ${playlists.length
      ? `<div class="hscroll">${cards}
          <button class="pcard" type="button" data-action="new-playlist" aria-label="إنشاء قائمة جديدة">
            <span class="pcard-art art-ph">${icons.plus}</span>
            <span class="pcard-name">قائمة جديدة</span>
            <span class="pcard-sub">اجمع أغانيك</span>
          </button>
        </div>`
      : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.listPlus}</div><h3>اعمل أول قائمة ليك</h3><p>اجمع الأغاني اللي بتحبها في قوائم خاصة بيك.</p><button class="btn-primary" type="button" data-action="new-playlist">${icons.plus} قائمة جديدة</button></div>`}
  </section>`);
  root.innerHTML = parts.join('');
}

/* ---------- onboarding + pages ---------- */

function updateTopbar() {
  const isPage = !!state.page;
  $('#brand').hidden = isPage;
  $('#backBtn').hidden = !isPage;
  $('#topbarTitle').hidden = !isPage;
  if (!isPage) $('#topbarTitle').textContent = '';
}

function hideAllViews() {
  $$('.view').forEach((v) => {
    v.hidden = true;
  });
}

function renderPageLoading(title) {
  $('#topbarTitle').textContent = title || '';
  $('#view-page').innerHTML = `
    <div class="page-hero">
      <div class="skel" style="width:190px;height:190px;border-radius:26px;margin:0 auto"></div>
      <div class="skel" style="height:22px;width:60%;margin:16px auto 0"></div>
      <div class="skel" style="height:12px;width:38%;margin:10px auto 0"></div>
      <div class="skel" style="height:46px;width:150px;border-radius:15px;margin:14px auto 0"></div>
    </div>
    <section class="section">${trackSkeletons(6)}</section>`;
}

function renderPageError(title) {
  $('#view-page').innerHTML = `<div class="state-card glass-panel">
    <div class="empty-ic">${icons.retry}</div>
    <h3>${esc(title)}</h3>
    <p>تأكد من الاتصال بالإنترنت وجرّب تاني</p>
    <button class="btn-primary" type="button" data-action="retry-page">${icons.retry} حاول تاني</button>
  </div>`;
}

function showArtistOnboarding() {
  const el = $('#artistOnboard');
  if (!el) return;
  const prefs = state.favArtists;
  const cards = artists.FEATURED_ARTISTS.map((a) => {
    const art = state.artistArt[a.name] || '';
    const liked = (prefs.liked || []).includes(a.id);
    return `<div class="ob-card${liked ? ' is-liked' : ''}" data-id="${esc(a.id)}">
      <button class="ob-art" type="button" data-action="onboard-like" data-id="${esc(a.id)}" aria-label="بحب ${esc(a.name)}" aria-pressed="${liked}">
        ${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" data-art-fallback="1">` : `<span class="art art-ph">${icons.note}</span>`}
        <span class="ob-check">${liked ? icons.heartFill : icons.plus}</span>
      </button>
      <span class="ob-name">${esc(a.name)}</span>
    </div>`;
  }).join('');
  el.innerHTML = `<div class="ob-sheet glass-panel">
    <div class="ob-head">
      <h2>الفنانين دول بتحبهم ولا لأ؟</h2>
      <p>دوس على اللي بتحبهم، وهنعرض أغانيهم أول ما تفتح SHO-fy</p>
    </div>
    <div class="ob-grid">${cards}</div>
    <div class="ob-foot">
      <button class="btn-primary" type="button" data-action="onboard-done">${(prefs.liked || []).length ? 'يلا نبدأ' : 'تخطي'}</button>
    </div>
  </div>`;
  el.hidden = false;
  // Photos load once in the background and are swapped in place; nothing re-renders the grid.
  if (!artFetching && !artPaused) loadArtistArtworks();
}

function toggleOnboardLike(id) {
  const prefs = state.favArtists;
  const liked = new Set(prefs.liked || []);
  const on = !liked.has(id);
  if (on) liked.add(id);
  else liked.delete(id);
  prefs.liked = Array.from(liked);
  prefs.disliked = (prefs.disliked || []).filter((x) => x !== id);
  try {
    artists.saveArtistPrefs(prefs);
  } catch {
    /* storage blocked */
  }
  // Update only the tapped card and the button label: no grid re-render, no fetch.
  try {
    const card = document.querySelector(`.ob-card[data-id="${id}"]`);
    if (card) card.classList.toggle('is-liked', on);
    const btn = card ? card.querySelector('.ob-art') : null;
    if (btn) btn.setAttribute('aria-pressed', String(on));
    const check = card ? card.querySelector('.ob-check') : null;
    if (check) check.innerHTML = on ? icons.heartFill : icons.plus;
    const done = document.querySelector('#artistOnboard [data-action="onboard-done"]');
    if (done) done.textContent = prefs.liked.length ? 'يلا نبدأ' : 'تخطي';
  } catch {
    /* ignore */
  }
}

function toggleFavArtist(id) {
  const prefs = state.favArtists;
  const liked = new Set(prefs.liked || []);
  if (liked.has(id)) liked.delete(id);
  else liked.add(id);
  prefs.liked = Array.from(liked);
  prefs.disliked = (prefs.disliked || []).filter((x) => x !== id);
  artists.saveArtistPrefs(prefs);
  if (state.page && state.page.type === 'favartist' && state.page.id === id) {
    const a = artists.artistById(id);
    const tracks = (state.artistSongs.get('a:' + id) || []).slice();
    if (a) renderFavArtistPage(a, tracks);
  }
  loadLikedArtistSongs(true).catch(() => {});
  if (state.tab === 'home' && !state.page) renderHome();
}

function renderFavArtistPage(artist, tracks) {
  const root = $('#view-page');
  const key = registerList(tracks, 'favartist-' + artist.id);
  const art = state.artistArt[artist.name] || '';
  const liked = isFavArtist(artist.id);
  $('#topbarTitle').textContent = artist.name;
  root.innerHTML = `<div class="page-hero">
      <div class="page-cover round">${art ? `<img class="art" src="${esc(art)}" alt="${esc(artist.name)}" data-art-fallback="1">` : `<div class="art art-ph">${icons.note}</div>`}</div>
      <div class="page-info">
        <div class="page-kind">فنان</div>
        <h1>${esc(artist.name)}</h1>
        <div class="page-sub">${tracks.length} أغنية · من يوتيوب</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} شغّل الكل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
          <button class="btn-glass${liked ? ' is-on' : ''}" type="button" data-action="fav-like" data-id="${esc(artist.id)}" aria-pressed="${liked}">${liked ? icons.heartFill : icons.heart} ${liked ? 'بتحبه' : 'بحبه'}</button>
        </div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>أغانيه</h2><span class="section-sub">${tracks.length} أغنية</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>مفيش أغاني متاحة دلوقتي</h3><p>جرّب تاني بعد شوية.</p></div>`}
    </section>`;
}

async function openFavArtist(id, { push = true } = {}) {
  const artist = artists.artistById(id);
  if (!artist) return;
  state.page = { type: 'favartist', id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  const cached = state.artistSongs.get('a:' + id);
  if (cached && cached.length) {
    renderFavArtistPage(artist, cached);
    window.scrollTo({ top: 0 });
    return;
  }
  renderPageLoading(artist.name);
  window.scrollTo({ top: 0 });
  try {
    const [tracks, art] = await Promise.all([
      artists.fetchArtistSongs(artist, { limit: 8 }).catch(() => []),
      artists.artistArtwork(artist.query || artist.name).catch(() => state.artistArt[artist.name] || ''),
    ]);
    if (!state.page || state.page.type !== 'favartist' || state.page.id !== id) return;
    if (art) state.artistArt[artist.name] = art;
    state.artistSongs.set('a:' + id, tracks);
    renderFavArtistPage(artist, tracks);
  } catch {
    if (!state.page || state.page.type !== 'favartist' || state.page.id !== id) return;
    renderPageError('تعذّر تحميل الفنان');
  }
}

function renderQuranPage(cat, tracks) {
  const root = $('#view-page');
  const key = registerList(tracks, 'quran-' + cat.id);
  $('#topbarTitle').textContent = cat.title;
  root.innerHTML = `<div class="page-hero quran-hero">
      <div class="page-cover round quran-cover">${icons.spark}</div>
      <div class="page-info">
        <div class="page-kind">قرآن وأناشيد وخطب</div>
        <h1>${esc(cat.title)}</h1>
        <div class="page-sub">${esc(cat.sub)} · ${tracks.length} نتيجة</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} شغّل الكل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
        </div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>${esc(cat.title)}</h2><span class="section-sub">${tracks.length} نتيجة</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>مفيش نتايج متاحة دلوقتي</h3><p>جرّب تاني بعد شوية.</p></div>`}
    </section>`;
}

async function openQuranCat(id, { push = true } = {}) {
  const cat = QURAN_CATEGORIES.find((c) => c.id === id) || QURAN_CATEGORIES[0];
  state.page = { type: 'quran', id: cat.id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  const cacheKey = 'q:' + cat.id;
  const cached = state.artistSongs.get(cacheKey);
  if (cached && cached.length && Date.now() - (state.artistSongs.get(cacheKey + ':at') || 0) < 6 * 3600 * 1000) {
    renderQuranPage(cat, cached);
    window.scrollTo({ top: 0 });
    return;
  }
  renderPageLoading(cat.title);
  window.scrollTo({ top: 0 });
  try {
    const tracks = await youtubeSearch.searchYouTube(cat.query, 10, {
      invidious: youtubeSearch.INVIDIOUS_INSTANCES.slice(0, 2),
      piped: [],
      proxies: [],
      deadlineMs: 5000,
      timeoutMs: 2500,
    });
    if (!state.page || state.page.type !== 'quran' || state.page.id !== cat.id) return;
    state.artistSongs.set(cacheKey, tracks);
    state.artistSongs.set(cacheKey + ':at', Date.now());
    renderQuranPage(cat, tracks);
  } catch {
    if (!state.page || state.page.type !== 'quran' || state.page.id !== cat.id) return;
    renderPageError('تعذّر التحميل');
  }
}

function renderPlaylistPage(pl, { local = false } = {}) {
  const root = $('#view-page');
  const tracks = Array.isArray(pl.tracks) ? pl.tracks : [];
  const key = registerList(tracks, 'playlist-' + pl.id);
  $('#topbarTitle').textContent = pl.name;
  root.innerHTML = `
    <div class="page-hero">
      <div class="page-cover">${artHtml(pl.artwork, pl.name, '1000x1000')}</div>
      <div class="page-info">
        <div class="page-kind">${local ? 'قائمة خاصة' : 'قائمة تشغيل'}</div>
        <h1>${esc(pl.name)}</h1>
        <div class="page-sub">${esc(pl.owner || 'من مكتبتك')} · ${tracks.length} أغنية</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} تشغيل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
          ${local ? `<button class="btn-glass" type="button" data-action="delete-playlist" data-id="${esc(pl.id)}">${icons.trash} حذف</button>` : ''}
        </div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>الأغاني</h2><span class="section-sub">${tracks.length} أغنية</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>القائمة فاضية</h3><p>شغّل أي أغنية واضغط «إضافة لقائمة» من المشغل.</p></div>`}
    </section>`;
}

async function openPlaylist(id, { push = true } = {}) {
  const local = store.getPlaylist(id);
  state.page = { type: 'playlist', id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  window.scrollTo({ top: 0 });
  if (local) {
    renderPlaylistPage({ ...local, artwork: local.artwork || (local.tracks[0] && local.tracks[0].artwork) }, { local: true });
    return;
  }
  const seed = playlistRegistry.get(id);
  renderPlaylistPage(seed || { id, name: 'قائمة', tracks: [] });
}

function retryPage() {
  if (!state.page) return;
  if (state.page.type === 'playlist') openPlaylist(state.page.id, { push: false });
  else if (state.page.type === 'favartist') openFavArtist(state.page.id, { push: false });
  else if (state.page.type === 'quran') openQuranCat(state.page.id, { push: false });
}

function openPageRef(page, { push = true } = {}) {
  if (!page || !page.type) return;
  if (page.type === 'playlist') openPlaylist(page.id, { push });
  else if (page.type === 'favartist') openFavArtist(page.id, { push });
  else if (page.type === 'quran') openQuranCat(page.id, { push });
}

function closePage() {
  history.back();
}

/* ---------- tabs ---------- */

function switchTab(tab, { push = true } = {}) {
  if (!TABS.includes(tab)) tab = 'home';
  state.page = null;
  state.tab = tab;
  hideAllViews();
  const view = $('#view-' + tab);
  if (view) {
    view.hidden = false;
    view.style.animation = 'none';
    void view.offsetWidth;
    view.style.animation = '';
  }
  $$('.tab').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
  updateTopbar();
  if (tab === 'home') {
    if (state.home.status === 'idle') loadHome();
    else renderHome();
  } else if (tab === 'search') {
    const input = $('#searchInput');
    if (input && !input.value.trim()) renderSearchIdle();
    else if (state.search.results) renderSearchResults();
  } else if (tab === 'library') {
    renderLibrary();
  }
  if (push) history.replaceState({ tab }, '');
  window.scrollTo({ top: 0 });
}

/* ---------- player UI ---------- */

function updatePlayButtons() {
  if (!player) return;
  const playing = player.playing;
  const ic = playing ? icons.pause : icons.play;
  const label = playing ? 'إيقاف' : 'تشغيل';
  const miniPlay = $('#miniPlay');
  if (miniPlay) {
    miniPlay.innerHTML = ic;
    miniPlay.setAttribute('aria-label', label);
  }
  const npPlay = $('#npPlay');
  if (npPlay) {
    npPlay.innerHTML = ic;
    npPlay.setAttribute('aria-label', label);
    npPlay.classList.toggle('buffering', !!player.isBuffering && !playing);
  }
  $('#app').classList.toggle('is-playing', playing);
}

function updateMiniProgress() {
  const el = $('#miniProgress');
  if (!el || !player) return;
  const dur = player.duration;
  const pct = dur > 0 ? Math.min(100, (player.currentTime / dur) * 100) : 0;
  el.style.width = `${pct}%`;
}

function updateScrub() {
  if (!player) return;
  const live = !!(player.current && player.current.isLive);
  const curEl = $('#curTime');
  const durEl = $('#durTime');
  const seek = $('#seek');
  if (live) {
    if (curEl) curEl.textContent = 'بث مباشر';
    if (durEl) durEl.textContent = '';
    if (seek) {
      seek.disabled = true;
      seek.value = '0';
    }
    updateMiniProgress();
    return;
  }
  if (seek) seek.disabled = false;
  const dur = player.duration;
  const cur = player.currentTime;
  const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
  if (curEl) curEl.textContent = formatDuration(cur);
  if (durEl) durEl.textContent = dur > 0 ? formatDuration(dur) : player.current ? formatDuration(player.current.duration) : '0:00';
  if (!state.seeking && seek) {
    seek.value = String(Math.round(pct * 10));
    seek.style.setProperty('--p', `${pct}%`);
  }
  updateMiniProgress();
}

function updateNpLike() {
  const btn = $('#npLike');
  if (!btn || !player) return;
  const liked = !!(player.current && store.isLiked(player.current.id));
  btn.classList.toggle('active', liked);
  btn.innerHTML = liked ? icons.heartFill : icons.heart;
  btn.setAttribute('aria-pressed', String(liked));
  btn.setAttribute('aria-label', liked ? 'إزالة من المفضلة' : 'إضافة للمفضلة');
}

function updateNpQueue() {
  if (!player) return;
  const q = player.queue;
  const sh = $('#shuffleBtn');
  if (sh) {
    sh.classList.toggle('active', !!q.shuffle);
    sh.setAttribute('aria-pressed', String(!!q.shuffle));
  }
  const rep = $('#repeatBtn');
  if (rep) {
    rep.classList.toggle('active', q.repeat !== 'off');
    rep.setAttribute('aria-label', q.repeat === 'one' ? 'تكرار الأغنية' : q.repeat === 'all' ? 'تكرار القائمة' : 'إيقاف التكرار');
    rep.setAttribute('aria-pressed', String(q.repeat !== 'off'));
  }
  const one = $('#repeatOne');
  if (one) one.hidden = q.repeat !== 'one';
}

function highlightActiveRows() {
  const id = player && player.current ? player.current.id : '';
  $$('.trow').forEach((row) => row.classList.toggle('is-active', !!id && row.dataset.trackId === id));
}

function updateNowPlaying(track) {
  if (!track) return;
  setArt($('#npArt'), track.artwork, track.title, '1000x1000');
  const bg = safeUrl(artworkUrl(track.artwork, '1000x1000'));
  $('#npBg').style.backgroundImage = bg ? `url("${bg.replace(/"/g, '%22')}")` : '';
  $('#npTitle').textContent = track.title;
  $('#npArtist').textContent = track.artist || '';
  document.title = `${track.title} — ${track.artist || ''} · SHO-fy`;
  updateNpLike();
  updateNpQueue();
  updateScrub();
  highlightActiveRows();
}

function updateMini() {
  const mini = $('#miniPlayer');
  if (!mini || !player) return;
  const t = player.current;
  if (!t) {
    mini.hidden = true;
    return;
  }
  mini.hidden = false;
  setArt($('#miniArt'), t.artwork, t.title, '480x480');
  $('#miniTitle').textContent = t.title;
  $('#miniArtist').textContent = t.artist || '';
  updatePlayButtons();
  updateMiniProgress();
}

function openNowPlaying() {
  if (!player || !player.current) return;
  const np = $('#nowPlaying');
  np.hidden = false;
  requestAnimationFrame(() => np.classList.add('is-open'));
  document.body.style.overflow = 'hidden';
}

function closeNowPlaying() {
  const np = $('#nowPlaying');
  if (np.hidden) return;
  np.classList.remove('is-open');
  document.body.style.overflow = '';
  setTimeout(() => {
    if (!np.classList.contains('is-open')) np.hidden = true;
  }, 400);
}

/* ---------- likes, playlists, share ---------- */

function findTrack(id) {
  if (player && player.current && player.current.id === id) return player.current;
  for (const list of listRegistry.values()) {
    const t = list.find((x) => x.id === id);
    if (t) return t;
  }
  const liked = store.likedTracks().find((x) => x.id === id);
  if (liked) return liked;
  for (const pl of store.playlists()) {
    const t = (pl.tracks || []).find((x) => x.id === id);
    if (t) return t;
  }
  return null;
}

function updateLikeButtons(id) {
  const liked = store.isLiked(id);
  $$('.trow-like').forEach((btn) => {
    if (btn.dataset.id !== id) return;
    btn.classList.toggle('active', liked);
    btn.innerHTML = liked ? icons.heartFill : icons.heart;
    btn.setAttribute('aria-pressed', String(liked));
    btn.setAttribute('aria-label', liked ? 'إزالة من المفضلة' : 'إضافة للمفضلة');
  });
}

function toggleLike(track) {
  if (!track) return;
  const liked = store.toggleLike(track);
  showToast(liked ? 'اتضافت للمفضلة ♥' : 'اتشالت من المفضلة');
  updateLikeButtons(track.id);
  if (player.current && player.current.id === track.id) updateNpLike();
  if (!state.page && state.tab === 'library') renderLibrary();
  if (!state.page && state.tab === 'home') renderHome();
}

function openAddSheet() {
  if (!player || !player.current) return;
  const backdrop = $('#sheetBackdrop');
  const body = $('#sheetBody');
  const playlists = store.playlists();
  $('#sheetTitle').textContent = 'إضافة إلى قائمة';
  body.innerHTML = `${playlists
    .map((pl) => `<button class="sheet-row" type="button" data-action="add-to" data-id="${esc(pl.id)}">
        <span class="s-art">${artHtml(pl.artwork || (pl.tracks[0] && pl.tracks[0].artwork), pl.name)}</span>
        <span class="s-text"><span class="s-name">${esc(pl.name)}</span><span class="s-sub">${pl.tracks.length} أغنية</span></span>
        ${icons.plus}
      </button>`)
    .join('')}
    <div class="sheet-new">
      <input id="newPlInput" type="text" placeholder="اسم قائمة جديدة…" aria-label="اسم قائمة جديدة" maxlength="60" autocomplete="off">
      <button class="btn-primary" type="button" data-action="create-add">إنشاء</button>
    </div>`;
  backdrop.hidden = false;
}

function openNewPlaylistSheet() {
  const backdrop = $('#sheetBackdrop');
  const body = $('#sheetBody');
  $('#sheetTitle').textContent = 'قائمة جديدة';
  body.innerHTML = `<div class="sheet-new">
      <input id="newPlInput" type="text" placeholder="اسم القائمة…" aria-label="اسم القائمة" maxlength="60" autocomplete="off">
      <button class="btn-primary" type="button" data-action="create-playlist">إنشاء</button>
    </div>`;
  backdrop.hidden = false;
  setTimeout(() => {
    const input = $('#newPlInput');
    if (input) input.focus();
  }, 120);
}

function closeSheet() {
  $('#sheetBackdrop').hidden = true;
}

function createPlaylistAndAdd() {
  const input = $('#newPlInput');
  const name = input ? input.value.trim() : '';
  if (!name) {
    showToast('اكتب اسم للقائمة');
    return;
  }
  const pl = store.createPlaylist(name);
  if (player.current) store.addToPlaylist(pl.id, player.current);
  closeSheet();
  showToast(`اتعملت «${pl.name}» واتضافت الأغنية`);
  if (!state.page && state.tab === 'library') renderLibrary();
}

function createPlaylistOnly() {
  const input = $('#newPlInput');
  const name = input ? input.value.trim() : '';
  if (!name) {
    showToast('اكتب اسم للقائمة');
    return;
  }
  const pl = store.createPlaylist(name);
  closeSheet();
  showToast(`اتعملت «${pl.name}»`);
  if (!state.page && state.tab === 'library') renderLibrary();
}

function addCurrentToPlaylist(playlistId) {
  const track = player.current;
  const pl = store.getPlaylist(playlistId);
  if (!track || !pl) return;
  const added = store.addToPlaylist(playlistId, track);
  closeSheet();
  showToast(added ? `اتضافت لـ «${pl.name}»` : 'الأغنية موجودة في القائمة دي بالفعل');
  if (!state.page && state.tab === 'library') renderLibrary();
}

function currentTrackUrl() {
  const t = player && player.current;
  if (!t) return '';
  if (t.externalUrl) return t.externalUrl;
  if (t.youtube && t.youtube.watchUrl) return t.youtube.watchUrl;
  if (t.sc && t.sc.permalinkUrl) return t.sc.permalinkUrl;
  return '';
}

async function copyCurrentLink() {
  const url = currentTrackUrl();
  if (!url) {
    showToast('مفيش رابط مباشر للأغنية دي');
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('اتنسخ رابط الأغنية');
  } catch {
    showToast('مش قادر ينسخ الرابط');
  }
}

async function shareCurrent() {
  const t = player && player.current;
  if (!t) return;
  const url = currentTrackUrl();
  const data = { title: `${t.title} — ${t.artist}`, text: `اسمع «${t.title}» لـ ${t.artist}` };
  if (url) data.url = url;
  try {
    if (navigator.share) {
      await navigator.share(data);
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  copyCurrentLink();
}

function openSettingsSheet() {
  const backdrop = $('#sheetBackdrop');
  const body = $('#sheetBody');
  if (!backdrop || !body) return;
  $('#sheetTitle').textContent = 'الإعدادات';
  body.innerHTML = `<div class="set-block">
      <div class="set-title">الشكل</div>
      <div class="opt-grid">${THEMES.map(([id, label]) => `<button class="opt-btn${settings.theme === id ? ' is-on' : ''}" type="button" data-action="set-theme" data-theme="${id}">${esc(label)}</button>`).join('')}</div>
    </div>
    <div class="set-block">
      <div class="set-title">جودة ساوند كلاود</div>
      <div class="opt-grid">${QUALITIES.map(([id, label]) => `<button class="opt-btn${settings.quality === id ? ' is-on' : ''}" type="button" data-action="set-quality" data-quality="${id}">${esc(label)}</button>`).join('')}</div>
      <p class="set-note">الجودة الأعلى بتتطبق بس لو التراك فيه نسخة أعلى متاحة.</p>
    </div>
    <div class="set-block">
      <div class="set-title">الفنانين اللي بتحبهم</div>
      <p class="set-note">اختار فنانينك وهنعرض أغانيهم في الرئيسية أول حاجة.</p>
      <button class="btn-glass" type="button" data-action="open-onboard">${icons.heartFill} عدّل الفنانين</button>
    </div>
    <div class="set-block">
      <div class="set-title">مصادر SHO-fy</div>
      <p class="set-note">يوتيوب (صوت بس) · ساوند كلاود · قرآن وأناشيد وخطب · إذاعة القرآن الكريم من القاهرة.</p>
    </div>`;
  backdrop.hidden = false;
}

/* ---------- paste link (YouTube + SoundCloud widget panel) ---------- */

function openSoundCloudLink(url) {
  const panel = $('#scPanel');
  if (panel) panel.hidden = false;
  const titleEl = $('#scTitle');
  if (titleEl) titleEl.textContent = 'جاري التحميل…';
  const authorEl = $('#scAuthor');
  if (authorEl) authorEl.textContent = '';
  const thumbEl = $('#scThumb');
  if (thumbEl) thumbEl.innerHTML = '';
  const hint = $('#scHint');
  if (hint) hint.textContent = 'جاري تجهيز المشغل…';
  const open = $('#scOpen');
  if (open) {
    open.href = url;
    open.hidden = false;
  }
  if (player && player.playing) player.pause();
  if (scController) scController.mount(url);
  fetchSoundCloudMeta(url).then((meta) => {
    if (!meta) return;
    if (titleEl) titleEl.textContent = meta.title || 'أغنية ساوند كلاود';
    if (authorEl) authorEl.textContent = meta.author ? `على SoundCloud · ${meta.author}` : 'على SoundCloud';
    const thumb = safeUrl(meta.thumbnail);
    if (thumbEl) thumbEl.innerHTML = thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : `<div class="art art-ph">${icons.note}</div>`;
  });
}

function initSoundCloudPanel() {
  const scFrame = $('#scFrame');
  if (!scFrame) return;
  scController = new SoundCloudWidgetController({
    frame: scFrame,
    toggleBtn: $('#scToggle'),
    onPlay: () => {
      if (player && player.playing) player.pause();
    },
    onState: (st) => {
      state.sc.status = st;
      const btn = $('#scToggle');
      if (btn) btn.innerHTML = st === 'playing' ? icons.pause : icons.play;
      const hint = $('#scHint');
      if (hint) {
        hint.textContent = st === 'playing' ? 'شغّال من مشغل SoundCloud الرسمي' : st === 'loading' ? 'جاري تجهيز المشغل…' : st === 'error' ? 'تعذّر تشغيل الرابط ده، جرّب رابط تاني' : '';
      }
    },
  });

  const linkForm = $('#linkForm');
  if (!linkForm) return;
  linkForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#linkInput');
    const url = input ? input.value.trim() : '';
    const errEl = $('#linkError');
    if (!url) return;
    const parsed = parseYouTubeUrl(url);
    if (parsed) {
      if (errEl) errEl.hidden = true;
      const ytTrack = {
        id: `yt:${parsed.videoId || parsed.listId}`,
        source: 'youtube',
        title: parsed.kind === 'playlist' ? 'قائمة يوتيوب' : 'فيديو يوتيوب',
        artist: 'يوتيوب',
        artwork: null,
        duration: 0,
        streamable: true,
        youtube: { videoId: parsed.videoId, listId: parsed.listId, kind: parsed.kind, watchUrl: parsed.watchUrl },
      };
      player.playList([ytTrack], 0);
      return;
    }
    if (isValidSoundCloudUrl(url)) {
      if (errEl) errEl.hidden = true;
      openSoundCloudLink(url);
      return;
    }
    if (errEl) {
      errEl.textContent = 'الصق رابط يوتيوب أو ساوند كلاود صحيح';
      errEl.hidden = false;
    }
  });
}

/* ---------- global actions ---------- */

function handleAction(el) {
  const action = el.dataset.action;
  switch (action) {
    case 'tab':
      switchTab(el.dataset.tab);
      break;
    case 'back':
      closePage();
      break;
    case 'track': {
      const list = listRegistry.get(el.dataset.list);
      const index = Number(el.dataset.index);
      if (!list || !list[index]) return;
      if (state.tab === 'search' && state.search.query) store.addRecentSearch(state.search.query);
      player.playList(list, index);
      break;
    }
    case 'playlist':
      openPlaylist(el.dataset.id);
      break;
    case 'fav-artist':
      openFavArtist(el.dataset.id);
      break;
    case 'fav-like':
      toggleFavArtist(el.dataset.id);
      break;
    case 'open-onboard':
      artPaused = false;
      showArtistOnboarding();
      break;
    case 'onboard-like':
      toggleOnboardLike(el.dataset.id);
      break;
    case 'onboard-done':
      state.favArtists.done = true;
      artPaused = true;
      try {
        artists.saveArtistPrefs(state.favArtists);
      } catch {
        /* storage blocked */
      }
      $('#artistOnboard').hidden = true;
      if (state.tab === 'home' && !state.page) renderHome();
      loadLikedArtistSongs(true).catch(() => {});
      break;
    case 'quran-cat':
      openQuranCat(el.dataset.id);
      break;
    case 'quran-radio':
      player.playList([QURAN_RADIO], 0);
      break;
    case 'like': {
      const track = findTrack(el.dataset.id);
      if (track) toggleLike(track);
      break;
    }
    case 'like-current':
      if (player.current) toggleLike(player.current);
      break;
    case 'toggle-play':
      player.toggle();
      break;
    case 'next':
      player.next({ manual: true });
      break;
    case 'prev':
      player.prev();
      break;
    case 'shuffle':
      player.toggleShuffle();
      break;
    case 'repeat':
      player.cycleRepeat();
      break;
    case 'open-player':
      openNowPlaying();
      break;
    case 'close-player':
      closeNowPlaying();
      break;
    case 'share':
      shareCurrent();
      break;
    case 'copy-link':
      copyCurrentLink();
      break;
    case 'open-add':
      openAddSheet();
      break;
    case 'close-sheet':
      closeSheet();
      break;
    case 'add-to':
      addCurrentToPlaylist(el.dataset.id);
      break;
    case 'create-add':
      createPlaylistAndAdd();
      break;
    case 'create-playlist':
      createPlaylistOnly();
      break;
    case 'new-playlist':
      openNewPlaylistSheet();
      break;
    case 'delete-playlist': {
      const id = el.dataset.id;
      if (id && store.deletePlaylist(id)) {
        showToast('اتمسحت القائمة');
        closePage();
      }
      break;
    }
    case 'play-liked': {
      const liked = store.likedTracks();
      if (!liked.length) {
        showToast('لسه مفيش أغاني مفضلة');
        return;
      }
      player.playList(liked, 0);
      break;
    }
    case 'play-list': {
      const list = listRegistry.get(el.dataset.list);
      if (list && list.length) player.playList(list, 0);
      break;
    }
    case 'shuffle-list': {
      const list = listRegistry.get(el.dataset.list);
      if (list && list.length) {
        const start = Math.floor(Math.random() * list.length);
        player.playList(list, start);
        if (!player.queue.shuffle) player.toggleShuffle();
      }
      break;
    }
    case 'retry-home':
      loadHome(true);
      break;
    case 'retry-page':
      retryPage();
      break;
    case 'retry-search':
      runSearch(state.search.query);
      break;
    case 'clear-search': {
      const input = $('#searchInput');
      if (input) {
        input.value = '';
        input.focus();
      }
      $('#searchClear').hidden = true;
      debouncer.cancel();
      searchSeq += 1;
      state.search.query = '';
      state.search.results = null;
      renderSearchIdle();
      break;
    }
    case 'clear-recent':
      store.clearRecentSearches();
      renderSearchIdle();
      break;
    case 'search-term':
      submitSearchTerm(el.dataset.q || '');
      break;
    case 'search-source': {
      const src = el.dataset.source;
      if (src === 'all' || src === 'soundcloud' || src === 'youtube') {
        state.search.source = src;
        try {
          localStorage.setItem(SEARCH_SOURCE_KEY, src);
        } catch {
          /* storage blocked */
        }
        renderSearchResults();
      }
      break;
    }
    case 'toggle-link': {
      const form = $('#linkForm');
      if (form) {
        form.hidden = !form.hidden;
        const errEl = $('#linkError');
        if (errEl && form.hidden) errEl.hidden = true;
        if (!form.hidden) {
          const inp = $('#linkInput');
          if (inp) inp.focus();
        }
      }
      break;
    }
    case 'close-sc-panel': {
      if (scController) scController.pause();
      const fr = $('#scFrame');
      if (fr) fr.src = 'about:blank';
      const p = $('#scPanel');
      if (p) p.hidden = true;
      state.sc.status = 'idle';
      break;
    }
    case 'sc-toggle': {
      if (!scController || !scController.toggle()) {
        const hint = $('#scHint');
        if (hint) hint.textContent = 'استخدم أزرار المشغل نفسه للتشغيل';
      }
      break;
    }
    case 'open-settings':
      openSettingsSheet();
      break;
    case 'set-theme': {
      const theme = el.dataset.theme;
      if (THEMES.some((t) => t[0] === theme)) {
        settings.theme = theme;
        document.documentElement.dataset.theme = theme;
        saveSettings();
        openSettingsSheet();
        showToast('اتغيّر الشكل');
      }
      break;
    }
    case 'set-quality': {
      const q = el.dataset.quality;
      if (QUALITIES.some((x) => x[0] === q)) {
        settings.quality = q;
        saveSettings();
        if (player) player.setQuality(q);
        openSettingsSheet();
        showToast('اتغيّرت جودة ساوند كلاود');
      }
      break;
    }
    default:
      break;
  }
}

function bindGlobalEvents() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    handleAction(el);
  });

  document.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (el && el.tagName === 'IMG' && el.dataset.artFallback) {
        const ph = document.createElement('div');
        ph.className = 'art art-ph';
        ph.innerHTML = icons.note;
        el.replaceWith(ph);
      }
    },
    true,
  );

  const searchInput = $('#searchInput');
  const searchClear = $('#searchClear');
  searchInput.addEventListener('input', () => onSearchInput(searchInput.value));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = searchInput.value.trim();
      if (q) {
        debouncer.cancel();
        store.addRecentSearch(q);
        runSearch(q);
      }
      searchInput.blur();
    }
  });
  searchClear.addEventListener('click', () => {});

  const seek = $('#seek');
  seek.addEventListener('input', () => {
    state.seeking = true;
    const pct = Number(seek.value) / 10;
    seek.style.setProperty('--p', `${pct}%`);
    const dur = player.duration;
    if (dur > 0) $('#curTime').textContent = formatDuration((pct / 100) * dur);
  });
  seek.addEventListener('change', () => {
    const dur = player.duration;
    if (dur > 0) player.seekTo((Number(seek.value) / 1000) * dur);
    state.seeking = false;
    updateScrub();
  });

  const npTop = $('.np-top');
  let touchStartY = null;
  if (npTop) {
    npTop.addEventListener(
      'touchstart',
      (e) => {
        touchStartY = e.touches[0].clientY;
      },
      { passive: true },
    );
    npTop.addEventListener(
      'touchend',
      (e) => {
        if (touchStartY == null) return;
        const dy = e.changedTouches[0].clientY - touchStartY;
        touchStartY = null;
        if (dy > 70) closeNowPlaying();
      },
      { passive: true },
    );
  }

  const backdrop = $('#sheetBackdrop');
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSheet();
  });

  window.addEventListener('popstate', (ev) => {
    const st = ev.state;
    if (st && st.page) {
      openPageRef(st.page, { push: false });
    } else if (state.page) {
      state.page = null;
      switchTab((st && st.tab) || state.tab, { push: false });
    }
  });
}

function bindPlayerEvents() {
  player.addEventListener('track', (e) => {
    updateMini();
    updateNowPlaying(e.detail);
    if (scController && state.sc.status === 'playing') scController.pause();
  });
  player.addEventListener('state', () => {
    updatePlayButtons();
  });
  player.addEventListener('queue', () => {
    updateNpQueue();
  });
  player.addEventListener('time', () => {
    updateScrub();
  });
  player.addEventListener('toast', (e) => {
    showToast(e.detail);
  });
}

/* ---------- init ---------- */

function injectUiStyles() {
  if (document.getElementById('shofy-ui-extra')) return;
  const link = document.createElement('link');
  link.id = 'shofy-ui-extra';
  link.rel = 'stylesheet';
  link.href = './js/ui-extra.css';
  document.head.appendChild(link);
}

function init() {
  $$('[data-icon]').forEach((el) => {
    el.innerHTML = icons[el.dataset.icon] || '';
  });
  if (!document.getElementById('artistOnboard')) {
    const ob = document.createElement('div');
    ob.id = 'artistOnboard';
    ob.className = 'onboard';
    ob.hidden = true;
    document.body.appendChild(ob);
  }
  injectUiStyles();
  debouncer = new Debouncer(350);
  player = new Player($('#audio'));
  document.documentElement.dataset.theme = settings.theme;
  player.setQuality(settings.quality);
  bindPlayerEvents();
  initSoundCloudPanel();
  bindGlobalEvents();
  preloadYouTubeApi();
  history.replaceState({ tab: 'home' }, '');
  switchTab('home', { push: false });
  loadHome();
  if (!state.favArtists.done) showArtistOnboarding();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

try {
  init();
} catch {
  /* keep the shell alive even if boot fails */
}
