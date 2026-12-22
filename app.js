// app.js — نغم UI: tabs, home, search, library, pages, soundcloud, now playing.

import {
  artworkUrl,
  artworkSrcset,
  formatDuration,
  formatCount,
  greetingForHour,
  isValidSoundCloudUrl,
  Debouncer,
} from './js/core.js';
import { SOURCE_LABELS, ARABIC_ITUNES_TERMS, mergeSearchTracks, parseYouTubeUrl } from './js/catalog.js';
import * as audius from './js/audius.js';
import * as itunes from './js/itunes.js';
import * as radio from './js/radio.js';
import * as archive from './js/archive.js';
import * as soundcloudApi from './js/soundcloud-api.js';
import { store } from './js/store.js';
import { Player } from './js/player.js';
import { SoundCloudWidgetController, fetchSoundCloudMeta } from './js/soundcloud.js';
import { YouTubePlayerController, friendlyYouTubeError, preloadYouTubeApi } from './js/youtube.js';
import * as youtubeSearch from './js/youtube-search.js';
import { icons } from './js/icons.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const TABS = ['home', 'search', 'library'];
const HOME_CACHE_KEY = 'nagham:home:v3';
const SETTINGS_KEY = 'nagham:settings:v1';
const THEMES = [
  ['glass', 'نغم الزجاجي'],
  ['spotify', 'سبوتيفاي'],
  ['anghami', 'أنغامي'],
  ['midnight', 'أزرق ليلي'],
];
const QUALITIES = [
  ['data', 'موفر ~96'],
  ['balanced', 'متوازن ~128'],
  ['high', 'عالي ~160'],
  ['high', 'عالي ~160'],
];
const SC_HOME_QUERY = 'عمرو دياب';
const SEARCH_SOURCE_KEY = 'nagham:search_source';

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

const BROWSE = [
  { label: 'طرب', q: 'طرب' },
  { label: 'راب', q: 'rap' },
  { label: 'مهرجانات', q: 'مهرجانات' },
  { label: 'هادئة', q: 'chill' },
  { label: 'هيب هوب', q: 'hip hop' },
  { label: 'إلكترونية', q: 'electronic' },
];

const state = {
  tab: 'home',
  page: null,
  home: {
    status: 'idle',
    tracks: [],
    playlists: [],
    artists: [],
    arabic: { tracks: [], radio: [], archive: [], sc: [] },
    cacheAt: 0,
    sessionLoaded: false,
  },
  search: { query: '', results: null, status: 'idle', source: loadSearchSource() },
  sc: { status: 'idle' },
  yt: { status: 'idle' },
  ytQueue: { list: [], index: -1 },
  seeking: false,
  toastTimer: null,
};

const listRegistry = new Map();
const playlistRegistry = new Map();
const artistRegistry = new Map();
const archiveRegistry = new Map();
const itunesAlbumRegistry = new Map();
const archiveTracksCache = new Map();
const itunesAlbumCache = new Map();
let listCounter = 0;
let player = null;
let scController = null;
let ytController = null;
let homePromise = null;
let searchSeq = 0;
let debouncer = null;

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

/* ---------- track / card templates ---------- */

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
  if (t.preview) bits.push('مقطع تجربة 30 ثانية');
  else if (t.plays && !t.isLive) bits.push(`${formatCount(t.plays)} تشغيل`);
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
    <span class="pcard-sub">${esc(pl.owner || 'قائمة تشغيل')}${pl.source ? ` ${sourceBadge(pl.source)}` : ''}</span>
  </button>`;
}

function artistCardHtml(artist) {
  artistRegistry.set(artist.id, artist);
  return `<button class="acard" type="button" data-action="artist" data-id="${esc(artist.id)}" aria-label="فتح صفحة الفنان ${esc(artist.name)}">
    <span class="acard-art">${artHtml(artist.artwork, artist.name)}</span>
    <span class="acard-name">${esc(artist.name)}</span>
    <span class="acard-sub">فنان ${sourceBadge(artist.source || 'audius')}</span>
  </button>`;
}

function radioCardHtml(st, listKey, i) {
  const active = player && player.current && player.current.id === st.id;
  return `<button class="rcard${active ? ' is-active' : ''}" type="button" data-action="track" data-list="${esc(listKey)}" data-index="${i}" aria-label="تشغيل بث ${esc(st.title)}">
    <span class="rcard-art">${artHtml(st.artwork, st.title)}<span class="rcard-live">بث مباشر</span></span>
    <span class="rcard-name">${esc(st.title)}</span>
    <span class="rcard-sub">${esc(st.artist)}</span>
  </button>`;
}

function archiveCardHtml(item) {
  archiveRegistry.set(item.id, item);
  return `<button class="pcard" type="button" data-action="archive" data-id="${esc(item.id)}" aria-label="فتح أرشيف ${esc(item.name)}">
    <span class="pcard-art">${artHtml(item.artwork, item.name)}<span class="pcard-count src-badge src-archive">أرشيف</span></span>
    <span class="pcard-name">${esc(item.name)}</span>
    <span class="pcard-sub">${esc(item.owner || 'أرشيف الإنترنت')}</span>
  </button>`;
}

function itunesAlbumCardHtml(al) {
  itunesAlbumRegistry.set(al.id, al);
  const count = al.trackCount ? `${al.trackCount} أغنية` : 'ألبوم';
  return `<button class="pcard" type="button" data-action="itunes-album" data-id="${esc(al.id)}" aria-label="فتح ألبوم ${esc(al.name)}">
    <span class="pcard-art">${artHtml(al.artwork, al.name)}<span class="pcard-count src-badge src-itunes">آيتونز</span></span>
    <span class="pcard-name">${esc(al.name)}</span>
    <span class="pcard-sub">${esc(al.owner || 'ألبوم')} · ${count}</span>
  </button>`;
}

function trackSkeletons(n = 5) {
  return `<div class="tlist">${Array.from({ length: n }, () => `<div class="skel-row"><div class="skel skel-art"></div><div class="skel-lines"><div class="skel skel-line" style="width:${45 + Math.round(Math.random() * 35)}%"></div><div class="skel skel-line short"></div></div></div>`).join('')}</div>`;
}

function cardSkeletons(n = 3) {
  return `<div class="skel-cards">${Array.from({ length: n }, () => `<div class="skel-card"><div class="skel skel-cover"></div><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>`).join('')}</div>`;
}

/* ---------- home ---------- */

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
      <button class="quick-card" type="button" data-action="play-trending">
        <span class="q-ic">${icons.play}</span>
        <span class="q-text"><span class="q-title">الأكثر رواجاً</span><span class="q-sub">شغّل الكل</span></span>
      </button>
    </div>
  </section>`;
}

function homeSkeleton() {
  return `${heroHtml()}
    <section class="section"><div class="section-head"><h2>عربي</h2><span class="section-sub">بيتجهّز…</span></div>${cardSkeletons(4)}${trackSkeletons(4)}</section>
    <section class="section"><div class="section-head"><h2>أغاني رائجة</h2></div>${trackSkeletons(4)}</section>`;
}

function hasArabic() {
  const ar = state.home.arabic;
  return !!(ar.tracks.length || ar.radio.length || ar.archive.length || (ar.sc || []).length);
}

function hasHomeContent() {
  const h = state.home;
  return !!(h.tracks.length || h.playlists.length || hasArabic());
}

function arabicBlockHtml(ar, { compact = true } = {}) {
  const parts = [];
  if (ar.radio.length) {
    const key = registerList(ar.radio, 'home-radio');
    parts.push(`<div class="sub-head"><h3>راديو مباشر</h3><span class="section-sub">${ar.radio.length} محطة</span></div>
      <div class="hscroll">${ar.radio.map((st, i) => radioCardHtml(st, key, i)).join('')}</div>`);
  }
  if (ar.tracks.length) {
    const key = registerList(ar.tracks, 'home-arabic');
    const limit = compact ? 10 : ar.tracks.length;
    const list = ar.tracks.slice(0, limit);
    parts.push(`<div class="sub-head"><h3>أغاني عربية</h3><span class="section-sub">مقاطع تجربة 30 ثانية</span></div>
      ${trackListHtml(list, key)}`);
  }
  if ((ar.sc || []).length) {
    const key = registerList(ar.sc, 'home-sc');
    const limit = compact ? 12 : ar.sc.length;
    parts.push(`<div class="sub-head"><h3>ساوند كلاود</h3><span class="section-sub">أغاني كاملة</span></div>
      ${trackListHtml(ar.sc.slice(0, limit), key)}`);
  }
  if (ar.archive.length) {
    parts.push(`<div class="sub-head"><h3>أرشيف عربي</h3><span class="section-sub">أغاني كاملة</span></div>
      <div class="hscroll">${ar.archive.map(archiveCardHtml).join('')}</div>`);
  }
  const head = compact
    ? `<div class="section-head"><h2>عربي</h2><button class="text-btn" type="button" data-action="open-arabic">شوف الكل</button></div>`
    : `<div class="section-head"><h2>عربي</h2><span class="section-sub">من أكتر من مصدر مجاني</span></div>`;
  return `<section class="section arabic-section">${head}${parts.join('')}</section>`;
}

function deriveArtists(tracks) {
  const seen = new Map();
  for (const t of tracks) {
    if (!t.artistId || seen.has(t.artistId)) continue;
    seen.set(t.artistId, {
      id: t.artistId,
      name: t.artist,
      artwork: t.artistArtwork || null,
      followers: 0,
      trackCount: 0,
      handle: '',
    });
  }
  return Array.from(seen.values()).slice(0, 12);
}

function renderHome() {
  const root = $('#view-home');
  const h = state.home;
  if (h.status === 'idle' || h.status === 'loading') {
    root.innerHTML = homeSkeleton();
    return;
  }
  if (h.status === 'error') {
    root.innerHTML = `${heroHtml()}
      <div class="state-card glass-panel">
        <div class="empty-ic">${icons.retry}</div>
        <h3>تعذّر تحميل الموسيقى</h3>
        <p>تأكد من الاتصال بالإنترنت وجرّب تاني</p>
        <button class="btn-primary" type="button" data-action="retry-home">${icons.retry} حاول تاني</button>
      </div>`;
    return;
  }
  const parts = [heroHtml()];
  if (hasArabic()) parts.push(arabicBlockHtml(h.arabic, { compact: true }));
  if (h.tracks.length) {
    const key = registerList(h.tracks, 'home-trending');
    parts.push(`<section class="section">
      <div class="section-head"><h2>أغاني رائجة</h2><span class="section-sub">هذا الأسبوع</span></div>
      ${trackListHtml(h.tracks, key)}
    </section>`);
  }
  if (h.playlists.length) {
    parts.push(`<section class="section">
      <div class="section-head"><h2>قوائم رائجة</h2><span class="section-sub">اختيارات المجتمع</span></div>
      <div class="hscroll">${h.playlists.map(playlistCardHtml).join('')}</div>
    </section>`);
  }
  if (h.artists.length) {
    parts.push(`<section class="section">
      <div class="section-head"><h2>فنانين</h2><span class="section-sub">اكتشف أصوات جديدة</span></div>
      <div class="hscroll">${h.artists.map(artistCardHtml).join('')}</div>
    </section>`);
  }
  root.innerHTML = parts.join('');
}

function readHomeCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || 'null');
    if (!raw || !raw.data) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeHomeCache() {
  try {
    const h = state.home;
    localStorage.setItem(
      HOME_CACHE_KEY,
      JSON.stringify({
        at: Date.now(),
        data: {
          tracks: h.tracks.slice(0, 20),
          playlists: h.playlists.slice(0, 12),
          arabic: { tracks: h.arabic.tracks, radio: h.arabic.radio, archive: h.arabic.archive, sc: h.arabic.sc || [] },
        },
      }),
    );
  } catch {
    /* storage full or blocked: home still works from network */
  }
}

function applyArabic(ar) {
  if (!ar) return;
  const cur = state.home.arabic;
  if (ar.tracks && ar.tracks.length) cur.tracks = ar.tracks;
  if (ar.radio && ar.radio.length) cur.radio = ar.radio;
  if (ar.archive && ar.archive.length) cur.archive = ar.archive;
  if (ar.sc && ar.sc.length) cur.sc = ar.sc;
}

async function fetchArabic() {
  const [itunesRes, radioRes, archiveRes, scRes] = await Promise.allSettled([
    itunes.arabicTracks(ARABIC_ITUNES_TERMS, 6, 18),
    radio.arabicStations(12),
    archive.arabicItems(12),
    soundcloudApi.searchSoundCloud(SC_HOME_QUERY, 12),
  ]);
  const failed = [itunesRes, radioRes, archiveRes, scRes].filter((r) => r.status === 'rejected');
  if (failed.length === 4) throw failed[0].reason;
  return {
    tracks: itunesRes.status === 'fulfilled' ? itunesRes.value : [],
    radio: radioRes.status === 'fulfilled' ? radioRes.value : [],
    archive: archiveRes.status === 'fulfilled' ? archiveRes.value : [],
    sc: scRes.status === 'fulfilled' ? scRes.value : [],
  };
}

async function loadHome(force = false) {
  const h = state.home;
  if (force) homePromise = null;
  if (homePromise) return homePromise;
  if (!force && h.sessionLoaded && h.status === 'ready') return;

  if (!force && !h.sessionLoaded) {
    const cached = readHomeCache();
    if (cached && cached.data) {
      h.tracks = Array.isArray(cached.data.tracks) ? cached.data.tracks : [];
      h.playlists = Array.isArray(cached.data.playlists) ? cached.data.playlists : [];
      h.artists = deriveArtists(h.tracks);
      const ar = cached.data.arabic || {};
      h.arabic = {
        tracks: Array.isArray(ar.tracks) ? ar.tracks : [],
        radio: Array.isArray(ar.radio) ? ar.radio : [],
        archive: Array.isArray(ar.archive) ? ar.archive : [],
        sc: Array.isArray(ar.sc) ? ar.sc : [],
      };
      h.cacheAt = Number(cached.at) || 0;
      h.status = 'ready';
      if (state.tab === 'home' && !state.page) renderHome();
      if (state.page && state.page.type === 'arabic') renderArabicPage();
    }
  }

  if (!hasHomeContent()) {
    h.status = 'loading';
    if (state.tab === 'home' && !state.page) renderHome();
    if (state.page && state.page.type === 'arabic') renderArabicPage();
  }

  homePromise = (async () => {
    const [tracksRes, playlistsRes, itunesRes, radioRes, archiveRes, scRes] = await Promise.allSettled([
      audius.trendingTracks(20),
      audius.trendingPlaylists(12),
      itunes.arabicTracks(ARABIC_ITUNES_TERMS, 6, 18),
      radio.arabicStations(12),
      archive.arabicItems(12),
      soundcloudApi.searchSoundCloud(SC_HOME_QUERY, 12),
    ]);
    const tracks = tracksRes.status === 'fulfilled' ? tracksRes.value : [];
    const playlists = playlistsRes.status === 'fulfilled' ? playlistsRes.value : [];
    if (tracks.length) h.tracks = tracks;
    if (playlists.length) h.playlists = playlists;
    if (tracks.length || playlists.length) h.artists = deriveArtists(h.tracks);
    applyArabic({
      tracks: itunesRes.status === 'fulfilled' ? itunesRes.value : [],
      radio: radioRes.status === 'fulfilled' ? radioRes.value : [],
      archive: archiveRes.status === 'fulfilled' ? archiveRes.value : [],
      sc: scRes.status === 'fulfilled' ? scRes.value : [],
    });
    h.sessionLoaded = true;
    if (!hasHomeContent()) h.status = 'error';
    else {
      h.status = 'ready';
      writeHomeCache();
    }
    if (state.tab === 'home' && !state.page) renderHome();
    if (state.page && state.page.type === 'arabic') renderArabicPage();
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
    <button class="arabic-banner glass-panel" type="button" data-action="open-arabic">
      <span class="ab-ic">${icons.spark}</span>
      <span class="ab-text"><span class="ab-title">عربي</span><span class="ab-sub">بحث واحد: أغاني · ساوند كلاود · يوتيوب · راديو · أرشيف</span></span>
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
  const loadingAny = Object.values(loading).some(Boolean);
  const tracks = mergeSearchTracks([r.audiusTracks || [], r.itunesTracks || [], r.scTracks || []], r.query, { limit: 36 });
  const scTracks = r.scTracks || [];
  const ytItems = r.youtube || [];
  const albums = r.albums || [];
  const playlists = r.playlists || [];
  const users = r.users || [];
  const radioStations = r.radio || [];
  const archiveItems = r.archive || [];
  const total =
    tracks.length +
    ytItems.length +
    albums.length +
    playlists.length +
    users.length +
    radioStations.length +
    archiveItems.length;

  // Owner asked which source he wants: الكل / ساوند كلاود / يوتيوب (last choice remembered).
  if (source === 'soundcloud') {
    if (!scTracks.length) {
      if (loading.sc) {
        body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>ساوند كلاود</h2><span class="section-sub">بيدوّر…</span></div>${trackSkeletons(4)}</section>`;
      } else {
        body.innerHTML = `${seg}<div class="state-card glass-panel"><div class="empty-ic">${icons.search}</div><h3>مفيش نتايج على ساوند كلاود لـ «${esc(r.query)}»</h3><p>جرّب «الكل» أو كلمة تانية</p></div>`;
      }
      return;
    }
    const key = registerList(scTracks, 'search-sc');
    body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>ساوند كلاود</h2><span class="section-sub">${scTracks.length} نتيجة</span></div>${trackListHtml(scTracks, key)}</section>`;
    return;
  }
  if (source === 'youtube') {
    if (!ytItems.length) {
      if (loading.youtube) {
        body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>يوتيوب</h2><span class="section-sub">بيدوّر…</span></div>${trackSkeletons(4)}</section>`;
      } else {
        body.innerHTML = `${seg}<div class="state-card glass-panel"><div class="empty-ic">${icons.search}</div><h3>مفيش نتايج على يوتيوب لـ «${esc(r.query)}»</h3><p>جرّب «الكل» أو كلمة تانية</p></div>`;
      }
      return;
    }
    const key = registerList(ytItems, 'search-youtube');
    body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>يوتيوب</h2><span class="section-sub">${ytItems.length} نتيجة</span></div>${trackListHtml(ytItems, key)}</section>`;
    return;
  }

  if (!total) {
    if (loadingAny) {
      const waits = [];
      if (loading.audius || loading.itunes) waits.push('بيدوّر في الأغاني…');
      if (loading.sc) waits.push('بيدوّر في ساوند كلاود…');
      if (loading.youtube) waits.push('بيدوّر في يوتيوب…');
      body.innerHTML = `${seg}<section class="results-block"><div class="section-head"><h2>بيدوّر…</h2></div>${trackSkeletons(4)}${waits.length ? `<p class="sc-search-hint">${esc(waits.join(' · '))}</p>` : ''}</section>`;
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
  if (tracks.length) {
    const key = registerList(tracks, 'search-tracks');
    parts.push(`<section class="results-block"><div class="section-head"><h2>أغاني</h2><span class="section-sub">${tracks.length} نتيجة</span></div>${trackListHtml(tracks, key)}</section>`);
  } else if (loading.audius || loading.itunes) {
    parts.push(`<section class="results-block"><div class="section-head"><h2>أغاني</h2><span class="section-sub">بيدوّر…</span></div>${trackSkeletons(3)}</section>`);
  }
  if (loading.sc && !scTracks.length) {
    // SoundCloud's free relay is slow; keep it non-blocking and fill in when it lands.
    parts.push(`<p class="sc-search-hint">بيدوّر في ساوند كلاود…</p>`);
  }
  if (ytItems.length) {
    const key = registerList(ytItems, 'search-youtube');
    parts.push(`<section class="results-block"><div class="section-head"><h2>يوتيوب</h2><span class="section-sub">${ytItems.length} نتيجة</span></div>${trackListHtml(ytItems, key)}</section>`);
  } else if (loading.youtube) {
    parts.push(`<p class="sc-search-hint">بيدوّر في يوتيوب…</p>`);
  }
  if (playlists.length || albums.length) {
    const cards = `${playlists.map(playlistCardHtml).join('')}${albums.map(itunesAlbumCardHtml).join('')}`;
    parts.push(`<section class="results-block"><div class="section-head"><h2>ألبومات وقوائم</h2><span class="section-sub">${playlists.length + albums.length} نتيجة</span></div><div class="hscroll">${cards}</div></section>`);
  }
  if (users.length) {
    parts.push(`<section class="results-block"><div class="section-head"><h2>فنانين</h2></div><div class="hscroll">${users.map(artistCardHtml).join('')}</div></section>`);
  }
  if (radioStations.length) {
    const key = registerList(radioStations, 'search-radio');
    parts.push(`<section class="results-block"><div class="section-head"><h2>راديو</h2><span class="section-sub">${radioStations.length} محطة</span></div>${trackListHtml(radioStations, key)}</section>`);
  }
  if (archiveItems.length) {
    parts.push(`<section class="results-block"><div class="section-head"><h2>أرشيف</h2><span class="section-sub">${archiveItems.length} نتيجة</span></div><div class="hscroll">${archiveItems.map(archiveCardHtml).join('')}</div></section>`);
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
  // Progressive results: every source paints as soon as it lands, so a slow relay
  // (SoundCloud's free proxy can take 10-20s) never holds up the rest.
  const r = {
    query: q,
    audiusTracks: [],
    itunesTracks: [],
    scTracks: [],
    youtube: [],
    playlists: [],
    users: [],
    albums: [],
    radio: [],
    archive: [],
    loading: { audius: true, itunes: true, sc: true, youtube: true, extra: true },
    anyOk: false,
  };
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

  source('audius', audius.searchTracks(q, 20), (v) => {
    r.audiusTracks = v;
  });
  source('itunes', itunes.searchTracks(q, 15), (v) => {
    r.itunesTracks = v;
  });
  source('youtube', youtubeSearch.searchYouTube(q, 8, { deadlineMs: 7000 }), (v) => {
    r.youtube = v;
  });
  // No short timeout here: SoundCloud's working relay (allorigins /get) can take 10-20s.
  source('sc', soundcloudApi.searchSoundCloud(q, 12), (v) => {
    r.scTracks = v;
  });

  const extras = [
    audius.searchPlaylists(q, 8).then((v) => {
      if (!live()) return;
      r.playlists = v || [];
      r.anyOk = true;
      paint();
    }),
    audius.searchUsers(q, 8).then((v) => {
      if (!live()) return;
      r.users = v || [];
      r.anyOk = true;
      paint();
    }),
    itunes.searchAlbums(q, 8).then((v) => {
      if (!live()) return;
      r.albums = v || [];
      r.anyOk = true;
      paint();
    }),
    radio.searchStations(q, { limit: 10 }).then((v) => {
      if (!live()) return;
      r.radio = v || [];
      r.anyOk = true;
      paint();
    }),
    archive.searchItems(q, 10).then((v) => {
      if (!live()) return;
      r.archive = v || [];
      r.anyOk = true;
      paint();
    }),
  ].map((p) => p.catch(() => {}));
  Promise.allSettled(extras).then(() => {
    if (!live()) return;
    r.loading.extra = false;
    paint();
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

/* ---------- pages (playlist / artist) ---------- */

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
        <div class="page-sub">${esc(pl.owner || (local ? 'من مكتبتك' : 'على Audius'))} · ${tracks.length} أغنية</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} تشغيل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
          ${local ? `<button class="btn-glass" type="button" data-action="delete-playlist" data-id="${esc(pl.id)}">${icons.trash} حذف</button>` : ''}
        </div>
        ${pl.description ? `<p class="page-desc">${esc(pl.description)}</p>` : ''}
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>الأغاني</h2><span class="section-sub">${tracks.length} أغنية</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>القائمة فاضية</h3><p>شغّل أي أغنية واضغط «إضافة لقائمة» من المشغل.</p></div>`}
    </section>`;
}

function renderArtistPage(artist, tracks) {
  const root = $('#view-page');
  const key = registerList(tracks, 'artist-' + artist.id);
  $('#topbarTitle').textContent = artist.name;
  root.innerHTML = `
    <div class="page-hero">
      <div class="page-cover round">${artHtml(artist.artwork, artist.name, '1000x1000')}</div>
      <div class="page-info">
        <div class="page-kind">فنان</div>
        <h1>${esc(artist.name)}</h1>
        <div class="page-sub">${artist.handle ? '@' + esc(artist.handle) + ' · ' : ''}${artist.followers ? `${formatCount(artist.followers)} متابع · ` : ''}${tracks.length} أغنية</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} تشغيل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
        </div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>أغانيه</h2><span class="section-sub">${tracks.length} أغنية</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>مفيش أغاني متاحة</h3><p>جرّب فنان تاني.</p></div>`}
    </section>`;
}

async function openPlaylist(id, { push = true } = {}) {
  const local = store.getPlaylist(id);
  state.page = { type: 'playlist', id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();

  if (local) {
    renderPlaylistPage({ ...local, artwork: local.artwork || (local.tracks[0] && local.tracks[0].artwork) }, { local: true });
    window.scrollTo({ top: 0 });
    return;
  }

  const cached = playlistRegistry.get(id);
  renderPageLoading(cached ? cached.name : '');
  window.scrollTo({ top: 0 });
  try {
    const [tracks, meta] = await Promise.all([
      audius.playlistTracks(id, 50),
      cached && cached.name ? Promise.resolve(cached) : audius.getPlaylist(id).catch(() => null),
    ]);
    if (!state.page || state.page.type !== 'playlist' || state.page.id !== id) return;
    const base = meta || cached || { id, name: 'قائمة تشغيل' };
    const pl = {
      ...base,
      id,
      tracks: tracks.length ? tracks : base.tracks || [],
    };
    playlistRegistry.set(id, pl);
    renderPlaylistPage(pl);
  } catch (err) {
    if (!state.page || state.page.type !== 'playlist' || state.page.id !== id) return;
    renderPageError('تعذّر تحميل القائمة');
  }
}

async function openArtist(id, { push = true } = {}) {
  const seed = artistRegistry.get(id) || { id, name: 'فنان', artwork: null, followers: 0, trackCount: 0, handle: '' };
  state.page = { type: 'artist', id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  renderPageLoading(seed.name);
  window.scrollTo({ top: 0 });
  try {
    const tracks = await audius.userTracks(id, 30);
    if (!state.page || state.page.type !== 'artist' || state.page.id !== id) return;
    const artist = { ...seed, trackCount: tracks.length || seed.trackCount };
    artistRegistry.set(id, artist);
    renderArtistPage(artist, tracks);
  } catch (err) {
    if (!state.page || state.page.type !== 'artist' || state.page.id !== id) return;
    renderPageError('تعذّر تحميل صفحة الفنان');
  }
}

function renderArabicPage() {
  const root = $('#view-page');
  if (!root) return;
  $('#topbarTitle').textContent = 'عربي';
  const ar = state.home.arabic;
  if (!hasArabic()) {
    if (state.home.status === 'error' || state.home.sessionLoaded) {
      root.innerHTML = `<div class="state-card glass-panel">
        <div class="empty-ic">${icons.retry}</div>
        <h3>مفيش محتوى عربي دلوقتي</h3>
        <p>تأكد من الاتصال بالإنترنت وجرّب تاني</p>
        <button class="btn-primary" type="button" data-action="retry-arabic">${icons.retry} حاول تاني</button>
      </div>`;
    } else {
      root.innerHTML = `<section class="section">${cardSkeletons(4)}</section><section class="section">${trackSkeletons(6)}</section>`;
    }
    return;
  }
  root.innerHTML = arabicBlockHtml(ar, { compact: false });
}

async function openArabic({ push = true } = {}) {
  state.page = { type: 'arabic' };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  renderArabicPage();
  window.scrollTo({ top: 0 });
  if (!hasArabic() && !homePromise) {
    try {
      const ar = await fetchArabic();
      applyArabic(ar);
      if (hasHomeContent()) {
        state.home.status = 'ready';
        writeHomeCache();
      }
    } catch {
      /* renderArabicPage shows the retry state */
    }
    if (state.page && state.page.type === 'arabic') renderArabicPage();
  }
}

function archiveItemFromId(id, seed) {
  if (seed) return seed;
  const identifier = String(id || '').replace(/^ia:/, '');
  const art = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
  return {
    id: `ia:${identifier}`,
    source: 'archive',
    kind: 'archive-item',
    identifier,
    name: identifier,
    owner: 'أرشيف الإنترنت',
    artwork: { '150x150': art, '480x480': art, '1000x1000': art },
  };
}

function renderArchivePage(item, info, tracks) {
  const root = $('#view-page');
  const key = registerList(tracks, 'archive-' + item.identifier);
  $('#topbarTitle').textContent = item.name;
  root.innerHTML = `
    <div class="page-hero">
      <div class="page-cover">${artHtml(item.artwork, item.name, '1000x1000')}</div>
      <div class="page-info">
        <div class="page-kind">أرشيف الإنترنت ${sourceBadge('archive')}</div>
        <h1>${esc(item.name)}</h1>
        <div class="page-sub">${esc(info.creator || item.owner || 'أرشيف الإنترنت')} · ${tracks.length} أغنية كاملة</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} تشغيل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
        </div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>الأغاني</h2><span class="section-sub">${tracks.length} أغنية</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>مفيش ملفات صوتية هنا</h3><p>جرّب نتيجة تانية من الأرشيف.</p></div>`}
    </section>`;
}

async function openArchive(id, { push = true } = {}) {
  const seed = archiveRegistry.get(id);
  const item = archiveItemFromId(id, seed);
  state.page = { type: 'archive', id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  window.scrollTo({ top: 0 });
  const cached = archiveTracksCache.get(item.identifier);
  if (cached) {
    renderArchivePage(item, cached.info, cached.tracks);
    return;
  }
  renderPageLoading(item.name);
  try {
    const res = await archive.itemTracks(item.identifier);
    archiveTracksCache.set(item.identifier, res);
    if (!state.page || state.page.type !== 'archive' || state.page.id !== id) return;
    renderArchivePage(item, res.info, res.tracks);
  } catch (err) {
    if (!state.page || state.page.type !== 'archive' || state.page.id !== id) return;
    renderPageError('تعذّر تحميل الأرشيف');
  }
}

function itunesAlbumFromId(id, seed) {
  if (seed) return seed;
  const collectionId = String(id || '').replace(/^itunes-album:/, '');
  return { id: `itunes-album:${collectionId}`, source: 'itunes', kind: 'itunes-album', collectionId, name: 'ألبوم', owner: '', artwork: null, trackCount: 0 };
}

function renderItunesAlbumPage(album, tracks) {
  const root = $('#view-page');
  const key = registerList(tracks, 'itunes-album-' + album.collectionId);
  $('#topbarTitle').textContent = album.name;
  root.innerHTML = `
    <div class="page-hero">
      <div class="page-cover">${artHtml(album.artwork, album.name, '1000x1000')}</div>
      <div class="page-info">
        <div class="page-kind">ألبوم · آيتونز ${sourceBadge('itunes')}</div>
        <h1>${esc(album.name)}</h1>
        <div class="page-sub">${esc(album.owner || 'فنان')} · ${tracks.length} أغنية · مقاطع تجربة 30 ثانية</div>
        <div class="page-actions">
          <button class="btn-primary" type="button" data-action="play-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.play} تشغيل</button>
          <button class="btn-glass" type="button" data-action="shuffle-list" data-list="${esc(key)}" ${tracks.length ? '' : 'disabled'}>${icons.shuffle} عشوائي</button>
        </div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>الأغاني</h2><span class="section-sub">${tracks.length} أغنية</span></div>
      ${tracks.length
        ? trackListHtml(tracks, key)
        : `<div class="empty-card glass-panel"><div class="empty-ic">${icons.note}</div><h3>مفيش أغاني متاحة</h3><p>جرّب ألبوم تاني.</p></div>`}
    </section>`;
}

async function openItunesAlbum(id, { push = true } = {}) {
  const seed = itunesAlbumRegistry.get(id);
  const albumSeed = itunesAlbumFromId(id, seed);
  state.page = { type: 'itunes-album', id };
  if (push) history.pushState({ page: state.page }, '');
  hideAllViews();
  $('#view-page').hidden = false;
  updateTopbar();
  window.scrollTo({ top: 0 });
  const cached = itunesAlbumCache.get(albumSeed.collectionId);
  if (cached) {
    renderItunesAlbumPage({ ...albumSeed, ...cached.album }, cached.tracks);
    return;
  }
  renderPageLoading(albumSeed.name);
  try {
    const res = await itunes.lookupAlbum(albumSeed.collectionId, 50);
    itunesAlbumCache.set(albumSeed.collectionId, res);
    if (!state.page || state.page.type !== 'itunes-album' || state.page.id !== id) return;
    renderItunesAlbumPage({ ...albumSeed, ...res.album }, res.tracks);
  } catch (err) {
    if (!state.page || state.page.type !== 'itunes-album' || state.page.id !== id) return;
    renderPageError('تعذّر تحميل الألبوم');
  }
}

function retryPage() {
  if (!state.page) return;
  if (state.page.type === 'playlist') openPlaylist(state.page.id, { push: false });
  else if (state.page.type === 'artist') openArtist(state.page.id, { push: false });
  else if (state.page.type === 'archive') openArchive(state.page.id, { push: false });
  else if (state.page.type === 'itunes-album') openItunesAlbum(state.page.id, { push: false });
  else if (state.page.type === 'arabic') openArabic({ push: false });
}

function openPageRef(page, { push = true } = {}) {
  if (!page || !page.type) return;
  if (page.type === 'playlist') openPlaylist(page.id, { push });
  else if (page.type === 'artist') openArtist(page.id, { push });
  else if (page.type === 'archive') openArchive(page.id, { push });
  else if (page.type === 'itunes-album') openItunesAlbum(page.id, { push });
  else if (page.type === 'arabic') openArabic({ push });
}

function closePage() {
  history.back();
}

/* ---------- tabs ---------- */

function switchTab(tab, { push = true } = {}) {
  if (!TABS.includes(tab)) tab = 'home';
  // Switching tabs never stops playback: browsing keeps the music going.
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
  if (!state.seeking) {
    const seek = $('#seek');
    if (seek) {
      seek.value = String(Math.round(pct * 10));
      seek.style.setProperty('--p', `${pct}%`);
    }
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
  $('#npArtist').textContent = track.artist;
  document.title = `${track.title} — ${track.artist} · نغم`;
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
  $('#miniArtist').textContent = t.artist;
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
    const t = pl.tracks.find((x) => x.id === id);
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
  if (!state.page && state.tab === 'home' && state.home.status === 'ready') renderHome();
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
  if (t.permalink) {
    return /^https?:\/\//.test(t.permalink) ? t.permalink : `https://audius.co/${t.permalink.replace(/^\/+/, '')}`;
  }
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
      <div class="set-title">مصادر نغم</div>
      <p class="set-note">بحث واحد لكل حاجة: أوديوس · آيتونز (٣٠ ثانية) · راديو مباشر · أرشيف الإنترنت · ساوند كلاود · يوتيوب.</p>
    </div>`;
  backdrop.hidden = false;
}

/* ---------- link player panels (YouTube iframe + SoundCloud widget) ---------- */

function findNextYouTube(list, fromIndex) {
  if (!Array.isArray(list)) return null;
  for (let i = (fromIndex || 0) + 1; i < list.length; i++) {
    if (list[i] && list[i].source === 'youtube') return { track: list[i], index: i };
  }
  return null;
}

function showYouTubePlayer({ url, title, author, thumb }) {
  const panel = $('#ytPanel');
  if (panel) panel.hidden = false;
  const ytThumb = $('#ytThumb');
  if (ytThumb) {
    const src = safeUrl(thumb);
    ytThumb.innerHTML = src
      ? `<img src="${esc(src)}" alt="" decoding="async">`
      : `<div class="art art-ph">${icons.youtube}</div>`;
  }
  const titleEl = $('#ytTitle');
  if (titleEl) titleEl.textContent = title || 'فيديو يوتيوب';
  const authorEl = $('#ytAuthor');
  if (authorEl) authorEl.textContent = author || '';
  const open = $('#ytOpen');
  if (open) {
    open.href = url;
    open.hidden = false;
  }
  const hint = $('#ytHint');
  if (hint) hint.textContent = '';
}

function playYouTubeTrack(track, list = null, index = -1) {
  if (!track || !track.youtube || !track.youtube.videoId) return;
  if (Array.isArray(list) && index >= 0) state.ytQueue = { list, index };
  const errEl = $('#linkError');
  if (errEl) errEl.hidden = true;
  // Audio only: the player runs an offscreen YouTube iframe, no video panel on screen.
  if (player) player.playList([track], 0);
}

function playNextYouTube() {
  const nxt = findNextYouTube(state.ytQueue.list, state.ytQueue.index);
  if (!nxt) {
    showToast('مفيش نتيجة يوتيوب تانية');
    return;
  }
  playYouTubeTrack(nxt.track, state.ytQueue.list, nxt.index);
}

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
  if (ytController && state.yt.status === 'playing') ytController.pause();
  if (scController) scController.mount(url);
  fetchSoundCloudMeta(url).then((meta) => {
    if (!meta) return;
    if (titleEl) titleEl.textContent = meta.title || 'أغنية ساوند كلاود';
    if (authorEl) authorEl.textContent = meta.author ? `على SoundCloud · ${meta.author}` : 'على SoundCloud';
    const thumb = safeUrl(meta.thumbnail);
    if (thumbEl) {
      thumbEl.innerHTML = thumb
        ? `<img src="${esc(thumb)}" alt="" loading="lazy">`
        : `<div class="art art-ph">${icons.cloud}</div>`;
    }
  });
}

function initPlayPanels() {
  const ytMount = $('#ytMount');
  if (ytMount) {
    ytController = new YouTubePlayerController({
      mountEl: ytMount,
      toggleBtn: $('#ytToggle'),
      onPlay: () => {
        if (player && player.playing) player.pause();
        if (scController && state.sc.status === 'playing') scController.pause();
      },
      onState: (st) => {
        state.yt.status = st;
        const btn = $('#ytToggle');
        if (btn) {
          btn.innerHTML = st === 'playing' ? icons.pause : icons.play;
          btn.setAttribute('aria-label', st === 'playing' ? 'إيقاف يوتيوب' : 'تشغيل يوتيوب');
        }
        const hint = $('#ytHint');
        if (hint) {
          hint.textContent =
            st === 'playing'
              ? 'شغّال من مشغل يوتيوب الرسمي'
              : st === 'loading'
                ? 'جاري تجهيز المشغل…'
                : '';
        }
      },
      onError: (code) => {
        const msg = friendlyYouTubeError(code);
        const hint = $('#ytHint');
        if (hint) hint.textContent = msg;
        showToast(msg);
        const nextBtn = $('#ytNextBtn');
        if (nextBtn) nextBtn.hidden = !findNextYouTube(state.ytQueue.list, state.ytQueue.index);
      },
    });
  }

  const scFrame = $('#scFrame');
  if (scFrame) {
    scController = new SoundCloudWidgetController({
      frame: scFrame,
      metaEl: $('#scMeta'),
      toggleBtn: $('#scToggle'),
      onPlay: () => {
        if (player && player.playing) player.pause();
        if (ytController && state.yt.status === 'playing') ytController.pause();
      },
      onState: (st) => {
        state.sc.status = st;
        const btn = $('#scToggle');
        if (btn) {
          btn.innerHTML = st === 'playing' ? icons.pause : icons.play;
          btn.setAttribute('aria-label', st === 'playing' ? 'إيقاف ساوند كلاود' : 'تشغيل ساوند كلاود');
        }
        const hint = $('#scHint');
        if (hint) {
          hint.textContent =
            st === 'playing'
              ? 'شغّال من مشغل SoundCloud الرسمي'
              : st === 'loading'
                ? 'جاري تجهيز المشغل…'
                : st === 'error'
                  ? 'تعذّر تشغيل الرابط ده، جرّب رابط تاني'
                  : '';
        }
      },
    });
  }

  const linkForm = $('#linkForm');
  if (linkForm) {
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
  preloadYouTubeApi();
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
    case 'playlist': {
      if (state.tab === 'search' && state.search.query) store.addRecentSearch(state.search.query);
      openPlaylist(el.dataset.id);
      break;
    }
    case 'artist': {
      if (state.tab === 'search' && state.search.query) store.addRecentSearch(state.search.query);
      openArtist(el.dataset.id);
      break;
    }
    case 'archive': {
      if (state.tab === 'search' && state.search.query) store.addRecentSearch(state.search.query);
      openArchive(el.dataset.id);
      break;
    }
    case 'itunes-album': {
      if (state.tab === 'search' && state.search.query) store.addRecentSearch(state.search.query);
      openItunesAlbum(el.dataset.id);
      break;
    }
    case 'open-arabic':
      openArabic();
      break;
    case 'retry-arabic': {
      state.home.arabic = { tracks: [], radio: [], archive: [], sc: [] };
      if (state.page && state.page.type === 'arabic') renderArabicPage();
      loadHome(true);
      break;
    }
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
    case 'play-trending':
      if (state.home.tracks.length) player.playList(state.home.tracks, 0);
      else if (state.home.status === 'idle' || state.home.status === 'loading') showToast('لسه بجيب الأغاني…');
      else loadHome(true);
      break;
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
    case 'search-term': {
      const q = el.dataset.q || '';
      submitSearchTerm(q);
      break;
    }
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
    case 'yt-next':
      playNextYouTube();
      break;
    case 'close-yt-panel': {
      if (ytController) {
        ytController.pause();
        ytController.destroyPlayer();
      }
      const p = $('#ytPanel');
      if (p) p.hidden = true;
      state.yt.status = 'idle';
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
      if (!scController.toggle()) {
        const hint = $('#scHint');
        if (hint) hint.textContent = 'استخدم أزرار المشغل نفسه للتشغيل';
      }
      break;
    }
    case 'yt-toggle': {
      if (!ytController || !ytController.toggle()) {
        const hint = $('#ytHint');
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

  // swiping down from the sheet's top edge closes it
  const npTop = $('.np-top');
  let touchStartY = null;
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

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.tab === 'home' && state.home.status === 'error') {
      // no automatic retry storm; user can tap retry
    }
  });
}

function bindPlayerEvents() {
  player.addEventListener('track', (e) => {
    updateMini();
    updateNowPlaying(e.detail);
    if (scController && state.sc.status === 'playing') scController.pause();
    if (ytController && state.yt.status === 'playing') ytController.pause();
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

function init() {
  $$('[data-icon]').forEach((el) => {
    el.innerHTML = icons[el.dataset.icon] || '';
  });
  debouncer = new Debouncer(350);
  player = new Player($('#audio'));
  document.documentElement.dataset.theme = settings.theme;
  player.setQuality(settings.quality);
  bindPlayerEvents();
  initPlayPanels();
  bindGlobalEvents();
  history.replaceState({ tab: 'home' }, '');
  switchTab('home', { push: false });
  loadHome();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

init();
