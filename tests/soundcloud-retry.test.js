import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SC_PROXIES,
  fetchViaProxy,
  searchSoundCloud,
  soundCloudClientId,
  resetSoundCloudApiState,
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
