// Liquid Stats data layer (pure: no DOM). The history as plays, the songs / artists / albums they belong to, periods, and the segments
// that Liquid Dark's statistics engine (io/listenstats.js) and Wrapped (io/wrapped.js) read. Shared by the phone and the Windows app.
import { aggregate, rank, streaks, dayNum, startOfDay, addDays } from './io/listenstats.js';
import { artistKey, songArtists, isPlainName } from './io/artistnames.js';

export const DAY = 864e5, MIN = 60000;
export const F_LOOP = 1, F_CAPPED = 2, F_RECOVERED = 4, F_IMPORTED = 8, F_PC = 16, F_INFERRED = 32;
export const FULL = 0, PARTIAL = 1, SKIP = 2;
export const SESSION_GAP = 30 * MIN;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The history in memory. plays: oldest first. ver grows with every change (pages cache by it). */
export const DB = { plays: [], byId: new Map(), seq: 0, ver: 0, meta: new Map(), opts: { mergeVersions: true, mergeLive: false, splitArtists: true, aliases: {}, hidden: [] } };

/** Liquid Stats dump (Store.dump): { P:[[uid,s,e,ms,dur,pct,ti,ai,ali,aai,srci,pz,sk,k,q,fl,devi,arti,del]], S:[strings], seq } -> plays */
export function fromDump(j) {
  const S = j.S || [], out = [];
  for (const r of j.P || []) {
    if (!Array.isArray(r) || r.length < 18) continue;
    out.push({ id: r[0], s: r[1], e: r[2], ms: r[3], dur: r[4], pct: r[5], t: S[r[6]] || '', a: S[r[7]] || '', al: S[r[8]] || '', aa: S[r[9]] || '', src: S[r[10]] || '',
      pz: r[11], sk: r[12], k: r[13], q: r[14], fl: r[15], dev: S[r[16]] || '', art: S[r[17]] || '', del: r[18] || 0 });
  }
  return { plays: out, seq: j.seq || 0 };
}

/** Load the history (replaces everything) */
export function load(plays, seq = 0) {
  DB.plays = plays.filter(p => p && !p.del && p.s > 0 && p.t).sort((a, b) => a.s - b.s);
  DB.byId = new Map(DB.plays.map(p => [p.id, p])); DB.seq = seq; changed();
}
/** A new play (live from the tracker), or changes from the PC (del = 1 removes) */
export function upsert(list) {
  let n = 0;
  for (const p of list) {
    if (!p || !p.id) continue;
    const old = DB.byId.get(p.id);
    if (p.del) { if (old) { DB.plays.splice(DB.plays.indexOf(old), 1); DB.byId.delete(p.id); n++; } continue; }
    if (old) Object.assign(old, p); else { DB.byId.set(p.id, p); insertSorted(p); }
    n++;
  }
  if (n) changed();
  return n;
}
function insertSorted(p) { const a = DB.plays; let i = a.length; while (i > 0 && a[i - 1].s > p.s) i--; a.splice(i, 0, p); }
export function changed() { DB.ver++; cache.clear(); keys.clear(); }
export function setOpts(o) { Object.assign(DB.opts, o); changed(); }

// ===================================================== names and keys =====================================================
const cache = new Map(), keys = new Map();
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const DECOR_V = /\b(?:remaster(?:ed)?|deluxe|expanded|anniversary|bonus|explicit|clean|mono|stereo|single|album version|edition|re-?issue|reprise version)\b/i;
const DECOR_L = /\b(?:live|remix|mix|edit|version|acoustic|demo|instrumental|radio|unplugged|session)\b/i;
const FEAT_IN = /[(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s+[^)\]]*[)\]]/ig;
/** the song's own title for grouping: "(feat. …)" goes; "(Remastered 2011)", "- Deluxe" go when versions merge; "(Live)" / "(Remix)" too when Live + Remix merge */
export function titleKey(t, o = DB.opts) {
  let s = String(t ?? '').replace(FEAT_IN, ' ');
  if (o.mergeVersions) {
    s = s.replace(/[(\[]([^)\]]*)[)\]]/g, (m, x) => (DECOR_V.test(x) || (o.mergeLive && DECOR_L.test(x)) ? ' ' : m));
    s = s.replace(/\s[-–—]\s(.*)$/, (m, x) => (DECOR_V.test(x) || (o.mergeLive && DECOR_L.test(x)) ? '' : m));
  }
  return norm(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, '') || norm(t);
}
export function albumKey0(al, o = DB.opts) {
  let s = String(al ?? '');
  if (o.mergeVersions) s = s.replace(/[(\[]([^)\]]*)[)\]]/g, (m, x) => (DECOR_V.test(x) ? ' ' : m)).replace(/\s[-–—]\s(.*)$/, (m, x) => (DECOR_V.test(x) ? '' : m));
  return norm(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}
/** your renames ("aliases": { artist: {key: name}, album: {key: name}, song: {key: name} }) */
const alias = (kind, k, name) => { const m = DB.opts.aliases && DB.opts.aliases[kind]; return m && m[k] ? m[k] : name; };
const aliasKey = (kind, k) => { const m = DB.opts.aliases && DB.opts.aliases[kind + 'To']; return m && m[k] ? m[k] : k; };   // merged into another one

/** Every artist name that is certainly ONE artist (album artists, plain names): "A, B" is split only when a piece is one of these */
let known = null, knownVer = -1;
function knownArtists() {
  if (knownVer === DB.ver && known) return known;
  known = new Set();
  for (const p of DB.plays) { if (p.aa && isPlainName(p.aa)) known.add(artistKey(p.aa)); if (isPlainName(p.a)) known.add(artistKey(p.a)); }
  knownVer = DB.ver; return known;
}

/** The names a play belongs to (cached per play and data version). */
export function info(p) {
  const ck = p.id; let m = keys.get(ck); if (m) return m;
  const smart = { keyOf: artistKey };
  let artists = DB.opts.splitArtists ? songArtists(p.a, p.t, '', knownArtists(), smart) : [p.a];
  if (!artists.length) artists = [p.a || 'Unknown artist'];
  const aks = artists.map(n => aliasKey('artist', artistKey(n)));
  const names = artists.map((n, i) => alias('artist', aks[i], n));
  const main = aks[0] || artistKey(p.a);
  const sk = aliasKey('song', main + '\u0001' + titleKey(p.t));
  const albArtist = p.aa && !/^various( artists)?$/i.test(p.aa) ? aliasKey('artist', artistKey(p.aa)) : main;
  const ak = p.al ? aliasKey('album', albArtist + '\u0001' + albumKey0(p.al)) : '';
  m = { song: sk, title: alias('song', sk, p.t), artists: aks, artistNames: names, album: ak, albumName: p.al ? alias('album', ak, p.al) : '', albumArtist: albArtist };
  keys.set(ck, m); return m;
}
export const hidden = () => new Set(DB.opts.hidden || []);
/** plays that count in the stats (not hidden by you) */
export function visible(list = DB.plays) {
  const h = hidden(); if (!h.size) return list;
  return list.filter(p => { const i = info(p); return !h.has('s:' + i.song) && !h.has('app:' + p.src) && !i.artists.some(a => h.has('a:' + a)); });
}

// ===================================================== sessions + segments (for listenstats / Wrapped) =====================================================
/** one listening session = plays with less than 30 minutes between them */
export function sessions() {
  const ck = 'sess'; if (cache.has(ck)) return cache.get(ck);
  const ids = new Map(); let sid = 0, lastEnd = -Infinity;
  for (const p of DB.plays) { if (p.s - lastEnd > SESSION_GAP) sid++; ids.set(p.id, 's' + sid); lastEnd = Math.max(lastEnd, p.s + p.ms); }
  cache.set(ck, ids); return ids;
}
/** segments in Liquid Dark's shape: { i, t, a, al, aa, s, d, q, f, sid, pid } (one per play; time clipped to the play's own listening time) */
export function segments() {
  const ck = 'segs'; if (cache.has(ck)) return cache.get(ck);
  const sid = sessions();
  const segs = visible().map(p => ({ i: info(p).song, t: p.t, a: p.a, al: p.al, aa: p.aa, s: p.s, d: Math.max(0, p.ms), q: p.q ? 1 : 0, f: 1, sid: sid.get(p.id), pid: p.id, p }));
  cache.set(ck, segs); return segs;
}
/** meta() for listenstats.aggregate: names already HTML-safe (Wrapped puts them straight into the page) */
export function metaOf(g) {
  const i = info(g.p), gm = genreOf(g.p);
  return { id: i.song, title: esc(i.title), artists: i.artistNames.map(esc), albumKey: i.album || '', album: esc(i.albumName), genres: gm ? [esc(gm)] : [] };
}
/** genre from the details found online (song, then artist) */
export function genreOf(p) {
  const i = info(p), s = DB.meta.get('s:' + metaKeyArtist(p.a) + '|' + mk(p.t)); if (s && s.genre) return s.genre;
  const a = DB.meta.get('a:' + mk(i.artistNames[0])); return a && a.genre ? a.genre : '';
}
// keys the phone uses for the details cache (Meta.key: Rules.key = NFKD, no marks, lower case, single spaces)
export const mk = s => String(s ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const FEAT_SPLIT = /\s+(?:feat\.?|ft\.?|featuring|with)\s+/i;
export const metaKeyArtist = a => mk(String(a ?? '').split(FEAT_SPLIT)[0]);

// ===================================================== periods =====================================================
export const PERIODS = [['day', 'Today'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All time']];
/** [from, to) of a period around `ref` (ms). week starts on Monday (weekStart 1) or Sunday (0). */
export function range(period, ref = Date.now(), weekStart = 1) {
  const d = startOfDay(ref);
  if (period === 'day') return { from: d.getTime(), to: addDays(d, 1).getTime() };
  if (period === 'week') { const s = addDays(d, -((d.getDay() - weekStart + 7) % 7)); return { from: s.getTime(), to: addDays(s, 7).getTime() }; }
  if (period === 'month') return { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
  if (period === 'year') return { from: new Date(d.getFullYear(), 0, 1).getTime(), to: new Date(d.getFullYear() + 1, 0, 1).getTime() };
  const first = DB.plays.length ? startOfDay(DB.plays[0].s).getTime() : d.getTime();
  return { from: first, to: addDays(d, 1).getTime() };
}
/** the same period one step back (-1) or forward (+1) */
export function shift(period, ref, dir) {
  const d = new Date(ref);
  if (period === 'day') d.setDate(d.getDate() + dir);
  else if (period === 'week') d.setDate(d.getDate() + 7 * dir);
  else if (period === 'month') { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + dir); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
  else if (period === 'year') d.setFullYear(d.getFullYear() + dir);
  return d.getTime();
}
const MONS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Today", "Yesterday", "This week", "Last week", "December 2026", "2026", "All time" */
export function periodLabel(period, ref = Date.now(), weekStart = 1, now = Date.now()) {
  const r = range(period, ref, weekStart), cur = range(period, now, weekStart);
  if (period === 'all') return 'All time';
  if (r.from === cur.from) return { day: 'Today', week: 'This week', month: 'This month', year: 'This year' }[period];
  if (r.from === range(period, shift(period, now, -1), weekStart).from) return { day: 'Yesterday', week: 'Last week', month: 'Last month', year: 'Last year' }[period];
  const a = new Date(r.from), b = new Date(r.to - 1);
  if (period === 'day') return a.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  if (period === 'week') return a.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' – ' + b.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: a.getFullYear() !== new Date(now).getFullYear() ? 'numeric' : undefined });
  if (period === 'month') return MONS[a.getMonth()] + ' ' + a.getFullYear();
  return String(a.getFullYear());
}

/** The full statistics of [from, to) (Liquid Dark's aggregate: the same numbers on every page and in Wrapped). Cached. */
export function stats(from, to) {
  const ck = 'A' + from + ':' + to; if (cache.has(ck)) return cache.get(ck);
  const A = aggregate(segments(), from, to, metaOf);
  // our own extras: full / partial / skips, loops, apps, pauses
  A.full = 0; A.partial = 0; A.skips = 0; A.loops = 0; A.capped = 0; A.apps = new Map(); A.pauses = 0; A.counted = 0; A.pctSum = 0; A.pctN = 0;
  for (const g of segments()) {
    if (g.s < from || g.s >= to) continue; const p = g.p;
    if (p.k === FULL) A.full++; else if (p.k === PARTIAL) A.partial++; else A.skips++;
    if (p.fl & F_LOOP) A.loops++; if (p.fl & F_CAPPED) A.capped++;
    if (p.pct >= 0) { A.pctSum += p.pct; A.pctN++; }
    A.pauses += p.pz || 0; if (p.q) A.counted++;
    const app = p.src || (p.dev && p.dev !== 'phone' ? p.dev : 'import'); const e = A.apps.get(app) || { id: app, name: app, plays: 0, ms: 0 }; e.plays += p.q ? 1 : 0; e.ms += p.ms; A.apps.set(app, e);
  }
  A.quality = A.full + A.partial + A.skips ? Math.round((A.full + A.partial * 0.45) / (A.full + A.partial + A.skips) * 100) : 0;   // listening quality: how much of what started was really heard
  A.completion = A.pctN ? Math.round(A.pctSum / A.pctN) : 0;
  cache.set(ck, A); return A;
}
export const statsOf = (period, ref, weekStart) => { const r = range(period, ref, weekStart); return stats(r.from, r.to); };

/** streak of days with music (current and best) */
export function streak(now = Date.now()) {
  const ck = 'streak' + dayNum(now); if (cache.has(ck)) return cache.get(ck);
  const days = new Set(); for (const p of DB.plays) if (p.q) days.add(dayNum(p.s));
  const r = streaks([...days], dayNum(now)); cache.set(ck, r); return r;
}
export { rank, aggregate };

/** everything heard before `from` (for "new to you" discoveries) */
export function seenBefore(from) {
  const ck = 'seen' + from; if (cache.has(ck)) return cache.get(ck);
  const songs = new Set(), artists = new Set();
  for (const p of DB.plays) { if (p.s >= from) break; if (!p.q) continue; const i = info(p); songs.add(i.song); i.artistNames.forEach(n => artists.add(esc(n))); }
  const r = { songs, artists }; cache.set(ck, r); return r;
}

/** monthly rank tables: month -> Map(songKey -> rank) (for "peak position") */
export function monthRanks() {
  const ck = 'mranks'; if (cache.has(ck)) return cache.get(ck);
  const months = new Map();
  for (const p of visible()) { if (!p.q) continue; const d = new Date(p.s), mkey = d.getFullYear() * 12 + d.getMonth(); let m = months.get(mkey); if (!m) months.set(mkey, m = new Map()); const k = info(p).song; m.set(k, (m.get(k) || 0) + 1); }
  const out = new Map();
  for (const [mkey, m] of months) { const r = new Map(); [...m.entries()].sort((a, b) => b[1] - a[1]).forEach(([k], i) => r.set(k, i + 1)); out.set(mkey, r); }
  cache.set(ck, out); return out;
}

/** all-time ranks by counted plays (ties: listening time): songs, artists, albums -> Map(key -> { rank, of }), keyed like info() */
export function allRanks() {
  const ck = 'aranks'; if (cache.has(ck)) return cache.get(ck);
  const c = { songs: new Map(), artists: new Map(), albums: new Map(), genres: new Map() };
  const add = (m, k, p) => { const e = m.get(k) || [0, 0]; e[0] += p.q ? 1 : 0; e[1] += p.ms; m.set(k, e); };
  for (const p of visible()) { const i = info(p); add(c.songs, i.song, p); i.artists.forEach(a => add(c.artists, a, p)); if (i.album) add(c.albums, i.album, p); const g = genreOf(p); if (g) add(c.genres, g, p); }
  const r = {};
  for (const kind of Object.keys(c)) { const list = [...c[kind].entries()].filter(([, v]) => v[0] > 0).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]); const m = new Map(); list.forEach(([k], i) => m.set(k, { rank: i + 1, of: list.length })); r[kind] = m; }
  cache.set(ck, r); return r;
}

/** the plays of one song / artist / album / app (all time), oldest first */
export function playsOf(kind, key) {
  const ck = 'of' + kind + key; if (cache.has(ck)) return cache.get(ck);
  const out = [];
  for (const p of visible()) {
    const i = info(p);
    if (kind === 'song' ? i.song === key : kind === 'artist' ? i.artists.includes(key) : kind === 'album' ? i.album === key : kind === 'genre' ? genreOf(p) === key : (p.src || p.dev || 'import') === key) out.push(p);
  }
  cache.set(ck, out); return out;
}
/** a display name for an artist key / album key / song key */
export function nameOf(kind, key) {
  for (const p of visible()) {
    const i = info(p);
    if (kind === 'artist') { const j = i.artists.indexOf(key); if (j >= 0) return i.artistNames[j]; }
    if (kind === 'album' && i.album === key) return i.albumName;
    if (kind === 'song' && i.song === key) return i.title;
    if (kind === 'genre' && genreOf(p) === key) return key;
  }
  return '';
}

// ===================================================== formatting =====================================================
export const fmtMin = ms => { const m = Math.round((ms || 0) / MIN); return m.toLocaleString(); };
export function fmtTime(ms) {
  const m = Math.round((ms || 0) / MIN); if (m < 60) return m + 'm';
  const h = Math.floor(m / 60); return h.toLocaleString() + 'h ' + String(m % 60).padStart(2, '0') + 'm';
}
export const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);
export const plural = (n, w) => Number(n).toLocaleString() + ' ' + (Number(n) === 1 ? w : w + 's');
export function ago(t, now = Date.now()) {
  const s = Math.round((now - t) / 1000); if (s < 60) return 'just now'; const m = Math.round(s / 60); if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; const d = Math.round(h / 24); if (d < 7) return d + ' d ago';
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(t).getFullYear() !== new Date(now).getFullYear() ? 'numeric' : undefined });
}

// ===================================================== covers (the phone keeps them as art/KEY.jpg) =====================================================
/** Rules.key in Java: NFKD, no marks, lower case, single spaces */
const jtrim = s => s.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');   // Java's trim() also drops control characters
export const jkey = s => jtrim(String(s ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/\s+/g, ' '));
const M64 = (1n << 64n) - 1n, toS64 = x => x & M64;
/** Rules.artKey(artist, album, title) exactly (Java long arithmetic over UTF-16 chars) */
export function artKey(artist, album, title) {
  const base = jkey(artist) + '|' + (!album || !jtrim(String(album)) ? 't:' + jkey(title) : jkey(album));
  let h = 1125899906842597n, h2 = 0xcbf29ce484222325n;
  for (let i = 0; i < base.length; i++) { const c = BigInt(base.charCodeAt(i)); h = toS64(31n * h + c); h2 = toS64((h2 ^ c) * 0x100000001b3n); }
  return (h & 0xffffffffffffn).toString(16) + (h2 & 0xffffffn).toString(16);
}
export const artistArtKey = name => artKey(name, '\u0001artist', '');
