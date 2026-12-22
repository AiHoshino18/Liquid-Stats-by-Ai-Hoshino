// Import / export: our own backup round-trips, other apps' files become plays, a second import adds nothing, live-tracked plays are not doubled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, DB } from '../app/src/main/assets/ui/data.js';
import { parseFile, plan, exportFile, rowOf, fromLiquidDark, EXPORTS } from '../app/src/main/assets/ui/port.js';

const T = Date.UTC(2026, 5, 1, 12), MIN = 60000;
const mine = [{ id: 'ph-1', s: T, e: T + 200000, ms: 200000, dur: 200000, pct: 100, t: 'Blinding Lights', a: 'The Weeknd', al: 'After Hours', aa: '', src: 'com.spotify.music', pz: 1, sk: 0, k: 0, q: 1, fl: 0, dev: 'phone', art: 'x' },
  { id: 'ph-2', s: T + 10 * MIN, e: T + 10 * MIN + 30000, ms: 30000, dur: 180000, pct: 17, t: 'Skip Me', a: 'Someone', al: '', aa: '', src: 'com.spotify.music', pz: 0, sk: 0, k: 2, q: 0, fl: 0, dev: 'phone', art: '' }];

test('our own backup round-trips exactly', () => {
  load(mine.map(p => ({ ...p })));
  const f = exportFile('liquidstats', 'all', '', new Date(T + 864e5));
  const r = parseFile(f.text, f.name);
  assert.equal(r.format, 'liquidstats'); assert.equal(r.rows.length, 2); assert.equal(r.rows[0].pz, 1); assert.equal(r.rows[1].k, 2);
  assert.equal(plan(r.rows).rows.length, 0, 'importing our own backup again adds nothing');
});

test('every export format is written and read back', () => {
  load(mine.map(p => ({ ...p })));
  for (const f of EXPORTS) {
    const x = exportFile(f.id, 'all', 'Ai', new Date(T + 864e5));
    assert.ok(x.count >= 1, f.id); assert.ok(x.text || x.b64, f.id);
    if (x.text && f.id !== 'liquidstats') { const r = parseFile(x.text, x.name); assert.ok(r.rows.length >= 1, 'read back ' + f.id); }
  }
});

test('Spotify extended history: skips and 30-second rule', () => {
  load([]);
  const sp = JSON.stringify([
    { ts: '2026-06-01T12:03:20Z', ms_played: 200000, master_metadata_track_name: 'Blinding Lights', master_metadata_album_artist_name: 'The Weeknd', master_metadata_album_album_name: 'After Hours' },
    { ts: '2026-06-01T12:04:00Z', ms_played: 8000, master_metadata_track_name: 'Short', master_metadata_album_artist_name: 'X', master_metadata_album_album_name: 'Y' },
    { ts: '2026-06-01T13:00:00Z', ms_played: 0, master_metadata_track_name: 'Zero', master_metadata_album_artist_name: 'X' }]);
  const r = parseFile(sp, 'Streaming_History_Audio_2026.json');
  assert.equal(r.format, 'spotify'); assert.equal(r.rows.length, 2, 'a 0 ms row is an instant skip, not a play');
  assert.equal(r.rows[0].q, 1); assert.equal(r.rows[1].q, 0); assert.equal(r.rows[0].s, Date.parse('2026-06-01T12:00:00Z'));
});

test('a play the phone already tracked live is not added again from a file', () => {
  load(mine.map(p => ({ ...p })));
  const lf = 'uts,utc_time,artist,artist_mbid,album,album_mbid,track,track_mbid\n' + Math.floor((T + 20000) / 1000) + ',x,The Weeknd,,After Hours,,Blinding Lights,\n' + Math.floor((T + 3600000) / 1000) + ',x,The Weeknd,,After Hours,,Save Your Tears,\n';
  const r = parseFile(lf, 'scrobbles.csv'), p = plan(r.rows);
  assert.equal(p.total, 2); assert.equal(p.rows.length, 1); assert.equal(p.dup, 1); assert.equal(p.rows[0].t, 'Save Your Tears');
});

test('Liquid Dark segments become one play each', () => {
  const rows = fromLiquidDark([{ pid: 'a', s: T, d: 100000, t: 'X', a: 'Y', q: 1, l: 200000 }, { pid: 'a', s: T + 120000, d: 80000, t: 'X', a: 'Y', q: 0 }, { pid: 'b', s: T + 400000, d: 5000, t: 'Z', a: 'Y', q: 0 }]);
  assert.equal(rows.length, 2); assert.equal(rows[0].ms, 180000); assert.equal(rows[0].q, 1); assert.equal(rows[1].q, 0); assert.equal(rows[1].k, 2);
});

test('a scrobble without listening time counts as a full play', () => {
  const r = rowOf({ start: T, ms: 0, title: 'A', artist: 'B', dur: 0 }, 'lastfm');
  assert.equal(r.q, 1); assert.equal(r.k, 0); assert.equal(r.ms, 180000);
});
