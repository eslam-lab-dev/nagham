import test from 'node:test';
import assert from 'node:assert/strict';
import { soundCloudWidgetUrl, soundCloudWidgetTarget, SC_WIDGET_EVENTS } from '../js/core.js';

test('soundCloudWidgetTarget prefers the https permalink, else builds the api track url', () => {
  assert.equal(soundCloudWidgetTarget({ externalUrl: 'https://soundcloud.com/mazzika/tamally-maak', sc: { id: '123' } }), 'https://soundcloud.com/mazzika/tamally-maak');
  assert.equal(soundCloudWidgetTarget({ externalUrl: '', sc: { id: '987' } }), 'https://api.soundcloud.com/tracks/987');
  assert.equal(soundCloudWidgetTarget({ id: 'sc:555' }), 'https://api.soundcloud.com/tracks/555');
  assert.equal(soundCloudWidgetTarget({}), '');
});

test('soundCloudWidgetUrl builds the official widget player url with autoplay and no visual', () => {
  const u = new URL(soundCloudWidgetUrl('https://soundcloud.com/mazzika/tamally-maak'));
  assert.equal(u.origin + u.pathname, 'https://w.soundcloud.com/player/');
  assert.equal(u.searchParams.get('url'), 'https://soundcloud.com/mazzika/tamally-maak');
  assert.equal(u.searchParams.get('auto_play'), 'true');
  assert.equal(u.searchParams.get('hide_related'), 'true');
  assert.equal(u.searchParams.get('visual'), 'false');
  assert.equal(u.searchParams.get('show_comments'), 'false');
});

test('a SoundCloud track without transcodings still resolves a widget target', () => {
  // The old audio path needed HLS transcodings; the widget only needs an id/permalink.
  const t = { id: 'sc:42', source: 'soundcloud', externalUrl: 'https://soundcloud.com/a/b', sc: { id: '42', transcodings: [] } };
  assert.equal(soundCloudWidgetTarget(t), 'https://soundcloud.com/a/b');
});

test('the widget events subscribed include playProgress, play, pause, finish and ready', () => {
  for (const ev of ['ready', 'play', 'pause', 'finish', 'playProgress']) assert.ok(SC_WIDGET_EVENTS.includes(ev), ev);
});
