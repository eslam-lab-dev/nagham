import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeUrl } from '../js/catalog.js';
import { youtubeEmbedSrc, friendlyYouTubeError } from '../js/youtube.js';

test('youtubeEmbedSrc builds a keyless embed URL with autoplay and playsinline for a video', () => {
  const parsed = parseYouTubeUrl('https://www.youtube.com/watch?v=EgmXTmj62ic');
  assert.ok(parsed);
  const src = youtubeEmbedSrc(parsed, { autoplay: true });
  const u = new URL(src);
  assert.equal(u.hostname, 'www.youtube-nocookie.com');
  assert.equal(u.pathname, '/embed/EgmXTmj62ic');
  assert.equal(u.searchParams.get('autoplay'), '1');
  assert.equal(u.searchParams.get('playsinline'), '1');
  assert.equal(u.searchParams.get('enablejsapi'), '1');
  assert.equal(u.searchParams.get('rel'), '0');
});

test('youtubeEmbedSrc builds a playlist embed and respects autoplay false', () => {
  const parsed = parseYouTubeUrl('https://www.youtube.com/playlist?list=PL1234567890');
  assert.ok(parsed);
  const u = new URL(youtubeEmbedSrc(parsed, { autoplay: false }));
  assert.equal(u.pathname, '/embed/videoseries');
  assert.equal(u.searchParams.get('list'), 'PL1234567890');
  assert.equal(u.searchParams.get('autoplay'), '0');
});

test('friendlyYouTubeError explains blocked embeds (101/150) and missing videos', () => {
  assert.match(friendlyYouTubeError(150), /مش مسموح/);
  assert.match(friendlyYouTubeError(101), /مش مسموح/);
  assert.match(friendlyYouTubeError(100), /مش موجود/);
  assert.ok(friendlyYouTubeError(0).length > 0);
});
