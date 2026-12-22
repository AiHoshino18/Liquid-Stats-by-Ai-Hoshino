// The PC tracker (desktop/lib/tracker.cjs) counts like the phone's Tracker.java.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const { Tracker, F_LOOP, F_CAPPED, F_PC, ST_PLAYING, ST_PAUSED, FULL, SKIP } = createRequire(import.meta.url)('../desktop/lib/tracker.cjs');
const mk = () => { const out = []; let n = 0; const t = new Tracker(p => out.push(p), w => 'pc-' + (n++)); return { t, out }; };
const W = 1_700_000_000_000;

test('real listening time only: a pause does not count', () => {
  const { t, out } = mk();
  t.meta('spotify', 'Spotify.exe', true, 'Idol', 'YOASOBI', 'Idol', '', 200000, '', 0, W);
  t.state('spotify', 'Spotify.exe', ST_PLAYING, 0, 0, 1, 0, W);
  t.state('spotify', 'Spotify.exe', ST_PAUSED, 60000, 60000, 1, 60000, W + 60000);
  t.state('spotify', 'Spotify.exe', ST_PLAYING, 60000, 600000, 1, 600000, W + 600000);   // 9 minutes paused
  t.meta('spotify', 'Spotify.exe', true, 'Next', 'YOASOBI', '', '', 180000, '', 740000, W + 740000);
  assert.equal(out.length, 1); assert.equal(out[0].ms, 200000); assert.equal(out[0].kind, FULL); assert.ok(out[0].counted); assert.ok(out[0].flags & F_PC);
});

test('repeat one: every loop is its own play, more than the cap are kept but do not count', () => {
  const { t, out } = mk(); t.loopCap = 2;
  t.meta('p', 'x', true, 'Loop', 'A', '', '', 100000, '', 0, W);
  t.state('p', 'x', ST_PLAYING, 0, 0, 1, 0, W);
  t.tick(403000, W + 403000);   // ran 4 times through without a word from the player
  assert.equal(out.length, 4);
  assert.ok(out.slice(1).every(p => p.flags & F_LOOP));
  assert.deepEqual(out.map(p => p.counted), [true, true, true, false]);
  assert.ok(out[3].flags & F_CAPPED);
});

test('a skip after a few seconds is kept but does not count; under 5 s is not kept', () => {
  const { t, out } = mk();
  t.meta('p', 'x', true, 'A', 'B', '', '', 200000, '', 0, W); t.state('p', 'x', ST_PLAYING, 0, 0, 1, 0, W);
  t.meta('p', 'x', true, 'C', 'D', '', '', 200000, '', 8000, W + 8000);
  t.meta('p', 'x', true, 'E', 'F', '', '', 200000, '', 11000, W + 11000);
  assert.equal(out.length, 1); assert.equal(out[0].kind, SKIP); assert.equal(out[0].counted, false);
});

test('the same song in two players at once counts once', () => {
  const { t, out } = mk();
  for (const k of ['a', 'b']) { t.meta(k, k, true, 'Same', 'Artist', '', '', 200000, '', 0, W); t.state(k, k, ST_PLAYING, 0, 0, 1, 0, W); }
  t.stopAll(200000, W + 200000);
  assert.equal(out.length, 1);
});
