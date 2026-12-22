import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SC_PROXIES,
  fetchViaProxy,
  searchSoundCloud,
  soundCloudClientId,
  resetSoundCloudApiState,
  soundCloudTranscodingCandidates,
  resolveSoundCloudStream,
  relayHealthSnapshot,
  SC_PROXY_TIMEOUT_MS,
} from '../js/soundcloud-api.js';

const CID_HTML = '<script>window.__sc_hydration = [{"hydratable":"apiClient","data":{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}];</script>';

const rawTrack = {
  id: 123456,
  kind: 'track',
  title: 'Tamally Maak',
  user: { id: 9, username: 'Mazzika' },
  duration: 260000,
  streamable: true,
  access: 'playable',
  policy: 'ALLOWED',
  artwork_url: 'https://i1.sndcdn.com/artworks-abc-large.jpg',
  permalink_url: 'https://soundcloud.com/mazzika/tamally-maak',
  playback_count: 1000,
  track_authorization: 'auth-token',
  media: {
    transcodings: [
      { url: 'https://api-v2.soundcloud.com/media/soundcloud:tracks:123/abc/hls', preset: 'aac_160k', quality: 'sq', format: { protocol: 'hls', mime_type: 'audio/mp4' } },
    ],
  },
};

function response(body, { status = 200, ok = status >= 200 && status < 300 } = {}) {
  return {
    ok,
    status,
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
    async json() {
      return body;
    },
  };
}

test.beforeEach(() => {
  resetSoundCloudApiState();
});

test('SC_PROXIES has several independent free relays', () => {
  assert.ok(SC_PROXIES.length >= 5);
  const target = 'https://api-v2.soundcloud.com/search/tracks?q=x';
  const urls = SC_PROXIES.map((wrap) => wrap(target));
  assert.equal(new Set(urls).size, urls.length);
  for (const u of urls) assert.ok(u.startsWith('https://') && decodeURIComponent(u).includes(target));
});

test('searchSoundCloud survives a dead proxy and uses the next one', async () => {
  resetSoundCloudApiState();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('soundcloud.com/') && !url.includes('api-v2')) return response(CID_HTML);
    if (url.includes('allorigins')) throw new Error('network down');
    if (url.includes('corsproxy.io')) return response({ collection: [rawTrack] });
    return response({ error: 'unexpected proxy' }, { status: 500 });
  };
  const tracks = await searchSoundCloud('عمرو دياب', 5, { fetchImpl, sleepImpl: async () => {} });
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].id, 'sc:123456');
  assert.equal(tracks[0].title, 'Tamally Maak');
  assert.equal(tracks[0].artist, 'Mazzika');
  assert.ok(calls.some((u) => u.includes('allorigins')), 'tried the first relay');
  assert.ok(calls.some((u) => u.includes('corsproxy.io')), 'fell through to the second relay');
});

test('fetchViaProxy retries the whole relay list on the next round', async () => {
  let failing = true;
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (failing) throw new Error('temporary');
    return response({ collection: [rawTrack] });
  };
  const wrapped = fetchViaProxy('https://api-v2.soundcloud.com/search/tracks?q=x', {
    fetchImpl,
    rounds: 2,
    backoffMs: 1,
    sleepImpl: async () => {
      failing = false;
    },
  });
  const data = await wrapped;
  assert.ok(Array.isArray(data.collection));
  assert.equal(calls, SC_PROXIES.length + 1);
});

test('a 401/403 client id is refreshed once and the search retried with the new id', async () => {
  resetSoundCloudApiState();
  const seenClientIds = [];
  let cidPageAvailable = false;
  const fetchImpl = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('soundcloud.com/') && !decoded.includes('api-v2.soundcloud.com')) {
      if (!cidPageAvailable) throw new Error('page blocked');
      return response(CID_HTML);
    }
    if (decoded.includes('api-v2.soundcloud.com/search/tracks')) {
      const cid = new URL(url).searchParams.get('client_id') || new URL(decoded).searchParams.get('client_id');
      seenClientIds.push(cid);
      // allorigins wraps the target; read the inner url for the client id when present.
      if (cid && cid !== 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') return response('denied', { status: 401 });
      return response({ collection: [rawTrack] });
    }
    return response('nope', { status: 404 });
  };
  const first = await soundCloudClientId(false, { fetchImpl });
  assert.match(first, /^[A-Za-z0-9]{32}$/);
  assert.notEqual(first, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');

  cidPageAvailable = true;
  const tracks = await searchSoundCloud('عمرو دياب', 5, { fetchImpl, sleepImpl: async () => {}, retryDelayMs: 0 });
  assert.equal(tracks.length, 1);
  assert.ok(seenClientIds.includes('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 'retried with the refreshed client id');
});

test('fetchViaProxy reports authFailed when every relay answers 401/403', async () => {
  const fetchImpl = async () => response('no', { status: 401 });
  await assert.rejects(
    () => fetchViaProxy('https://api-v2.soundcloud.com/search/tracks?q=x', { fetchImpl, rounds: 1, timeoutMs: 20 }),
    (err) => err.message === 'proxy_failed' && err.authFailed === true,
  );
});

test('fetchViaProxy unwraps allorigins /get responses', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('allorigins') && url.includes('/get')) return response({ contents: JSON.stringify({ collection: [rawTrack] }) });
    return response('down', { status: 502 });
  };
  const data = await fetchViaProxy('https://api-v2.soundcloud.com/search/tracks?q=x', { fetchImpl, rounds: 1, timeoutMs: 20 });
  assert.equal(data.collection.length, 1);
});

test('searchSoundCloud rejects after retrying when every relay stays down', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw new Error('down');
  };
  await assert.rejects(
    () => searchSoundCloud('test', 3, { fetchImpl, sleepImpl: async () => {}, rounds: 1, retryDelayMs: 0, timeoutMs: 10 }),
    (err) => ['proxy_failed', 'soundcloud_search_failed', 'bad_response'].includes(err.message),
  );
  assert.ok(calls > SC_PROXIES.length, 'retried after the first full pass');
});


const mixedTrack = {
  source: 'soundcloud',
  sc: {
    authorization: 'auth',
    transcodings: [
      { url: 'https://api-v2.soundcloud.com/media/a/hls96', protocol: 'hls', preset: 'aac_96k', mime: 'audio/mp4' },
      { url: 'https://api-v2.soundcloud.com/media/b/hls160', protocol: 'hls', preset: 'aac_160k', mime: 'audio/mp4' },
      { url: 'https://api-v2.soundcloud.com/media/c/mp3', protocol: 'progressive', preset: 'mp3_128', mime: 'audio/mpeg' },
    ],
  },
};

test('soundCloudTranscodingCandidates puts progressive MP3 first (iOS-safe), then the quality pick', () => {
  const list = soundCloudTranscodingCandidates(mixedTrack, 'balanced');
  assert.equal(list.length, 3);
  assert.equal(list[0].protocol, 'progressive');
  assert.equal(list[0].preset, 'mp3_128');
  // remaining HLS renditions come after, highest quality first
  assert.equal(list[1].preset, 'aac_160k');
  const hlsOnly = { source: 'soundcloud', sc: { transcodings: [mixedTrack.sc.transcodings[0], mixedTrack.sc.transcodings[1]] } };
  const l = soundCloudTranscodingCandidates(hlsOnly, 'balanced');
  assert.deepEqual(
    l.map((t) => t.preset),
    ['aac_160k', 'aac_96k'],
  );
});

test('soundCloudTranscodingCandidates returns an empty list for a track without transcodings', () => {
  assert.deepEqual(soundCloudTranscodingCandidates({ source: 'soundcloud', sc: {} }, 'balanced'), []);
});

test('resolveSoundCloudStream resolves a specific transcoding and validates the url', async () => {
  const fetchImpl = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('soundcloud.com/') && !decoded.includes('api-v2.soundcloud.com')) return response(CID_HTML);
    if (decoded.includes('api-v2.soundcloud.com/media/c/mp3')) return response({ url: 'https://cf-media.sndcdn.com/signed.mp3' });
    return response('no', { status: 404 });
  };
  const res = await resolveSoundCloudStream(mixedTrack, mixedTrack.sc.transcodings[2], { fetchImpl, rounds: 1, timeoutMs: 20, retryDelayMs: 0, sleepImpl: async () => {} });
  assert.equal(res.url, 'https://cf-media.sndcdn.com/signed.mp3');
  assert.equal(res.protocol, 'progressive');

  const badFetch = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('soundcloud.com/') && !decoded.includes('api-v2.soundcloud.com')) return response(CID_HTML);
    return response({ url: 'not-a-url' });
  };
  await assert.rejects(
    () => resolveSoundCloudStream(mixedTrack, mixedTrack.sc.transcodings[2], { fetchImpl: badFetch, rounds: 1, timeoutMs: 20, retryDelayMs: 0, sleepImpl: async () => {} }),
    (err) => err.message === 'no_stream_url',
  );
});

test('searchSoundCloud caches a successful query so the next call is instant', async () => {
  resetSoundCloudApiState();
  let searchCalls = 0;
  const fetchImpl = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('soundcloud.com/') && !decoded.includes('api-v2.soundcloud.com')) return response(CID_HTML);
    if (decoded.includes('api-v2.soundcloud.com/search/tracks')) {
      searchCalls += 1;
      return response({ collection: [rawTrack] });
    }
    return response('no', { status: 404 });
  };
  const a = await searchSoundCloud('عمرو دياب', 12, { fetchImpl, rounds: 1, timeoutMs: 20, sleepImpl: async () => {} });
  const b = await searchSoundCloud('عمرو دياب', 20, { fetchImpl, rounds: 1, timeoutMs: 20, sleepImpl: async () => {} });
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.equal(searchCalls, 1, 'second search came from cache');

  // force bypasses the cache
  await searchSoundCloud('عمرو دياب', 12, { fetchImpl, rounds: 1, timeoutMs: 20, sleepImpl: async () => {}, force: true });
  assert.equal(searchCalls, 2);
});

test('relay health ranks a working relay first on the next call', async () => {
  resetSoundCloudApiState();
  const seen = [];
  let failAllOrigins = true;
  const fetchImpl = async (url) => {
    seen.push(url);
    if (url.includes('allorigins')) {
      if (failAllOrigins) throw new Error('down');
      return response({ ok: 1 });
    }
    if (url.includes('codetabs')) return response({ ok: 2 });
    return response('x', { status: 500 });
  };
  const first = await fetchViaProxy('https://api-v2.soundcloud.com/search/tracks?q=x', { fetchImpl, maxProxies: 4, rounds: 1, timeoutMs: 20 });
  assert.equal(first.ok, 2);
  const snap = relayHealthSnapshot();
  assert.ok(snap[2] > snap[0], 'codetabs gained health over the failing allorigins relays');

  seen.length = 0;
  failAllOrigins = false;
  await fetchViaProxy('https://api-v2.soundcloud.com/search/tracks?q=x', { fetchImpl, maxProxies: 4, rounds: 1, timeoutMs: 20 });
  assert.ok(seen[0].includes('codetabs'), 'healthy relay tried first next time');
});

test('per-relay timeouts: allorigins /raw goes first with a long timeout, /get second', () => {
  assert.ok(SC_PROXY_TIMEOUT_MS[0] >= 15000, 'allorigins /raw waits ~20s');
  assert.ok(SC_PROXIES[0]('https://x.test').includes('allorigins.win/raw'));
  assert.ok(SC_PROXIES[1]('https://x.test').includes('allorigins.win/get'));
  assert.ok(SC_PROXY_TIMEOUT_MS.length === SC_PROXIES.length);
});

test('an in-flight SoundCloud search is shared by a second call (prefetch reuse)', async () => {
  resetSoundCloudApiState();
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  let calls = 0;
  const fetchImpl = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('soundcloud.com/') && !decoded.includes('api-v2.soundcloud.com')) return response(CID_HTML);
    if (decoded.includes('api-v2.soundcloud.com/search/tracks')) {
      calls += 1;
      await gate;
      return response({ collection: [rawTrack] });
    }
    return response('no', { status: 404 });
  };
  const a = searchSoundCloud('عمرو دياب', 12, { fetchImpl, sleepImpl: async () => {} });
  const b = searchSoundCloud('عمرو دياب', 12, { fetchImpl, sleepImpl: async () => {} });
  await new Promise((r) => setTimeout(r, 0));
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.length, 1);
  assert.equal(rb.length, 1);
  assert.equal(calls, 1, 'both callers shared one relay request');
});
