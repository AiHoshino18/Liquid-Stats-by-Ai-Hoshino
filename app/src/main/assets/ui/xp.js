// XP, levels, badges and daily challenges (Settings > Appearance > XP & badges). Everything comes from your real plays: a full play gives 10 XP,
// a partial one 3, a skip or a song on repeat by itself nothing (like Tempo's listening quality). Pure; tested in tests/xp.test.mjs.
import { info, visible, sessions, DAY, MIN, FULL, PARTIAL, F_CAPPED, F_IMPORTED } from './data.js';
import { dayNum, dayKey } from './io/listenstats.js';

export const XP_FULL = 10, XP_PARTIAL = 3, XP_CHALLENGE = 50;
const cum = L => Math.round(60 * Math.pow(L, 1.55));   // XP needed to reach level L (level 1 = 0); it never ends
export const TITLES = [[1, 'New Listener'], [3, 'Music Fan'], [6, 'Playlist Maker'], [10, 'Melody Seeker'], [15, 'Audiophile'], [20, 'Rhythm Keeper'], [30, 'Sound Sage'], [40, 'Idol ★'], [50, 'Star of the Stage ★'], [75, 'Living Legend'], [100, 'Ai’s Favorite ♡']];
export function level(xp) {
  let L = 1; while (cum(L + 1) <= xp) L++;
  const base = cum(L === 1 ? 0 : L), next = cum(L + 1), into = xp - (L === 1 ? 0 : base), need = next - (L === 1 ? 0 : base);
  const title = TITLES.filter(t => t[0] <= L).pop()[1];
  return { level: L, xp, into, need, pct: Math.max(0, Math.min(100, Math.round(into / need * 100))), title, next: next - xp };
}

/** badges: id, name, what to do, icon, colour */
export const BADGES = [
  ['first', 'First Note', 'Your first counted play', 'music', '#64D2FF'], ['p100', 'Century', '100 plays', 'chart', '#0A84FF'], ['p1000', 'Grand Maestro', '1,000 plays', 'trophy', '#BF5AF2'],
  ['p5000', 'Five Thousand Stars', '5,000 plays', 'star', '#FFD60A'], ['p10000', 'Ten Thousand Hearts', '10,000 plays', 'heart', '#FF375F'],
  ['h10', 'Ten Hours In', '10 hours of music', 'clock', '#40C8E0'], ['h100', 'Hundred Hours', '100 hours of music', 'clock', '#30D158'], ['h1000', 'A Thousand Hours', '1,000 hours of music', 'clock', '#FF9F0A'],
  ['s7', 'One Week Strong', 'Music 7 days in a row', 'flame', '#FF9F0A'], ['s30', 'Monthly Ritual', 'Music 30 days in a row', 'flame', '#FF453A'], ['s100', 'Unbreakable', 'Music 100 days in a row', 'flame', '#FF375F'], ['s365', 'A Year of Music', 'Music every day for a year', 'flame', '#FFD60A'],
  ['a50', 'Explorer', '50 different artists', 'globe', '#63E6E2'], ['a250', 'Globetrotter', '250 different artists', 'globe', '#5E5CE6'], ['a1000', 'Encyclopedia', '1,000 different artists', 'globe', '#BF5AF2'],
  ['night', 'Night Owl', '100 plays between midnight and 4 AM', 'moon', '#5E5CE6'], ['early', 'Early Bird', '100 plays between 5 and 8 AM', 'sun', '#FFD60A'],
  ['fan', 'Superfan', '500 plays of one artist', 'heart', '#FF375F'], ['deep', 'Deep Diver', '50 different songs of one artist', 'disc', '#0A84FF'],
  ['repeat', 'On Repeat', 'One song 10 times in a day', 'repeat', '#FF9F0A'], ['marathon', 'Marathon', 'A 3-hour listening session', 'timer', '#30D158'],
  ['complete', 'Completionist', '200 plays with 90% heard to the end', 'check', '#30D158'], ['apps', 'Multi-player', 'Music from 3 different apps', 'grid', '#64D2FF'],
  ['album', 'Album Lover', '8 songs from one album in a day', 'disc', '#AC8E68'], ['discover', 'Discovery Day', '5 new artists in one day', 'spark', '#63E6E2'],
  ['c7', 'Challenger', '7 daily challenges done', 'target', '#BF5AF2'], ['c30', 'Daily Devotion', '30 daily challenges done', 'target', '#FF375F'],
  ['import', 'Time Traveller', 'Brought in your old history', 'upload', '#40C8E0'], ['pc', 'Two Screens', 'A play from your PC', 'display', '#0A84FF'],
  ['idol', 'Ai’s Song ★', 'Play a song called “Idol” (アイドル)', 'star', '#FF6FA8'],
];

/** per-day numbers (for challenges and some badges) */
function dayStats(ps) {
  const days = new Map(), heardArtist = new Map(), lastSong = new Map();
  for (const p of ps) {
    const dn = dayNum(p.s); let d = days.get(dn);
    if (!d) days.set(dn, d = { dn, ms: 0, artists: new Set(), full: 0, newArtists: 0, rediscovered: 0, songs: new Map(), albums: new Map() });
    d.ms += p.ms; if (!p.q) continue;
    const i = info(p); i.artists.forEach(a => d.artists.add(a));
    if (p.k === FULL) d.full++;
    for (const a of i.artists) if (!heardArtist.has(a)) { heardArtist.set(a, dn); d.newArtists++; }
    const ls = lastSong.get(i.song); if (ls != null && p.s - ls >= 30 * DAY) d.rediscovered++; lastSong.set(i.song, p.s);
    d.songs.set(i.song, (d.songs.get(i.song) || 0) + 1);
    if (i.album) { const s = d.albums.get(i.album) || new Set(); s.add(i.song); d.albums.set(i.album, s); }
  }
  return days;
}

const round5 = n => Math.round(n / 5) * 5, clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const KINDS = ['minutes', 'artists', 'full', 'newArtist', 'rediscover', 'album'];
/** the challenge of one day, from your own averages of the 14 days before it (the same day always gives the same challenge) */
export function challengeFor(dn, days) {
  const prev = []; for (let i = 1; i <= 14; i++) { const d = days.get(dn - i); if (d) prev.push(d); }
  const avg = f => (prev.length ? prev.reduce((s, d) => s + f(d), 0) / 14 : 0);
  const hasHistory = [...days.keys()].some(k => k <= dn - 30);
  let kind = KINDS[((dn % KINDS.length) + KINDS.length) % KINDS.length];
  if (kind === 'rediscover' && !hasHistory) kind = 'minutes';
  const T = {
    minutes: () => { const t = clamp(round5(avg(d => d.ms / MIN) * 1.15), 15, 240); return { kind, target: t, text: `Listen for ${t} minutes`, unit: 'min', val: d => Math.floor(d.ms / MIN) }; },
    artists: () => { const t = clamp(Math.round(avg(d => d.artists.size) * 1.2), 3, 30); return { kind, target: t, text: `Play ${t} different artists`, unit: 'artists', val: d => d.artists.size }; },
    full: () => { const t = clamp(Math.round(avg(d => d.full) * 1.15), 5, 80); return { kind, target: t, text: `Hear ${t} songs to the end`, unit: 'songs', val: d => d.full }; },
    newArtist: () => ({ kind, target: 1, text: 'Discover an artist you have never played', unit: 'new', val: d => d.newArtists }),
    rediscover: () => ({ kind, target: 1, text: 'Play a song you have not heard for 30 days', unit: 'songs', val: d => d.rediscovered }),
    album: () => ({ kind, target: 4, text: 'Play 4 songs from one album', unit: 'songs', val: d => Math.max(0, ...[...d.albums.values()].map(s => s.size)) }),
  }[kind]();
  return T;
}

/** everything at once: xp, level, badges (with the date each was earned), today's challenge, challenges done */
export function progress(now = Date.now()) {
  const ps = visible(), sid = sessions();
  let xp = 0, plays = 0, ms = 0, full = 0, starts = 0, night = 0, early = 0;
  const earned = new Map(), artists = new Map(), artistSongs = new Map(), apps = new Set(), dayList = new Set(), sess = new Map();
  const give = (id, t) => { if (!earned.has(id)) earned.set(id, t); };
  let streakRun = 0, lastDay = null;
  for (const p of ps) {
    starts++; ms += p.ms;
    if (p.q && !(p.fl & F_CAPPED)) xp += p.k === FULL ? XP_FULL : p.k === PARTIAL ? XP_PARTIAL : 0;
    if (p.fl & F_IMPORTED || p.dev === 'import') give('import', p.s);
    if (p.dev && p.dev !== 'phone' && p.dev !== 'import') give('pc', p.s);
    if (/^(idol|アイドル)(\s*[([].*)?$/i.test(p.t.trim()) && p.q) give('idol', p.s);
    const se = sess.get(sid.get(p.id)) || { a: p.s, b: p.s }; se.b = Math.max(se.b, p.s + p.ms); sess.set(sid.get(p.id), se); if (se.b - se.a >= 3 * 3600000) give('marathon', p.s);
    if (!p.q) continue;
    plays++; if (p.k === FULL) full++;
    const h = new Date(p.s).getHours(); if (h < 4) night++; if (h >= 5 && h < 8) early++;
    if (p.src) apps.add(p.src); if (apps.size >= 3) give('apps', p.s);
    const i = info(p); for (const a of i.artists) { artists.set(a, (artists.get(a) || 0) + 1); const s = artistSongs.get(a) || new Set(); s.add(i.song); artistSongs.set(a, s); if (artists.get(a) >= 500) give('fan', p.s); if (s.size >= 50) give('deep', p.s); }
    const dn = dayNum(p.s); if (!dayList.has(dn)) { dayList.add(dn); streakRun = lastDay === dn - 1 ? streakRun + 1 : 1; lastDay = dn; if (streakRun >= 7) give('s7', p.s); if (streakRun >= 30) give('s30', p.s); if (streakRun >= 100) give('s100', p.s); if (streakRun >= 365) give('s365', p.s); }
    [[1, 'first'], [100, 'p100'], [1000, 'p1000'], [5000, 'p5000'], [10000, 'p10000']].forEach(([n, id]) => { if (plays >= n) give(id, p.s); });
    [[10, 'h10'], [100, 'h100'], [1000, 'h1000']].forEach(([h0, id]) => { if (ms >= h0 * 3600000) give(id, p.s); });
    [[50, 'a50'], [250, 'a250'], [1000, 'a1000']].forEach(([n, id]) => { if (artists.size >= n) give(id, p.s); });
    if (night >= 100) give('night', p.s); if (early >= 100) give('early', p.s);
    if (plays >= 200 && full / starts >= 0.9) give('complete', p.s);
  }
  const days = dayStats(ps);
  let done = 0; const firstDn = days.size ? Math.min(...days.keys()) : 0;
  for (const d of days.values()) {
    const t0 = d.dn;   // (day numbers are local days)
    if ([...d.songs.values()].some(n => n >= 10)) give('repeat', dayToMs(t0));
    if ([...d.albums.values()].some(s => s.size >= 8)) give('album', dayToMs(t0));
    if (d.newArtists >= 5 && t0 !== firstDn) give('discover', dayToMs(t0));
    if (t0 >= dayNum(now)) continue;
    const c = challengeFor(t0, days); if (c.val(d) >= c.target) { done++; xp += XP_CHALLENGE; if (done >= 7) give('c7', dayToMs(t0)); if (done >= 30) give('c30', dayToMs(t0)); }
  }
  const today = dayNum(now), td = days.get(today) || { dn: today, ms: 0, artists: new Set(), full: 0, newArtists: 0, rediscovered: 0, songs: new Map(), albums: new Map() };
  const ch = challengeFor(today, days), val = ch.val(td), doneToday = val >= ch.target;
  if (doneToday) { done++; xp += XP_CHALLENGE; }
  const badges = BADGES.map(([id, name, desc, icon, color]) => ({ id, name, desc, icon, color, at: earned.get(id) || 0 }));
  return { xp, ...level(xp), badges, earned: badges.filter(b => b.at).length, challenge: { ...ch, val, done: doneToday, pct: Math.min(100, Math.round(val / ch.target * 100)) }, challengesDone: done };
}
const dayToMs = dn => { const d = new Date(dn * DAY); d.setMinutes(d.getMinutes() + d.getTimezoneOffset()); return d.getTime(); };
export { dayKey };
