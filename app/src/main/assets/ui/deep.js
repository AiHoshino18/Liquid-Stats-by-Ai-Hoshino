// The song / artist / album / app pages: everything about one of them, from the real plays only (pure, no DOM; tested in tests/deep.test.mjs).
import { DB, info, playsOf, visible, sessions, allRanks, genreOf, DAY, MIN, FULL, PARTIAL, SKIP, F_LOOP, F_CAPPED } from './data.js';
import { dayKey, startOfDay } from './io/listenstats.js';

const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

/** kind: song | artist | album | app; [from, to): the period shown (the all-time numbers are in .ever) */
export function detail(kind, key, from = -Infinity, to = Infinity, now = Date.now()) {
  const all = playsOf(kind, key), ps = all.filter(p => p.s >= from && p.s < to), q = ps.filter(p => p.q);
  const sid = sessions(), d = { kind, key, plays: q.length, starts: ps.length, ms: sum(ps, p => p.ms) };
  d.full = ps.filter(p => p.k === FULL).length; d.partial = ps.filter(p => p.k === PARTIAL).length; d.skips = ps.filter(p => p.k === SKIP).length;
  d.loops = ps.filter(p => p.fl & F_LOOP).length; d.capped = ps.filter(p => p.fl & F_CAPPED).length;
  d.replays = d.loops + replays(ps);
  d.pauses = ps.length ? Math.round(sum(ps, p => p.pz || 0) / ps.length * 10) / 10 : 0;
  d.seeks = sum(ps, p => p.sk || 0);
  const withPct = ps.filter(p => p.pct >= 0); d.completion = withPct.length ? Math.round(sum(withPct, p => p.pct) / withPct.length) : (ps.length ? Math.round(d.full / ps.length * 100) : 0);
  d.sessions = new Set(ps.map(p => sid.get(p.id))).size;
  d.first = ps.length ? ps[0].s : 0; d.last = ps.length ? ps[ps.length - 1].s + ps[ps.length - 1].ms : 0;
  d.firstEver = all.length ? all[0].s : 0; d.lastEver = all.length ? all[all.length - 1].s : 0;
  // when: hours, days
  d.hours = new Array(24).fill(0); d.weekdays = new Array(7).fill(0); const days = new Map();
  for (const p of ps) { const t = new Date(p.s); d.hours[t.getHours()] += p.ms; d.weekdays[(t.getDay() + 6) % 7] += p.ms; const k = dayKey(p.s); const e = days.get(k) || { t: startOfDay(p.s).getTime(), plays: 0, ms: 0 }; e.plays += p.q ? 1 : 0; e.ms += p.ms; days.set(k, e); }
  d.days = [...days.values()].sort((a, b) => a.t - b.t);
  d.activeDays = d.days.length;
  d.peakDay = d.days.reduce((b, x) => (!b || x.plays > b.plays || (x.plays === b.plays && x.ms > b.ms) ? x : b), null);
  d.busiestHour = d.hours.some(x => x > 0) ? d.hours.indexOf(Math.max(...d.hours)) : -1;
  const spanDays = d.days.length ? Math.max(1, Math.round((startOfDay(Math.min(now, to === Infinity ? now : to - 1)).getTime() - d.days[0].t) / DAY) + 1) : 0;
  d.dailyAvg = spanDays ? Math.round(d.plays / spanDays * 10) / 10 : 0;
  // what: songs / albums / apps inside it
  d.songs = new Map(); d.albums = new Map(); d.apps = new Map(); d.artists = new Map();
  for (const p of ps) {
    const i = info(p);
    bump(d.songs, i.song, () => ({ id: i.song, name: i.title, artist: i.artistNames.join(', '), art: p.art, plays: 0, ms: 0, last: 0 }), p);
    if (i.album) bump(d.albums, i.album, () => ({ id: i.album, name: i.albumName, artist: i.artistNames[0], art: p.art, plays: 0, ms: 0, last: 0, songs: new Set() }), p).songs.add(i.song);
    i.artists.forEach((a, j) => bump(d.artists, a, () => ({ id: a, name: i.artistNames[j], plays: 0, ms: 0, last: 0 }), p));
    bump(d.apps, p.src || p.dev || 'import', () => ({ id: p.src || p.dev || 'import', plays: 0, ms: 0, last: 0 }), p);
  }
  d.topSongs = top(d.songs); d.topAlbums = top(d.albums); d.topArtists = top(d.artists); d.topApps = top(d.apps);
  d.art = (ps.find(p => p.art) || all.find(p => p.art) || {}).art || '';
  // where it stands
  const R = allRanks(), group = { song: 'songs', artist: 'artists', album: 'albums', genre: 'genres' }[kind];
  d.rank = group && R[group].get(key) ? R[group].get(key) : null;
  d.peak = kind !== 'app' ? peakRank(kind, key) : null;
  d.badge = badgeOf(d.rank);
  // the all-time numbers (for the score)
  const allQ = all.filter(p => p.q);
  d.ever = { plays: allQ.length, starts: all.length, ms: sum(all, p => p.ms), skips: all.filter(p => p.k === SKIP).length, days: new Set(all.map(p => dayKey(p.s))).size };
  d.engagement = engagement(d, now);
  return d;
}
function bump(m, k, init, p) { let e = m.get(k); if (!e) m.set(k, e = init()); e.plays += p.q ? 1 : 0; e.ms += p.ms; e.last = Math.max(e.last, p.s); if (!e.art && p.art) e.art = p.art; return e; }
const top = m => [...m.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms || b.last - a.last);
/** plays that come right after the same song (you played it again), not counting loops the player made by itself (those are flagged) */
function replays(ps) { let n = 0; for (let i = 1; i < ps.length; i++) { const a = ps[i - 1], b = ps[i]; if (!(b.fl & F_LOOP) && info(a).song === info(b).song && b.s - (a.s + a.ms) < 5 * MIN) n++; } return n; }

/** the best monthly rank this song / artist / album ever had (by counted plays in that month) */
export function peakRank(kind, key) {
  const ck = 'peak' + kind + DB.ver; let tables = peakCache.get(ck);
  if (!tables) {
    peakCache.clear();
    const months = new Map();
    for (const p of visible()) {
      if (!p.q) continue; const t = new Date(p.s), mk = t.getFullYear() * 12 + t.getMonth(); let m = months.get(mk); if (!m) months.set(mk, m = new Map());
      const i = info(p), ids = kind === 'song' ? [i.song] : kind === 'album' ? (i.album ? [i.album] : []) : kind === 'genre' ? (genreOf(p) ? [genreOf(p)] : []) : i.artists;
      for (const id of ids) m.set(id, (m.get(id) || 0) + 1);
    }
    tables = new Map();
    for (const [mk, m] of months) { [...m.entries()].sort((a, b) => b[1] - a[1]).forEach(([id], i) => { const cur = tables.get(id); if (!cur || i + 1 < cur.rank) tables.set(id, { rank: i + 1, month: mk }); }); }
    peakCache.set(ck, tables);
  }
  const r = tables.get(key); if (!r) return null;
  return { rank: r.rank, month: new Date(Math.floor(r.month / 12), r.month % 12, 1).getTime() };
}
const peakCache = new Map();

/** "Top 1% artist" when the rank is in the top 1 / 5 / 10 / 25 % (and there are enough to compare with) */
export function badgeOf(r) {
  if (!r || r.of < 10) return null;
  const f = r.rank / r.of;
  if (f <= 0.01 && r.of >= 50) return { pct: 1, text: 'This is one of your absolute favorites!' };
  if (f <= 0.05) return { pct: 5, text: 'A real favorite of yours.' };
  if (f <= 0.10) return { pct: 10, text: 'You come back to this a lot.' };
  if (f <= 0.25) return { pct: 25, text: 'Part of your regular rotation.' };
  return null;
}

/**
 * Engagement score 0..100 from what you really did (all time): how much of it you hear (completion), how often you come back (plays),
 * how rarely you skip it, how recent it is, and on how many different days. Every part is shown on the page, nothing is guessed.
 */
export function engagement(d, now = Date.now()) {
  const e = d.ever; if (!e.starts) return { score: 0, label: 'Not heard yet', sub: '', parts: [] };
  const comp = Math.max(0, Math.min(1, d.completion / 100));
  const repeat = Math.min(1, Math.log2(1 + e.plays) / Math.log2(31));
  const noSkip = 1 - e.skips / e.starts;
  const days = (now - d.lastEver) / DAY, rec = days < 7 ? 1 : days < 30 ? 0.7 : days < 90 ? 0.4 : 0.15;
  const loyal = Math.min(1, e.days / 12);
  const parts = [['Heard to the end', comp, 30], ['Comes back', repeat, 25], ['Not skipped', noSkip, 15], ['Recently', rec, 15], ['On many days', loyal, 15]];
  const score = Math.round(parts.reduce((s, [, v, w]) => s + v * w, 0));
  const [label, sub] = score >= 85 ? ['Obsessed', 'Can’t stop'] : score >= 70 ? ['In love', 'A favorite'] : score >= 55 ? ['Regular', 'In rotation'] : score >= 40 ? ['Casual', 'Now and then'] : score >= 25 ? ['Occasional', 'Once in a while'] : ['Just met', 'Still new'];
  return { score, label, sub, parts: parts.map(([n, v, w]) => ({ name: n, pts: Math.round(v * w), max: w })) };
}

// ===================================================== insights =====================================================
/** songs you loved (10+ plays) that you have not played for 60+ days: your forgotten favorites */
export function forgotten(now = Date.now(), n = 12) {
  const m = new Map();
  for (const p of visible()) { if (!p.q) continue; const i = info(p); const e = m.get(i.song) || { id: i.song, name: i.title, artist: i.artistNames.join(', '), art: p.art, plays: 0, last: 0 }; e.plays++; e.last = Math.max(e.last, p.s); if (p.art) e.art = p.art; m.set(i.song, e); }
  return [...m.values()].filter(e => e.plays >= 10 && now - e.last >= 60 * DAY).sort((a, b) => b.plays - a.plays).slice(0, n).map(e => ({ ...e, days: Math.round((now - e.last) / DAY) }));
}
/** the songs that played on repeat the most in [from, to) */
export function onRepeat(from, to, n = 8) {
  const m = new Map();
  for (const p of visible()) { if (p.s < from || p.s >= to || !(p.fl & F_LOOP)) continue; const i = info(p); const e = m.get(i.song) || { id: i.song, name: i.title, artist: i.artistNames.join(', '), art: p.art, loops: 0 }; e.loops++; m.set(i.song, e); }
  return [...m.values()].sort((a, b) => b.loops - a.loops).slice(0, n);
}
/** weekdays vs weekend: average minutes per day of each */
export function weekPulse(A) {
  const wd = A.weekdays.slice(0, 5).reduce((a, b) => a + b, 0), we = A.weekdays[5] + A.weekdays[6];
  return { weekday: Math.round(wd / 5 / MIN), weekend: Math.round(we / 2 / MIN) };
}
/** longest run without a break, average session, sessions per active day */
export function sessionStats(from, to) {
  const sid = sessions(), m = new Map();
  for (const p of visible()) { if (p.s < from || p.s >= to) continue; const k = sid.get(p.id); const e = m.get(k) || { start: p.s, end: p.s, ms: 0, n: 0 }; e.end = Math.max(e.end, p.s + p.ms); e.ms += p.ms; e.n++; m.set(k, e); }
  const list = [...m.values()]; if (!list.length) return null;
  const longest = list.reduce((b, x) => (x.end - x.start > b.end - b.start ? x : b));
  return { count: list.length, avg: Math.round(list.reduce((s, x) => s + (x.end - x.start), 0) / list.length / MIN), longest };
}
/** calendar heat (minutes per day) for one year */
export function heat(year) {
  const days = new Map();
  for (const p of visible()) { const t = new Date(p.s); if (t.getFullYear() !== year) continue; const k = dayKey(p.s); days.set(k, (days.get(k) || 0) + p.ms); }
  return days;
}
/** milestones: the day of your 1st, 100th, 500th, 1,000th … counted play */
export function milestones() {
  const marks = [1, 100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000], out = []; let n = 0, i = 0;
  for (const p of visible()) { if (!p.q) continue; n++; if (n === marks[i]) { const inf = info(p); out.push({ n, t: p.s, name: inf.title, artist: inf.artistNames.join(', '), art: p.art }); i++; if (i >= marks.length) break; } }
  return out;
}
/** average tempo (BPM) of what you played in [from, to), from the details found online (only songs that have one) */
export function tempoOf(from, to, mk) {
  let w = 0, s = 0, n = 0;
  for (const p of visible()) { if (p.s < from || p.s >= to || !p.q) continue; const m = DB.meta.get(mk(p)); if (m && m.bpm > 40) { s += m.bpm * p.ms; w += p.ms; n++; } }
  return n >= 5 ? { bpm: Math.round(s / w), songs: n } : null;
}
