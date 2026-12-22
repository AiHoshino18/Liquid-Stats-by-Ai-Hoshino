// Liquid Stats: the data layer, the detail pages and XP / badges / challenges, on a made-up history.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, load, upsert, info, statsOf, range, shift, periodLabel, titleKey, setOpts, segments, streak, rank } from '../app/src/main/assets/ui/data.js';
import { detail, forgotten, onRepeat, milestones, engagement } from '../app/src/main/assets/ui/deep.js';
import { progress, level, challengeFor } from '../app/src/main/assets/ui/xp.js';

const MIN = 60000, H = 3600000, D = 864e5;
const T0 = new Date(2026, 10, 2, 9, 0).getTime();   // a Monday
let n = 0;
const play = (t, a, s, o = {}) => ({ id: 'p' + (++n), t, a, al: o.al || 'Album ' + a, aa: o.aa || '', s, ms: o.ms ?? 200000, dur: o.dur ?? 200000, pct: o.pct ?? 100, e: s + (o.ms ?? 200000), src: o.src || 'com.spotify.music', pz: o.pz || 0, sk: 0, k: o.k ?? 0, q: o.q ?? 1, fl: o.fl || 0, dev: o.dev || 'phone', art: 'art' + a });

function history() {
  n = 0; const ps = [];
  for (let d = 0; d < 20; d++) {
    const day = T0 + d * D;
    ps.push(play('Blinding Lights', 'The Weeknd', day));
    ps.push(play('Save Your Tears', 'The Weeknd', day + 5 * MIN));
    ps.push(play('IRIS OUT', 'Kenshi Yonezu', day + 10 * MIN));
    if (d % 2) ps.push(play('Idol', 'YOASOBI', day + 15 * MIN, { al: 'THE BOOK 3' }));
    ps.push(play('Skipped Song', 'Nobody', day + 20 * MIN, { ms: 15000, pct: 7, k: 2, q: 0 }));
  }
  ps.push(play('Blinding Lights (Remastered 2020)', 'The Weeknd', T0 + 21 * D));
  ps.push(play('Song', 'Drake feat. Rihanna', T0 + 21 * D + 30 * MIN));
  ps.push(play('Song 2', 'Rihanna', T0 + 21 * D + 40 * MIN));
  return ps;
}

test('history loads, songs group across versions and features', () => {
  load(history(), 10);
  assert.equal(DB.plays.length, 20 * 4 + 10 + 3);
  const a = DB.plays.find(p => p.t === 'Blinding Lights'), b = DB.plays.find(p => p.t.startsWith('Blinding Lights ('));
  assert.equal(info(a).song, info(b).song, 'a remaster is the same song');
  const f = DB.plays.find(p => p.a === 'Drake feat. Rihanna');
  assert.deepEqual(info(f).artistNames, ['Drake', 'Rihanna'], 'a featured artist is credited too');
  setOpts({ mergeVersions: false }); assert.notEqual(info(a).song, info(b).song); setOpts({ mergeVersions: true });
  assert.equal(titleKey('Love (Live)', { mergeVersions: true, mergeLive: false }) !== titleKey('Love', { mergeVersions: true, mergeLive: false }), true);
  assert.equal(titleKey('Love (Live)', { mergeVersions: true, mergeLive: true }), titleKey('Love', { mergeVersions: true, mergeLive: true }));
});

test('period stats count only counted plays, minutes include everything heard', () => {
  load(history(), 10);
  const ref = T0 + 3 * D, A = statsOf('week', ref, 1);
  assert.equal(A.plays, 7 * 3 + 3);   // the week of T0: 7 days x 3 songs + Idol on 3 odd days
  assert.equal(A.skips, 7); assert.equal(A.full, 24);
  assert.equal(rank(A.artists, 'plays')[0].name, 'The Weeknd');
  assert.ok(A.quality > 70 && A.quality < 100);
  const r = range('week', ref, 1); assert.equal(new Date(r.from).getDay(), 1);
  assert.equal(range('week', ref, 0).from < r.from, true, 'a Sunday-start week begins earlier');
  assert.equal(periodLabel('month', shift('month', Date.now(), -1)), 'Last month');
});

test('song page: plays, completion, peak rank, engagement', () => {
  load(history(), 10);
  const k = info(DB.plays.find(p => p.t === 'Blinding Lights')).song, d = detail('song', k);
  assert.equal(d.plays, 21); assert.equal(d.completion, 100); assert.equal(d.skips, 0);
  assert.ok(d.peak && d.peak.rank === 1);
  assert.ok(d.engagement.score > 40 && d.engagement.score <= 100, 'score ' + d.engagement.score);
  assert.equal(d.activeDays, 21);
  const s = detail('song', info(DB.plays.find(p => p.t === 'Skipped Song')).song);
  assert.equal(s.plays, 0); assert.equal(s.skips, 20); assert.ok(s.engagement.score < d.engagement.score);
});

test('artist page: songs, albums, badge', () => {
  load(history(), 10);
  const k = info(DB.plays.find(p => p.a === 'The Weeknd')).artists[0], d = detail('artist', k);
  assert.equal(d.topSongs[0].name, 'Blinding Lights'); assert.equal(d.songs.size, 2);
  assert.equal(d.rank.rank, 1);
});

test('loops and live updates', () => {
  load(history(), 10);
  upsert([play('Loop', 'X', T0 + 25 * D), play('Loop', 'X', T0 + 25 * D + 200000, { fl: 1 }), play('Loop', 'X', T0 + 25 * D + 400000, { fl: 1 })]);
  const A = statsOf('day', T0 + 25 * D);
  assert.equal(A.loops, 2); assert.equal(onRepeat(T0, T0 + 30 * D)[0].loops, 2);
  upsert([{ id: 'p' + n, del: 1 }]); assert.equal(statsOf('day', T0 + 25 * D).plays, 2);
});

test('streaks, forgotten favorites, milestones', () => {
  load(history(), 10);
  assert.equal(streak(T0 + 21 * D).best, 20); assert.equal(streak(T0 + 21 * D).current, 1);
  assert.equal(forgotten(T0 + 120 * D)[0].name, 'Blinding Lights');
  assert.equal(milestones()[0].n, 1); assert.equal(milestones().length, 1);
});

test('XP, levels, badges, challenges', () => {
  load(history(), 10);
  const P = progress(T0 + 30 * D);
  assert.ok(P.xp >= 730, 'xp ' + P.xp); assert.ok(P.level > 1);
  const got = id => P.badges.find(b => b.id === id).at > 0;
  assert.ok(got('first')); assert.ok(got('s7')); assert.ok(got('idol'), 'playing "Idol" earns Ai’s badge'); assert.ok(!got('p1000'));
  assert.equal(level(0).level, 1); assert.ok(level(100000).level > 30);
  assert.ok(P.challenge.text.length > 5 && P.challenge.target > 0);
});
