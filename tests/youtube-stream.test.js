import test from 'node:test';
import assert from 'node:assert/strict';
import {
  invidiousVideoUrl,
  pipedStreamsUrl,
  normalizeInvidiousAudio,
  normalizePipedAudio,
  pickYouTubeAudioStream,
  fetchYouTubeAudioStream,
} from '../js/youtube-stream.js';

const invPayload = {
  adaptiveFormats: [
    { itag: '251', url: 'https://rr1.googlevideo.com/videoplayback?itag=251', type: 'audio/webm; codecs="opus"', bitrate: '202315' },
    { itag: '140', url: 'https://rr1.googlevideo.com/videoplayback?itag=140', type: 'audio/mp4; codecs="mp4a.40.2"', bitrate: '130549' },
    { itag: '139', url: 'https://rr1.googlevideo.com/videoplayback?itag=139', type: 'audio/mp4; codecs="mp4a.40.5"', bitrate: '49961' },
    { itag: '137', url: 'https://rr1.googlevideo.com/videoplayback?itag=137', type: 'video/mp4; codecs="avc1.640028"', bitrate: '4332529' },
  ],
};

test('invidious/piped url builders', () => {
  assert.equal(invidiousVideoUrl('https://yt.example/', 'ABC'), 'https://yt.example/api/v1/videos/ABC?fields=adaptiveFormats,title,lengthSeconds');
  assert.equal(pipedStreamsUrl('https://piped.example', 'ABC'), 'https://piped.example/streams/ABC');
});

test('normalizeInvidiousAudio keeps audio-only formats and turns relative urls absolute', () => {
  const list = normalizeInvidiousAudio({
    adaptiveFormats: [
      { itag: '140', url: '/latest_version?id=x&itag=140', type: 'audio/mp4', bitrate: '130000' },
      { itag: '137', url: 'https://rr1.googlevideo.com/videoplayback?itag=137', type: 'video/mp4', bitrate: '4000000' },
    ],
  }, 'https://inv.example');
  assert.equal(list.length, 1);
  assert.equal(list[0].url, 'https://inv.example/latest_version?id=x&itag=140');
  assert.equal(list[0].bitrate, 130000);
});

test('normalizePipedAudio reads audioStreams and parses kbps labels', () => {
  const list = normalizePipedAudio({ audioStreams: [
    { url: 'https://rr.googlevideo.com/videoplayback?a=1', mimeType: 'audio/mp4', bitrate: 128, quality: '128 kbps' },
    { url: 'https://rr.googlevideo.com/videoplayback?a=2', mimeType: 'audio/mp4', bitrate: 48 },
  ] });
  assert.equal(list.length, 2);
  assert.equal(list[0].bitrate, 128);
  assert.equal(list[1].bitrate, 48);
});

test('pickYouTubeAudioStream: data = lowest m4a bitrate, balanced ~128k, high = highest m4a', () => {
  const list = normalizeInvidiousAudio(invPayload);
  assert.equal(list.length, 3);
  assert.equal(pickYouTubeAudioStream(list, 'data').itag, '139');
  assert.equal(pickYouTubeAudioStream(list, 'balanced').itag, '140');
  assert.equal(pickYouTubeAudioStream(list, 'high').itag, '140');
});

test('pickYouTubeAudioStream falls back to non-m4a audio when no m4a exists', () => {
  const list = normalizeInvidiousAudio({ adaptiveFormats: [{ itag: '251', url: 'https://rr.googlevideo.com/v?itag=251', type: 'audio/webm; codecs="opus"', bitrate: '202315' }] });
  assert.equal(pickYouTubeAudioStream(list, 'data').itag, '251');
});

test('pickYouTubeAudioStream returns null for empty input', () => {
  assert.equal(pickYouTubeAudioStream([], 'data'), null);
  assert.equal(pickYouTubeAudioStream(null, 'data'), null);
});

test('fetchYouTubeAudioStream resolves from the first working invidious instance', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('bad.example')) throw new Error('down');
    if (url.includes('good.example')) return { ok: true, status: 200, json: async () => invPayload };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const stream = await fetchYouTubeAudioStream('ABC', {
    quality: 'data',
    fetchImpl,
    invidious: ['https://bad.example', 'https://good.example'],
    piped: [],
  });
  assert.equal(stream.itag, '139');
  assert.equal(stream.source, 'invidious');
  assert.ok(calls[1].includes('good.example/api/v1/videos/ABC'));
});

test('fetchYouTubeAudioStream falls back to piped audioStreams', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('/api/v1/videos/')) return { ok: false, status: 500, json: async () => ({}) };
    if (url.includes('/streams/ABC')) {
      return { ok: true, status: 200, json: async () => ({ audioStreams: [{ url: 'https://rr.googlevideo.com/videoplayback?p=1', mimeType: 'audio/mp4', bitrate: 129000 }] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const stream = await fetchYouTubeAudioStream('ABC', {
    quality: 'balanced',
    fetchImpl,
    invidious: ['https://inv.example'],
    piped: ['https://piped.example'],
  });
  assert.equal(stream.source, 'piped');
  assert.equal(stream.url, 'https://rr.googlevideo.com/videoplayback?p=1');
});

test('fetchYouTubeAudioStream rejects when every instance fails', async () => {
  const fetchImpl = async () => {
    throw new Error('down');
  };
  await assert.rejects(
    () => fetchYouTubeAudioStream('ABC', { fetchImpl, invidious: ['https://a.example'], piped: ['https://b.example'], deadlineMs: 2000 }),
    (err) => err.message === 'youtube_audio_unavailable',
  );
});
