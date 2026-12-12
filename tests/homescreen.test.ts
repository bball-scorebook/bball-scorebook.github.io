import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entryHash, homeAppFor } from '../src/homeScreen.ts';

test('each tracker is its own home-screen app; everything else is the Scorebook', () => {
  assert.equal(homeAppFor('/track').manifest, '/track.webmanifest');
  assert.equal(homeAppFor('/track/abc').manifest, '/track.webmanifest');
  assert.equal(homeAppFor('/vb/track/x').manifest, '/vb-track.webmanifest');
  assert.equal(homeAppFor('/live').manifest, '/manifest.webmanifest');
  assert.equal(homeAppFor('/trackers').manifest, '/manifest.webmanifest'); // a team slug, not the tracker
  assert.equal(homeAppFor('/').manifest, '/manifest.webmanifest');
});

test('manifests open standalone, start on their own page and name icons that exist', () => {
  for (const f of ['manifest.webmanifest', 'track.webmanifest', 'vb-track.webmanifest']) {
    const m = JSON.parse(readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'));
    assert.equal(m.display, 'standalone', f);
    assert.ok(m.start_url.startsWith('/'), f);
    assert.ok(!m.start_url.includes('#'), `${f}: Safari ignores a start address with #`);
    for (const i of m.icons) assert.ok(readFileSync(new URL(`../public${i.src}`, import.meta.url)).length > 0, i.src);
  }
});

test('a tracker\'s own page opens its route; anything else is left alone', () => {
  assert.equal(entryHash('/track/', ''), '#/track');
  assert.equal(entryHash('/track', ''), '#/track');
  assert.equal(entryHash('/track/index.html', ''), '#/track');
  assert.equal(entryHash('/vb/track/', '#/'), '#/vb/track');
  assert.equal(entryHash('/track/', '#/track/abc'), null); // already on a game
  assert.equal(entryHash('/', ''), null);
  assert.equal(entryHash('/live/', ''), null);
});
