import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUrl,
  streamUrlFor,
  normalizeNodes,
  NodePool,
  requestJson,
  formatDuration,
  formatCount,
  greetingForHour,
  artworkUrl,
  artworkSrcset,
  normalizeTrack,
  normalizePlaylist,
  normalizeUser,
  createQueue,
  shuffleIndices,
  setShuffle,
  setRepeat,
  jumpTo,
  nextTrack,
  prevTrack,
  Debouncer,
  isValidSoundCloudUrl,
  soundcloudEmbedUrl,
  soundcloudOEmbedUrl,
} from '../js/core.js';

test('buildUrl strips slashes and always adds app_name', () => {
  const url = buildUrl('https://node.example/', '/v1/tracks/trending/', { time: 'week', limit: 20 });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://node.example/v1/tracks/trending');
  assert.equal(u.searchParams.get('app_name'), 'nagham');
  assert.equal(u.searchParams.get('time'), 'week');
  assert.equal(u.searchParams.get('limit'), '20');
});

test('buildUrl skips empty params and keeps an explicit app_name', () => {
  const url = buildUrl('https://node.example', 'v1/tracks/search', { query: 'Amr Diab', limit: undefined, app_name: 'other' });
  const u = new URL(url);
  assert.equal(u.searchParams.get('query'), 'Amr Diab');
  assert.equal(u.searchParams.has('limit'), false);
  assert.equal(u.searchParams.get('app_name'), 'other');
});

test('streamUrlFor builds the Audius stream endpoint', () => {
  assert.equal(
    streamUrlFor('abc123', 'https://node.example'),
    'https://node.example/v1/tracks/abc123/stream?app_name=nagham',
  );
});

test('normalizeNodes reads an array or { data: [...] } and drops junk/dupes', () => {
  assert.deepEqual(
    normalizeNodes(['https://a.example/', 'https://a.example', 'not a url', { host: 'https://b.example/api' }, 42]),
    ['https://a.example', 'https://b.example'],
  );
  assert.deepEqual(normalizeNodes({ data: ['https://c.example'] }), ['https://c.example']);
  assert.deepEqual(normalizeNodes(null), []);
  assert.deepEqual(normalizeNodes({ data: [] }), []);
});

test('NodePool orders fresh nodes first and resets after success', () => {
  const pool = new NodePool(['https://a.example', 'https://b.example', 'https://c.example']);
  pool.reportFailure('https://a.example');
  assert.deepEqual(pool.order(), ['https://b.example', 'https://c.example', 'https://a.example']);
  pool.reportFailure('https://b.example');
  assert.deepEqual(pool.order(), ['https://c.example', 'https://a.example', 'https://b.example']);
  pool.reportSuccess('https://a.example');
  assert.deepEqual(pool.order(), ['https://a.example', 'https://c.example', 'https://b.example']);
});

function fakeFetch(handler) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    return handler(url, calls.length);
  };
  impl.calls = calls;
  return impl;
}

function res(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    },
  };
}

test('requestJson fails over to the next node on HTTP 5xx', async () => {
  const pool = new NodePool(['https://dead.example', 'https://good.example']);
  const fetchImpl = fakeFetch(async (url) => {
    if (url.startsWith('https://dead.example')) return res(503, {});
    return res(200, { data: [{ id: 't1' }] });
  });
  const out = await requestJson('/v1/tracks/trending', { limit: 5 }, { pool, fetchImpl });
  assert.equal(out.node, 'https://good.example');
  assert.equal(out.attempts, 2);
  assert.deepEqual(out.data.data, [{ id: 't1' }]);
  assert.equal(fetchImpl.calls.length, 2);
  // the healthy node answers first next time
  assert.deepEqual(pool.order(), ['https://good.example', 'https://dead.example']);
});

test('requestJson fails over when fetch rejects or JSON is broken', async () => {
  const pool = new NodePool(['https://a.example', 'https://b.example', 'https://c.example']);
  const fetchImpl = fakeFetch(async (url) => {
    if (url.startsWith('https://a.example')) throw new Error('network down');
    if (url.startsWith('https://b.example')) return res(200, new SyntaxError('bad json'));
    return res(200, { data: [] });
  });
  const out = await requestJson('/v1/users/search', { query: 'x' }, { pool, fetchImpl });
  assert.equal(out.node, 'https://c.example');
  assert.equal(out.attempts, 3);
});

test('requestJson stops after maxAttempts and throws failover', async () => {
  const pool = new NodePool(['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example']);
  const fetchImpl = fakeFetch(async () => res(502, {}));
  await assert.rejects(
    requestJson('/v1/tracks/trending', {}, { pool, fetchImpl, maxAttempts: 2 }),
    (err) => err.kind === 'failover' && err.errors.length === 2,
  );
  assert.equal(fetchImpl.calls.length, 2);
});

test('requestJson does not fail over on a 404', async () => {
  const pool = new NodePool(['https://a.example', 'https://b.example']);
  const fetchImpl = fakeFetch(async () => res(404, {}));
  await assert.rejects(
    requestJson('/v1/tracks/nope', {}, { pool, fetchImpl }),
    (err) => err.kind === 'http' && err.status === 404,
  );
  assert.equal(fetchImpl.calls.length, 1);
});

test('requestJson throws when there are no nodes', async () => {
  await assert.rejects(
    requestJson('/v1/tracks/trending', {}, { nodes: [], fetchImpl: fakeFetch(async () => res(200, {})) }),
    (err) => err.kind === 'no_nodes',
  );
});

test('formatDuration handles minutes, hours and bad input', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(7), '0:07');
  assert.equal(formatDuration(187), '3:07');
  assert.equal(formatDuration(3725), '1:02:05');
  assert.equal(formatDuration('125.9'), '2:05');
  assert.equal(formatDuration(null), '--:--');
  assert.equal(formatDuration(-4), '--:--');
  assert.equal(formatDuration('abc'), '--:--');
});

test('formatCount and greetingForHour', () => {
  assert.equal(formatCount(900), '900');
  assert.equal(formatCount(12000), '12 ألف');
  assert.equal(formatCount(2500000), '2.5 مليون');
  assert.equal(greetingForHour(8), 'صباح الخير');
  assert.equal(greetingForHour(14), 'نهارك سعيد');
  assert.equal(greetingForHour(20), 'مساء الخير');
  assert.equal(greetingForHour(2), 'سهرة هادئة');
});

test('artwork helpers pick sizes and build srcset', () => {
  const art = {
    '150x150': 'https://img/150.jpg',
    '480x480': 'https://img/480.jpg',
    '1000x1000': 'https://img/1000.jpg',
  };
  assert.equal(artworkUrl(art), 'https://img/480.jpg');
  assert.equal(artworkUrl(art, '150x150'), 'https://img/150.jpg');
  assert.equal(artworkUrl(null), '');
  assert.equal(artworkSrcset(art), 'https://img/150.jpg 150w, https://img/480.jpg 480w, https://img/1000.jpg 1000w');
  assert.equal(artworkSrcset(null), '');
});

test('normalizeTrack / normalizePlaylist / normalizeUser shape API data', () => {
  const track = normalizeTrack({
    id: 'T1',
    title: 'Habibi',
    user: { id: 'U1', name: 'Artist' },
    artwork: { '150x150': 'a' },
    duration: 200,
    is_streamable: false,
    play_count: 55,
    permalink: '/artist/habibi',
  });
  assert.equal(track.id, 'T1');
  assert.equal(track.artistId, 'U1');
  assert.equal(track.artist, 'Artist');
  assert.equal(track.streamable, false);
  assert.equal(normalizeTrack({ id: 'a', user: { profile_picture: { '150x150': 'pic' } } }).artistArtwork['150x150'], 'pic');
  assert.equal(track.duration, 200);
  assert.equal(normalizeTrack({}), null);
  assert.equal(normalizeTrack(null), null);
  assert.equal(normalizeTrack({ id: 'x' }).title, 'بدون عنوان');
  assert.equal(normalizeTrack({ id: 'x' }).streamable, true);

  const pl = normalizePlaylist({
    id: 'P1',
    playlist_name: 'Mix',
    user: { id: 'U1', name: 'Artist' },
    total_track_count: 12,
    tracks: [{ id: 'T1', title: 'A', artwork: { '150x150': 'x' } }],
  });
  assert.equal(pl.name, 'Mix');
  assert.equal(pl.trackCount, 12);
  assert.equal(pl.tracks.length, 1);
  assert.deepEqual(pl.artwork, { '150x150': 'x' });

  const user = normalizeUser({ id: 'U1', handle: 'artist', profile_picture: { '150x150': 'p' }, follower_count: 3, track_count: 9 });
  assert.equal(user.name, 'artist');
  assert.equal(user.followers, 3);
  assert.equal(user.trackCount, 9);
  assert.equal(normalizeUser({}), null);
});

function tracks(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));
}

test('createQueue clamps the start index', () => {
  const q = createQueue(tracks(3), 99);
  assert.equal(q.currentIndex, 2);
  assert.equal(q.position, 2);
  assert.deepEqual(q.order, [0, 1, 2]);
  assert.equal(createQueue([], 0).currentIndex, -1);
});

test('nextTrack with repeat off ends on the last track', () => {
  let q = createQueue(tracks(3), 2);
  const r = nextTrack(q, { manual: true });
  assert.equal(r.ended, true);
  assert.equal(r.index, 2);
  q = jumpTo(q, 0);
  const r2 = nextTrack(q, { manual: true });
  assert.equal(r2.ended, false);
  assert.equal(r2.index, 1);
});

test('nextTrack with repeat all wraps around', () => {
  let q = setRepeat(createQueue(tracks(3), 2), 'all');
  const r = nextTrack(q, { auto: true });
  assert.equal(r.ended, false);
  assert.equal(r.index, 0);
  assert.equal(r.queue.position, 0);
});

test('repeat one repeats on natural end but still advances when next is pressed', () => {
  const q = setRepeat(createQueue(tracks(3), 0), 'one');
  const auto = nextTrack(q, { auto: true });
  assert.equal(auto.same, true);
  assert.equal(auto.index, 0);
  const manual = nextTrack(q, { manual: true });
  assert.equal(manual.same, false);
  assert.equal(manual.index, 1);
});

test('prevTrack goes back, wraps with repeat all, stays at start otherwise', () => {
  let q = createQueue(tracks(3), 1);
  assert.equal(prevTrack(q).index, 0);
  assert.equal(prevTrack(jumpTo(q, 0)).same, true);
  const wrapped = prevTrack(setRepeat(jumpTo(q, 0), 'all'));
  assert.equal(wrapped.index, 2);
});

test('shuffle keeps the current track first and includes every track once (deterministic rng)', () => {
  const seq = [0.1, 0.9, 0.4, 0.7, 0.2];
  let i = 0;
  const rng = () => seq[i++ % seq.length];
  const order = shuffleIndices(6, rng, 3);
  assert.equal(order[0], 3);
  assert.deepEqual([...order].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
});

test('setShuffle / setShuffle(false) preserves the playing track', () => {
  let i = 0;
  const rng = () => [0.2, 0.8, 0.5, 0.9, 0.1][i++ % 5];
  let q = createQueue(tracks(5), 2);
  q = setShuffle(q, true, rng);
  assert.equal(q.shuffle, true);
  assert.equal(q.currentIndex, 2);
  assert.equal(q.order[q.position], 2);
  q = nextTrack(q, { manual: true }).queue;
  const playing = q.currentIndex;
  q = setShuffle(q, false);
  assert.equal(q.shuffle, false);
  assert.equal(q.currentIndex, playing);
  assert.deepEqual(q.order, [0, 1, 2, 3, 4]);
  assert.equal(q.order[q.position], playing);
});

test('jumpTo finds a track inside shuffled order', () => {
  let q = createQueue(tracks(4), 0);
  q = setShuffle(q, true, () => 0.5);
  q = jumpTo(q, 3);
  assert.equal(q.currentIndex, 3);
  assert.equal(q.order[q.position], 3);
  assert.equal(jumpTo(q, 99), q);
});

test('Debouncer fires once after the delay and cancels earlier calls', () => {
  const pending = new Map();
  let nextId = 1;
  const timers = {
    setTimeout: (fn) => {
      const id = nextId++;
      pending.set(id, fn);
      return id;
    },
    clearTimeout: (id) => pending.delete(id),
  };
  const d = new Debouncer(300, timers);
  const calls = [];
  const t1 = d.schedule((tok) => calls.push(['first', tok]));
  const t2 = d.schedule((tok) => calls.push(['second', tok]));
  assert.equal(d.isCurrent(t1), false);
  assert.equal(d.isCurrent(t2), true);
  assert.equal(pending.size, 1);
  for (const fn of [...pending.values()]) fn();
  pending.clear();
  assert.deepEqual(calls, [['second', t2]]);
  assert.equal(d.isCurrent(t2), true);
  const t3 = d.invalidate();
  assert.equal(d.isCurrent(t2), false);
  assert.equal(d.isCurrent(t3), true);
});

test('SoundCloud URL validation and widget URLs', () => {
  assert.equal(isValidSoundCloudUrl('https://soundcloud.com/artist/track'), true);
  assert.equal(isValidSoundCloudUrl('https://on.soundcloud.com/abc123'), true);
  assert.equal(isValidSoundCloudUrl('https://w.soundcloud.com/player/?url=x'), false);
  assert.equal(isValidSoundCloudUrl('https://soundcloud.com/'), false);
  assert.equal(isValidSoundCloudUrl('https://evil.com/soundcloud.com/x'), false);
  assert.equal(isValidSoundCloudUrl('javascript:alert(1)'), false);
  assert.equal(isValidSoundCloudUrl(''), false);
  const embed = soundcloudEmbedUrl('https://soundcloud.com/a/b');
  assert.ok(embed.startsWith('https://w.soundcloud.com/player/?'));
  assert.equal(new URL(embed).searchParams.get('url'), 'https://soundcloud.com/a/b');
  assert.equal(new URL(embed).searchParams.get('auto_play'), 'false');
  assert.equal(soundcloudOEmbedUrl('https://soundcloud.com/a/b'), 'https://soundcloud.com/oembed?format=json&url=https%3A%2F%2Fsoundcloud.com%2Fa%2Fb');
});
