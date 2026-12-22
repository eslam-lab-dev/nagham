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
import * as audius from './js/audius.js';
import { store } from './js/store.js';
import { Player } from './js/player.js';
import { SoundCloudWidgetController, fetchSoundCloudMeta } from './js/soundcloud.js';
import { icons } from './js/icons.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const TABS = ['home', 'search', 'library', 'soundcloud'];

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
  home: { status: 'idle', tracks: [], playlists: [], artists: [] },
  search: { query: '', results: null, status: 'idle' },
  sc: { status: 'idle' },
  seeking: false,
  toastTimer: null,
};

const listRegistry = new Map();
const playlistRegistry = new Map();
const artistRegistry = new Map();
let listCounter = 0;
let player = null;
let scController = null;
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

function trackRowHtml(t, listKey, i) {
  const liked = store.isLiked(t.id);
  const disabled = t.streamable === false;
  const active = player && player.current && player.current.id === t.id;
  const sub = [t.artist, t.plays ? `${formatCount(t.plays)} تشغيل` : ''].filter(Boolean).join(' · ');
  return `<div class="trow${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}" data-track-id="${esc(t.id)}">
    <button class="trow-main" type="button" data-action="track" data-list="${esc(listKey)}" data-index="${i}" ${disabled ? 'disabled' : ''} aria-label="تشغيل ${esc(t.title)} — ${esc(t.artist)}">
      <span class="trow-art-wrap">${artHtml(t.artwork, t.title)}<span class="trow-eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
      <span class="trow-text"><span class="trow-title">${esc(t.title)}</span><span class="trow-artist">${esc(sub)}</span></span>
    </button>
    <button class="trow-like${liked ? ' active' : ''}" type="button" data-action="like" data-id="${esc(t.id)}" aria-label="${liked ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}" aria-pressed="${liked}">${liked ? icons.heartFill : icons.heart}</button>
    <span class="trow-dur">${disabled ? 'غير متاح' : formatDuration(t.duration)}</span>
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
    <span class="pcard-sub">${esc(pl.owner || 'قائمة تشغيل')}</span>
  </button>`;
}

function artistCardHtml(artist) {
  artistRegistry.set(artist.id, artist);
  return `<button class="acard" type="button" data-action="artist" data-id="${esc(artist.id)}" aria-label="فتح صفحة الفنان ${esc(artist.name)}">
    <span class="acard-art">${artHtml(artist.artwork, artist.name)}</span>
    <span class="acard-name">${esc(artist.name)}</span>
    <span class="acard-sub">فنان</span>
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
    <section class="section"><div class="section-head"><h2>أغاني رائجة</h2></div>${trackSkeletons(5)}</section>
    <section class="section"><div class="section-head"><h2>قوائم رائجة</h2></div>${cardSkeletons(3)}</section>`;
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

async function loadHome(force = false) {
  const h = state.home;
  if (!force && (h.status === 'loading' || h.status === 'ready')) return;
  h.status = 'loading';
  if (state.tab === 'home' && !state.page) renderHome();
  const [tracksRes, playlistsRes] = await Promise.allSettled([
    audius.trendingTracks(20),
    audius.trendingPlaylists(12),
  ]);
  const tracks = tracksRes.status === 'fulfilled' ? tracksRes.value : [];
  const playlists = playlistsRes.status === 'fulfilled' ? playlistsRes.value : [];
  if (!tracks.length && !playlists.length) {
    h.status = 'error';
  } else {
    h.status = 'ready';
    h.tracks = tracks;
    h.playlists = playlists;
    h.artists = deriveArtists(tracks);
  }
  if (state.tab === 'home' && !state.page) renderHome();
}

/* ---------- search ---------- */

function renderSearchIdle() {
  const body = $('#searchBody');
  if (!body) return;
  const recent = store.recentSearches();
  body.innerHTML = `<div class="search-idle">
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

function renderSearchResults() {
  const r = state.search.results;
  const body = $('#searchBody');
  if (!body) return;
  if (!r || (!r.tracks.length && !r.playlists.length && !r.users.length)) {
    const q = r ? r.query : state.search.query;
    body.innerHTML = `<div class="state-card glass-panel"><div class="empty-ic">${icons.search}</div><h3>مفيش نتايج لـ «${esc(q)}»</h3><p>جرّب كلمة تانية أو اسم فنان</p></div>`;
    return;
  }
  const parts = [];
  if (r.tracks.length) {
    const key = registerList(r.tracks, 'search-tracks');
    parts.push(`<section class="results-block"><div class="section-head"><h2>أغاني</h2><span class="section-sub">${r.tracks.length} نتيجة</span></div>${trackListHtml(r.tracks, key)}</section>`);
  }
  if (r.playlists.length) {
    parts.push(`<section class="results-block"><div class="section-head"><h2>قوائم</h2></div><div class="hscroll">${r.playlists.map(playlistCardHtml).join('')}</div></section>`);
  }
  if (r.users.length) {
    parts.push(`<section class="results-block"><div class="section-head"><h2>فنانين</h2></div><div class="hscroll">${r.users.map(artistCardHtml).join('')}</div></section>`);
  }
  body.innerHTML = parts.join('');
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
  const [tracksRes, playlistsRes, usersRes] = await Promise.allSettled([
    audius.searchTracks(q, 20),
    audius.searchPlaylists(q, 8),
    audius.searchUsers(q, 8),
  ]);
  if (seq !== searchSeq || state.search.query !== q) return;
  if (tracksRes.status === 'rejected' && playlistsRes.status === 'rejected' && usersRes.status === 'rejected') {
    state.search.results = null;
    renderSearchError();
    return;
  }
  state.search.results = {
    query: q,
    tracks: tracksRes.status === 'fulfilled' ? tracksRes.value : [],
    playlists: playlistsRes.status === 'fulfilled' ? playlistsRes.value : [],
    users: usersRes.status === 'fulfilled' ? usersRes.value : [],
  };
  renderSearchResults();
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

function retryPage() {
  if (!state.page) return;
  if (state.page.type === 'playlist') openPlaylist(state.page.id, { push: false });
  else if (state.page.type === 'artist') openArtist(state.page.id, { push: false });
}

function closePage() {
  history.back();
}

/* ---------- tabs ---------- */

function switchTab(tab, { push = true } = {}) {
  if (!TABS.includes(tab)) tab = 'home';
  if (tab !== 'soundcloud' && scController && state.sc.status === 'playing') {
    scController.pause();
  }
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
  const dur = player.duration;
  const cur = player.currentTime;
  const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
  const curEl = $('#curTime');
  const durEl = $('#durTime');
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
  if (t.permalink) {
    return /^https?:\/\//.test(t.permalink) ? t.permalink : `https://audius.co/${t.permalink.replace(/^\/+/, '')}`;
  }
  return 'https://audius.co';
}

async function copyCurrentLink() {
  const url = currentTrackUrl();
  if (!url) return;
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
  const data = { title: `${t.title} — ${t.artist}`, text: `اسمع «${t.title}» لـ ${t.artist}`, url };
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

/* ---------- soundcloud ---------- */

function initSoundCloud() {
  scController = new SoundCloudWidgetController({
    frame: $('#scFrame'),
    metaEl: $('#scMeta'),
    toggleBtn: $('#scToggle'),
    onPlay: () => {
      if (player && player.playing) player.pause();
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

  const form = $('#scForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#scInput');
    const url = input.value.trim();
    const errEl = $('#scError');
    if (!isValidSoundCloudUrl(url)) {
      errEl.textContent = 'الرابط مش رابط SoundCloud صحيح. الصق رابط أغنية أو قائمة زي https://soundcloud.com/artist/track';
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    $('#scResult').hidden = false;
    $('#scTitle').textContent = 'جاري التحميل…';
    $('#scAuthor').textContent = '';
    $('#scThumb').innerHTML = '';
    $('#scHint').textContent = 'جاري تجهيز المشغل…';
    scController.mount(url);
    const meta = await fetchSoundCloudMeta(url);
    if (meta) {
      $('#scTitle').textContent = meta.title || 'أغنية ساوند كلاود';
      $('#scAuthor').textContent = meta.author ? `على SoundCloud · ${meta.author}` : 'على SoundCloud';
      const thumb = safeUrl(meta.thumbnail);
      $('#scThumb').innerHTML = thumb
        ? `<img src="${esc(thumb)}" alt="" loading="lazy">`
        : `<div class="art art-ph">${icons.cloud}</div>`;
    } else {
      $('#scTitle').textContent = 'مشغل ساوند كلاود';
      $('#scAuthor').textContent = 'لو المشغل ظهر تمام فالرابط شغال';
      $('#scThumb').innerHTML = `<div class="art art-ph">${icons.cloud}</div>`;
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
    case 'sc-toggle': {
      if (!scController.toggle()) {
        const hint = $('#scHint');
        if (hint) hint.textContent = 'استخدم أزرار المشغل نفسه للتشغيل';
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
      if (st.page.type === 'playlist') openPlaylist(st.page.id, { push: false });
      else if (st.page.type === 'artist') openArtist(st.page.id, { push: false });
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

function init() {
  $$('[data-icon]').forEach((el) => {
    el.innerHTML = icons[el.dataset.icon] || '';
  });
  debouncer = new Debouncer(350);
  player = new Player($('#audio'));
  bindPlayerEvents();
  initSoundCloud();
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
