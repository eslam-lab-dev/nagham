import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURED_ARTISTS, artistById, artistQuery } from '../js/artists.js';

test('featured artists include the ones the owner named', () => {
  const names = FEATURED_ARTISTS.map((a) => a.name);
  for (const want of ['عمرو دياب', 'تامر حسني', 'تامر عاشور', 'حمو المرشدي']) {
    assert.ok(names.includes(want), `missing ${want}`);
  }
  assert.ok(FEATURED_ARTISTS.length >= 15);
});

test('artist ids are unique and lookups work', () => {
  const ids = FEATURED_ARTISTS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  const a = artistById('tamer-hosny');
  assert.equal(a.name, 'تامر حسني');
  assert.match(artistQuery(a), /أغاني/);
  assert.equal(artistById('nope'), null);
});
