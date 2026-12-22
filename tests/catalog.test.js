import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJson, normalizeTrack } from '../js/core.js';
import {
  RADIO_API,
  SOURCE_LABELS,
  ARCHIVE_HOME_QUERY,
  radioHomeUrl,
  radioSearchUrl,
  normalizeRadioStation,
  selectRadioStations,
  itunesSearchUrl,
  itunesLookupUrl,
  itunesArtwork,
  normalizeItunesTrack,
  normalizeItunesAlbum,
  archiveQueryFor,
  archiveSearchUrl,
  archiveDownloadUrl,
  archiveImageUrl,
  normalizeArchiveItem,
  archiveAudioFiles,
  parseYouTubeUrl,
  isValidYouTubeUrl,
  normalizeSearchText,
  matchScore,
  dedupeTracks,
  mergeSearchTracks,
  interleaveLists,
  soundCloudSearchUrl,
  soundCloudStreamResolveUrl,
  extractSoundCloudClientId,
  normalizeSoundCloudTrack,
  isSoundCloudTrackPlayable,
  chooseSoundCloudTranscoding,
} from '../js/catalog.js';

test('radio URLs carry the Egyptian HTTPS-only, non-broken filters', () => {
  const home = new URL(radioHomeUrl(30));
  assert.equal(home.origin + home.pathname, `${RADIO_API}/stations/search`);
  assert.equal(home.searchParams.get('countrycode'), 'EG');
  assert.equal(home.searchParams.get('is_https'), 'true');
  assert.equal(home.searchParams.get('hidebroken'), 'true');
  assert.equal(home.searchParams.get('order'), 'clickcount');
  assert.equal(home.searchParams.get('reverse'), 'true');
  assert.equal(home.searchParams.get('limit'), '30');

  const search = new URL(radioSearchUrl('نوجوم', 12));
  assert.equal(search.searchParams.get('name'), 'نوجوم');
  assert.equal(search.searchParams.get('is_https'), 'true');
  assert.equal(search.searchParams.get('limit'), '12');
});

test('normalizeRadioStation prefers HTTPS streams, cleans names and marks live', () => {
  const st = normalizeRadioStation({
    stationuuid: 'u1',
    name: '  Nogoum\tFM  ',
    url: 'http://plain.example/stream',
    url_resolved: 'https://stream.example/live',
    favicon: 'https://img.example/logo.png',
    country: 'Egypt',
    homepage: 'http://nogoum.example/',
    clickcount: 250,
    tags: 'arabic, pop',
  });
  assert.equal(st.id, 'radio:u1');
  assert.equal(st.source, 'radio');
  assert.equal(st.title, 'Nogoum FM');
  assert.equal(st.streamUrl, 'https://stream.example/live');
  assert.equal(st.isLive, true);
  assert.equal(st.streamable, true);
  assert.equal(st.externalUrl, '', 'http homepage is not kept on an https page');
  assert.ok(st.artwork['480x480'].startsWith('https://'));
  assert.equal(st.plays, 250);

  const httpOnly = normalizeRadioStation({ stationuuid: 'u2', name: 'FM', url: 'http://only.example/s', url_resolved: '' });
  assert.equal(httpOnly.streamable, false);
  assert.equal(normalizeRadioStation({ stationuuid: 'u3', name: '   ' }), null);
  assert.equal(normalizeRadioStation(null), null);
});

test('selectRadioStations dedupes shared streams and names, drops unplayable, keeps order and limit', () => {
  const raw = [
    { stationuuid: 'a', name: 'Nogoum FM', url_resolved: 'https://stream.example/qb1?token=1', clickcount: 500 },
    { stationuuid: 'b', name: 'Nogoum FM mirror', url_resolved: 'https://stream.example/qb1?token=2', clickcount: 400 },
    { stationuuid: 'c', name: 'Nogoum FM', url_resolved: 'https://other.example/nogoum', clickcount: 300 },
    { stationuuid: 'd', name: 'HTTP only', url_resolved: 'http://x.example/s', url: 'http://x.example/s' },
    { stationuuid: 'e', name: 'Radio Hits', url_resolved: 'https://hits.example/live', clickcount: 100 },
    { stationuuid: 'f', name: 'Mix FM', url_resolved: 'https://mix.example/live', clickcount: 90 },
  ];
  const picked = selectRadioStations(raw, 2);
  assert.deepEqual(
    picked.map((s) => s.title),
    ['Nogoum FM', 'Radio Hits'],
  );
});

test('iTunes URLs and artwork resizing', () => {
  const s = new URL(itunesSearchUrl('عمرو دياب', { entity: 'song', limit: 15 }));
  assert.equal(s.origin + s.pathname, 'https://itunes.apple.com/search');
  assert.equal(s.searchParams.get('term'), 'عمرو دياب');
  assert.equal(s.searchParams.get('media'), 'music');
  assert.equal(s.searchParams.get('entity'), 'song');
  assert.equal(s.searchParams.get('country'), 'eg');
  assert.equal(s.searchParams.get('limit'), '15');

  const l = new URL(itunesLookupUrl(123, { limit: 50 }));
  assert.equal(l.searchParams.get('id'), '123');
  assert.equal(l.searchParams.get('entity'), 'song');

  const art = itunesArtwork('https://is1.example/thumb/100x100bb.jpg', 480);
  assert.equal(art['480x480'], 'https://is1.example/thumb/480x480bb.jpg');
  assert.equal(art['150x150'], 'https://is1.example/thumb/480x480bb.jpg');
  assert.equal(itunesArtwork('http://insecure.example/100x100bb.jpg'), null);
  assert.equal(itunesArtwork(''), null);
});

test('normalizeItunesTrack marks 30-second previews and keeps metadata', () => {
  const t = normalizeItunesTrack({
    wrapperType: 'track',
    trackId: 880940097,
    trackName: 'Tamly Maak',
    artistName: 'Amr Diab',
    artistId: 15869915,
    collectionId: 880940009,
    collectionName: 'Tamally Maak',
    artworkUrl100: 'https://img.example/100x100bb.jpg',
    previewUrl: 'https://audio.example/preview.m4a',
    trackTimeMillis: 269232,
    trackViewUrl: 'https://music.apple.com/eg/album/x?i=1',
    primaryGenreName: 'Egyptian Pop',
  });
  assert.equal(t.id, 'itunes:880940097');
  assert.equal(t.source, 'itunes');
  assert.equal(t.preview, true);
  assert.equal(t.duration, 30);
  assert.equal(t.streamable, true);
  assert.equal(t.streamUrl, 'https://audio.example/preview.m4a');
  assert.equal(t.sourceNote, 'مقطع تجربة 30 ثانية');
  assert.equal(t.artistId, 'itunes-artist:15869915');
  assert.equal(t.collectionId, '880940009');
  assert.equal(t.externalUrl, 'https://music.apple.com/eg/album/x?i=1');
  assert.ok(t.artwork['480x480'].includes('480x480bb'));

  const noPreview = normalizeItunesTrack({ trackId: 2, trackName: 'X', previewUrl: 'http://insecure.example/a.m4a' });
  assert.equal(noPreview.streamable, false);
  assert.equal(noPreview.streamUrl, '');
  assert.equal(normalizeItunesTrack({}), null);
  assert.equal(normalizeItunesTrack({ wrapperType: 'collection', trackId: 9 }), null);
});

test('normalizeItunesAlbum shapes album cards and rejects non-albums', () => {
  const al = normalizeItunesAlbum({
    wrapperType: 'collection',
    collectionId: 533091072,
    collectionName: 'Amarain',
    artistName: 'Amr Diab',
    artworkUrl100: 'https://img.example/100x100bb.jpg',
    trackCount: 8,
    primaryGenreName: 'Arabic Pop',
  });
  assert.equal(al.id, 'itunes-album:533091072');
  assert.equal(al.kind, 'itunes-album');
  assert.equal(al.name, 'Amarain');
  assert.equal(al.owner, 'Amr Diab');
  assert.equal(al.trackCount, 8);
  assert.equal(normalizeItunesAlbum({ wrapperType: 'track', collectionId: 1 }), null);
  assert.equal(normalizeItunesAlbum(null), null);
});

test('archive query and URL builders', () => {
  assert.equal(archiveQueryFor(''), ARCHIVE_HOME_QUERY);
  assert.equal(archiveQueryFor('  عمرو دياب '), 'mediatype:audio AND (عمرو دياب)');
  assert.equal(archiveQueryFor('x "quoted" (test)'), 'mediatype:audio AND (x quoted test)');
  assert.equal(archiveQueryFor('mediatype:audio AND title:Foo'), 'mediatype:audio AND title:Foo');

  const u = new URL(archiveSearchUrl('عمرو دياب', { rows: 5 }));
  assert.equal(u.origin + u.pathname, 'https://archive.org/advancedsearch.php');
  assert.equal(u.searchParams.get('q'), 'mediatype:audio AND (عمرو دياب)');
  assert.equal(u.searchParams.get('output'), 'json');
  assert.equal(u.searchParams.get('rows'), '5');
  assert.deepEqual(u.searchParams.getAll('fl[]'), ['identifier', 'title', 'creator', 'year', 'downloads']);
  assert.deepEqual(u.searchParams.getAll('sort[]'), ['downloads desc']);

  assert.equal(
    archiveDownloadUrl('umm-kulthum', 'Umm Kulthum - Enta Omry.mp3'),
    'https://archive.org/download/umm-kulthum/Umm%20Kulthum%20-%20Enta%20Omry.mp3',
  );
  assert.equal(archiveDownloadUrl('id', 'disc 1/track 2.mp3'), 'https://archive.org/download/id/disc%201/track%202.mp3');
  assert.equal(archiveImageUrl('id'), 'https://archive.org/services/img/id');
});

test('normalizeArchiveItem builds card data from search docs', () => {
  const item = normalizeArchiveItem({
    identifier: 'umm-kulthum-enta-omry_202305',
    title: 'Umm Kulthum Enta Omry',
    creator: ['Umm Kulthum'],
    downloads: 21417,
    year: 1960,
  });
  assert.equal(item.id, 'ia:umm-kulthum-enta-omry_202305');
  assert.equal(item.source, 'archive');
  assert.equal(item.kind, 'archive-item');
  assert.equal(item.owner, 'Umm Kulthum');
  assert.equal(item.downloads, 21417);
  assert.ok(item.artwork['480x480'].includes('/services/img/'));
  assert.equal(normalizeArchiveItem({}), null);
});

test('archiveAudioFiles keeps only playable mp3s, builds stream URLs and sorts', () => {
  const meta = {
    metadata: { title: 'Umm Kulthum Concert', creator: 'Umm Kulthum' },
    files: [
      { name: '02-Enta Omry.mp3', format: 'VBR MP3', title: 'Enta Omry', length: '294.92', artist: 'Unknown' },
      { name: '01-Fakarony.mp3', format: 'MP3', length: '320.5', artist: 'Umm Kulthum' },
      { name: 'track.ogg', format: 'Ogg Vorbis', length: '200' },
      { name: 'cover.png', format: 'PNG' },
      { name: 'item_meta.xml', format: 'Metadata' },
      { name: 'track.zip', format: 'ZIP', length: '10' },
      { name: 'bad.mp3', format: 'PNG' },
      { name: 'sub folder/a b.mp3', format: 'VBR MP3', length: '60' },
    ],
  };
  const tracks = archiveAudioFiles(meta, 'concert');
  assert.equal(tracks.length, 3);
  const titles = tracks.map((t) => t.title);
  assert.deepEqual([...titles].sort((a, b) => a.localeCompare(b, 'ar')), titles);
  const enta = tracks.find((t) => t.title === 'Enta Omry');
  assert.equal(enta.id, 'archive:concert:02-Enta Omry.mp3');
  assert.equal(enta.artist, 'Umm Kulthum');
  assert.equal(enta.source, 'archive');
  assert.equal(enta.duration, 294.92);
  assert.equal(enta.streamUrl, 'https://archive.org/download/concert/02-Enta%20Omry.mp3');
  assert.equal(enta.externalUrl, 'https://archive.org/details/concert');
  const nested = tracks.find((t) => t.title.includes('a b'));
  assert.equal(nested.streamUrl, 'https://archive.org/download/concert/sub%20folder/a%20b.mp3');
  assert.deepEqual(archiveAudioFiles(null, 'x'), []);
  assert.deepEqual(archiveAudioFiles({ files: [] }, ''), []);
});

test('YouTube link parsing covers watch, short, shorts, music and playlists', () => {
  const w = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(w.kind, 'video');
  assert.equal(w.videoId, 'dQw4w9WgXcQ');
  assert.equal(w.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(w.watchUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  assert.equal(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeUrl('https://m.youtube.com/shorts/dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890').listId, 'PL1234567890');
  const pl = parseYouTubeUrl('https://www.youtube.com/playlist?list=PL1234567890');
  assert.equal(pl.kind, 'playlist');
  assert.equal(pl.videoId, '');
  assert.equal(pl.embedUrl, 'https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890');
  assert.equal(parseYouTubeUrl('https://www.youtube.com/watch?v=short'), null);
  assert.equal(parseYouTubeUrl('https://evil.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseYouTubeUrl('javascript:alert(1)'), null);
  assert.equal(parseYouTubeUrl(''), null);
  assert.equal(isValidYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeUrl('https://soundcloud.com/a/b'), false);
});

test('search text normalization folds Arabic spelling variants', () => {
  assert.equal(normalizeSearchText('أُمّ كُلثُوم'), 'ام كلثوم');
  assert.equal(normalizeSearchText('فاطمة'), 'فاطمه');
  assert.equal(normalizeSearchText('على'), 'علي');
  assert.equal(normalizeSearchText('  عمرو---دياب!! '), 'عمرو دياب');
  assert.equal(normalizeSearchText(null), '');
});

test('matchScore ranks exact title above partial and artist matches', () => {
  assert.ok(matchScore({ title: 'تملي معاك', artist: 'عمرو دياب' }, 'تملي معاك') > matchScore({ title: 'تملي معاك ريمكس', artist: 'عمرو دياب' }, 'تملي معاك'));
  assert.ok(matchScore({ title: 'تملي معاك', artist: 'عمرو دياب' }, 'تملي معاك') > matchScore({ title: 'أغنية تانية', artist: 'عمرو دياب' }, 'تملي معاك'));
  assert.ok(matchScore({ title: 'أغنية', artist: 'عمرو دياب' }, 'عمرو دياب') > 0);
  assert.equal(matchScore({ title: 'x', artist: 'y' }, ''), 0);
});

test('dedupeTracks removes duplicate ids and same title+artist', () => {
  const out = dedupeTracks([
    { id: 'itunes:1', title: 'Tamly Maak', artist: 'Amr Diab' },
    { id: 'audius:1', title: 'Tamly  Maak', artist: 'Amr Diab' },
    { id: 'itunes:1', title: 'Other', artist: 'X' },
    { id: 'archive:1', title: 'انت عمري', artist: 'أم كلثوم' },
    { id: 'itunes:2', title: 'إنت عمري', artist: 'ام كلثوم' },
  ]);
  assert.deepEqual(
    out.map((t) => t.id),
    ['itunes:1', 'archive:1'],
  );
});

test('mergeSearchTracks ranks across sources, prefers Audius on ties and respects limit', () => {
  const audius = [
    { id: 'a1', source: 'audius', title: 'Random Song', artist: 'Someone' },
    { id: 'a2', source: 'audius', title: 'Enta Omry', artist: 'Umm Kulthum' },
  ];
  const itunes = [
    { id: 'i1', source: 'itunes', title: 'Enta Omry', artist: 'Umm Kulthum' },
    { id: 'i2', source: 'itunes', title: 'Enta Omry Live', artist: 'Umm Kulthum' },
  ];
  const archive = [{ id: 'r1', source: 'archive', title: 'Enta Omry', artist: 'Umm Kulthum' }];
  const merged = mergeSearchTracks([audius, itunes, archive], 'انت عمري', { limit: 10 });
  const enta = merged.filter((t) => t.title === 'Enta Omry');
  assert.equal(enta.length, 1, 'same song from different sources is deduped');
  assert.equal(enta[0].id, 'a2', 'Audius wins the tie');
  assert.equal(enta[0].source, 'audius');

  const merged2 = mergeSearchTracks([audius, itunes], 'enta omry', { limit: 10 });
  assert.equal(merged2[0].title, 'Enta Omry');
  assert.ok(merged2.length >= 2, 'different editions remain');
  assert.equal(mergeSearchTracks([audius, itunes], 'enta omry', { limit: 1 }).length, 1);
  assert.deepEqual(mergeSearchTracks([], 'x'), []);
  assert.equal(SOURCE_LABELS.radio, 'راديو');
});

test('interleaveLists round-robins lists and removes duplicates', () => {
  const l1 = [
    { id: '1', title: 'A', artist: 'X' },
    { id: '2', title: 'B', artist: 'Y' },
  ];
  const l2 = [
    { id: '3', title: 'C', artist: 'Z' },
    { id: '1', title: 'A', artist: 'X' },
    { id: '4', title: 'D', artist: 'W' },
  ];
  const out = interleaveLists([l1, l2], 10);
  assert.deepEqual(
    out.map((t) => t.id),
    ['1', '3', '2', '4'],
  );
  assert.deepEqual(interleaveLists([l1, l2], 2).map((t) => t.id), ['1', '3']);
});

test('fetchJson returns parsed JSON, throws on HTTP errors and times out', async () => {
  const ok = await fetchJson('https://x.example/a', {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ hello: 'world' }) }),
  });
  assert.deepEqual(ok, { hello: 'world' });

  await assert.rejects(
    fetchJson('https://x.example/b', { fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }) }),
    (err) => err.status === 503,
  );

  const slowFetch = (url, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  await assert.rejects(fetchJson('https://x.example/slow', { fetchImpl: slowFetch, timeoutMs: 15 }), /aborted/);
});

test('Audius normalizers tag their source', () => {
  assert.equal(normalizeTrack({ id: 't1', title: 'x' }).source, 'audius');
});

test('SoundCloud URLs, client id extraction and track normalisation', () => {
  const s = new URL(soundCloudSearchUrl('عمرو دياب', { clientId: 'abc', limit: 12 }));
  assert.equal(s.origin + s.pathname, 'https://api-v2.soundcloud.com/search/tracks');
  assert.equal(s.searchParams.get('q'), 'عمرو دياب');
  assert.equal(s.searchParams.get('client_id'), 'abc');
  assert.equal(s.searchParams.get('limit'), '12');

  const r = new URL(soundCloudStreamResolveUrl('https://api-v2.soundcloud.com/media/x/stream/hls', { clientId: 'abc', authorization: 'jwt' }));
  assert.equal(r.searchParams.get('client_id'), 'abc');
  assert.equal(r.searchParams.get('track_authorization'), 'jwt');

  const html = 'window.__sc_hydration = [{"hydratable":"apiClient","data":{"id":"QhVEWrrJKvW4uSU5u5EoI0FTXYUGzy5k","isExpiring":true}}]';
  assert.equal(extractSoundCloudClientId(html), 'QhVEWrrJKvW4uSU5u5EoI0FTXYUGzy5k');
  assert.equal(extractSoundCloudClientId('var x="client_id=abcdefghijklmnopqrstuvwxyz123456";'), 'abcdefghijklmnopqrstuvwxyz123456');
  assert.equal(extractSoundCloudClientId('nothing here'), '');

  const raw = {
    kind: 'track',
    id: 2367443078,
    title: 'لـولا البـنات',
    streamable: true,
    policy: 'MONETIZE',
    duration: 272963,
    full_duration: 272917,
    artwork_url: 'https://i1.sndcdn.com/artworks-x-large.jpg',
    permalink_url: 'https://soundcloud.com/a/b',
    playback_count: 2121203,
    user: { id: 1488582575, username: 'AMR DIAB' },
    track_authorization: 'jwt',
    media: {
      transcodings: [
        { url: 'https://api-v2.soundcloud.com/media/1/stream/hls', preset: 'aac_96k', format: { protocol: 'hls', mime_type: 'audio/mp4' }, quality: 'lq' },
        { url: 'https://api-v2.soundcloud.com/media/2/stream/hls', preset: 'abr_sq', format: { protocol: 'hls', mime_type: 'audio/mpegurl' }, quality: 'sq' },
        { url: 'https://api-v2.soundcloud.com/media/3/stream/progressive', preset: 'mp3_128', format: { protocol: 'progressive', mime_type: 'audio/mpeg' }, quality: 'sq' },
      ],
    },
  };
  const t = normalizeSoundCloudTrack(raw);
  assert.equal(t.id, 'sc:2367443078');
  assert.equal(t.source, 'soundcloud');
  assert.equal(t.artist, 'AMR DIAB');
  assert.equal(t.duration, 273);
  assert.equal(t.artwork['480x480'], 'https://i1.sndcdn.com/artworks-x-t500x500.jpg');
  assert.equal(t.sc.transcodings.length, 3);
  assert.equal(t.sc.authorization, 'jwt');
  assert.equal(t.streamable, true);
  assert.equal(t.externalUrl, 'https://soundcloud.com/a/b');

  assert.equal(normalizeSoundCloudTrack({ ...raw, streamable: false }), null);
  assert.equal(normalizeSoundCloudTrack({ ...raw, policy: 'BLOCK' }), null);
  assert.equal(normalizeSoundCloudTrack({ ...raw, access: 'blocked' }), null);
  assert.equal(isSoundCloudTrackPlayable({ ...raw, media: { transcodings: [] } }), false);

  assert.equal(chooseSoundCloudTranscoding(t, 'high').preset, 'abr_sq');
  assert.equal(chooseSoundCloudTranscoding({ sc: { transcodings: t.sc.transcodings.filter((x) => x.protocol === 'hls') } }, 'high').preset, 'abr_sq');
  assert.equal(chooseSoundCloudTranscoding(t, 'data').preset, 'aac_96k');
  assert.equal(chooseSoundCloudTranscoding(t, 'balanced').preset, 'abr_sq');
  assert.equal(chooseSoundCloudTranscoding({ sc: { transcodings: [] } }, 'balanced'), null);
});
