import test from 'node:test';
import assert from 'node:assert/strict';
import {
  invidiousSearchUrl,
  pipedSearchUrl,
  youTubeSearchPageUrl,
  youTubeTrackFromVideo,
  normalizeInvidiousResults,
  normalizePipedResults,
  extractYouTubeInitialData,
  parseYouTubeHtmlResults,
  searchYouTube,
  parseDurationText,
} from '../js/youtube-search.js';

const invidiousSample = [
  {
    type: 'video',
    title: 'Best of Amr Diab | أجمل اغاني عمرو دياب',
    videoId: 'FF10_N6qqYg',
    author: 'Mazzika - مزيكا',
    lengthSeconds: 3555,
    viewCount: 32361911,
    liveNow: false,
  },
  {
    type: 'channel',
    title: 'Amr Diab',
    authorId: 'UC1234567890123456789012',
  },
  {
    type: 'video',
    title: 'Bad id',
    videoId: 'not-valid',
    author: 'x',
    lengthSeconds: 10,
  },
  {
    type: 'video',
    title: 'Amr Diab - Tamally Maak',
    videoId: 'EgmXTmj62ic',
    author: 'Mazzika',
    lengthSeconds: 260,
    viewCount: 347951048,
    liveNow: false,
  },
];

const pipedSample = {
  items: [
    {
      url: '/watch?v=u_G1NCwQZ4E',
      type: 'stream',
      title: 'Amr Diab & Orange - Lola El Banat',
      uploaderName: 'Amr Diab and Orange Egypt',
      duration: 229,
      views: 52414150,
      isShort: false,
    },
    { url: '/channel/UC123', type: 'channel', title: 'bad' },
  ],
};

const initialData = {
  contents: {
    twoColumnSearchResultsRenderer: {
      primaryContents: {
        sectionListRenderer: {
          contents: [
            {
              itemSectionRenderer: {
                contents: [
                  {
                    videoRenderer: {
                      videoId: 'EgmXTmj62ic',
                      title: { runs: [{ text: '@AmrDiab - Tamally Maak' }] },
                      ownerText: { runs: [{ text: 'Mazzika - مزيكا' }] },
                      lengthText: { simpleText: '4:20' },
                      viewCountText: { simpleText: '347M views' },
                    },
                  },
                  {
                    videoRenderer: {
                      videoId: 'FF10_N6qqYg',
                      title: { runs: [{ text: 'Best of Amr Diab' }] },
                      ownerText: { runs: [{ text: 'Mazzika' }] },
                      lengthText: { simpleText: '59:15' },
                      viewCountText: { simpleText: '32M views' },
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    },
  },
};
const htmlFixture = `<!doctype html><html><body><script nonce="x">var ytInitialData = ${JSON.stringify(initialData)};</script></body></html>`;

function res(obj, { status = 200, ok = true } = {}) {
  return {
    ok,
    status,
    async text() {
      return typeof obj === 'string' ? obj : JSON.stringify(obj);
    },
    async json() {
      return obj;
    },
  };
}

test('url builders encode the query and use keyless public endpoints', () => {
  const inv = new URL(invidiousSearchUrl('https://inv.example/', 'عمرو دياب'));
  assert.equal(inv.origin + inv.pathname, 'https://inv.example/api/v1/search');
  assert.equal(inv.searchParams.get('q'), 'عمرو دياب');
  assert.equal(inv.searchParams.get('type'), 'video');

  const piped = new URL(pipedSearchUrl('https://piped.example', 'عمرو دياب'));
  assert.equal(piped.pathname, '/search');
  assert.equal(piped.searchParams.get('q'), 'عمرو دياب');
  assert.equal(piped.searchParams.get('filter'), 'videos');

  const page = new URL(youTubeSearchPageUrl('عمرو دياب'));
  assert.equal(page.searchParams.get('search_query'), 'عمرو دياب');
});

test('youTubeTrackFromVideo builds a playable youtube track with i.ytimg thumbnails', () => {
  const t = youTubeTrackFromVideo({ videoId: 'EgmXTmj62ic', title: ' Tamally Maak ', author: 'Mazzika', duration: 260, plays: 1234 });
  assert.equal(t.id, 'yt:EgmXTmj62ic');
  assert.equal(t.source, 'youtube');
  assert.equal(t.title, 'Tamally Maak');
  assert.equal(t.artist, 'Mazzika');
  assert.equal(t.duration, 260);
  assert.equal(t.streamable, true);
  assert.equal(t.externalUrl, 'https://www.youtube.com/watch?v=EgmXTmj62ic');
  assert.equal(t.youtube.videoId, 'EgmXTmj62ic');
  assert.equal(t.artwork['480x480'], 'https://i.ytimg.com/vi/EgmXTmj62ic/hqdefault.jpg');
  assert.equal(youTubeTrackFromVideo({ videoId: 'bad' }), null);
});

test('normalizeInvidiousResults keeps only real videos and dedupes', () => {
  const list = normalizeInvidiousResults(invidiousSample, 10);
  assert.equal(list.length, 2);
  assert.deepEqual(
    list.map((t) => t.id),
    ['yt:FF10_N6qqYg', 'yt:EgmXTmj62ic'],
  );
  assert.equal(list[0].duration, 3555);
  assert.equal(list[0].plays, 32361911);
  assert.equal(list[0].artist, 'Mazzika - مزيكا');
});

test('normalizePipedResults reads /watch?v= urls and skips non-video entries', () => {
  const list = normalizePipedResults(pipedSample, 10);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'yt:u_G1NCwQZ4E');
  assert.equal(list[0].artist, 'Amr Diab and Orange Egypt');
  assert.equal(list[0].duration, 229);
  assert.equal(list[0].plays, 52414150);
});

test('extractYouTubeInitialData parses the balanced JSON blob', () => {
  const data = extractYouTubeInitialData(htmlFixture);
  assert.ok(data && data.contents);
  assert.equal(extractYouTubeInitialData('<html>no data here</html>'), null);
  assert.equal(extractYouTubeInitialData('var ytInitialData = {broken;'), null);
});

test('parseYouTubeHtmlResults reads videoRenderer entries from YouTube search HTML', () => {
  const list = parseYouTubeHtmlResults(htmlFixture, 10);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'yt:EgmXTmj62ic');
  assert.equal(list[0].title, '@AmrDiab - Tamally Maak');
  assert.equal(list[0].artist, 'Mazzika - مزيكا');
  assert.equal(list[0].duration, 260);
  assert.equal(list[0].plays, 347000000);
  assert.equal(list[1].duration, 59 * 60 + 15);
  assert.equal(parseDurationText('1:02:03'), 3723);
});

test('searchYouTube falls back from a dead Invidious instance to Piped', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('inv.example')) throw new Error('blocked');
    if (url.includes('piped.example')) return res(pipedSample);
    return res({}, { status: 500, ok: false });
  };
  const list = await searchYouTube('عمرو دياب', 5, {
    fetchImpl,
    invidious: ['https://inv.example'],
    piped: ['https://piped.example'],
    proxies: [],
    timeoutMs: 50,
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'yt:u_G1NCwQZ4E');
  assert.ok(calls.some((u) => u.includes('inv.example')) && calls.some((u) => u.includes('piped.example')));
});

test('searchYouTube uses the public HTML route through a CORS relay as a last resort', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('inv.example') || url.includes('piped.example')) return res('down', { status: 503, ok: false });
    if (url.includes('api.allorigins.win/get')) return res({ contents: htmlFixture });
    return res('', { status: 500, ok: false });
  };
  const list = await searchYouTube('عمرو دياب', 4, {
    fetchImpl,
    invidious: ['https://inv.example'],
    piped: ['https://piped.example'],
    timeoutMs: 50,
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'yt:EgmXTmj62ic');
});

test('searchYouTube throws with the attempts when every source fails', async () => {
  const fetchImpl = async () => {
    throw new Error('offline');
  };
  await assert.rejects(
    () =>
      searchYouTube('test', 3, {
        fetchImpl,
        invidious: ['https://inv.example'],
        piped: ['https://piped.example'],
        timeoutMs: 50,
      }),
    (err) => err.message === 'youtube_search_failed' && Array.isArray(err.errors) && err.errors.length >= 3,
  );
});

test('searchYouTube returns an empty list for an empty query without network calls', async () => {
  let called = 0;
  const list = await searchYouTube('   ', 5, {
    fetchImpl: async () => {
      called += 1;
      return res({});
    },
  });
  assert.deepEqual(list, []);
  assert.equal(called, 0);
});
