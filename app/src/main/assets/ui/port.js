// Import and export of listening history (pure parts tested in tests/port.test.mjs). Reads every format Liquid Dark reads (Spotify, Apple Music,
// Last.fm, YouTube Music, ListenBrainz, Tempo, Maloja, scrobbler logs, CSV, Liquid Dark) plus Liquid Stats' own backup; writes the same set.
import { parseListens, buildExport, FORMATS as LD_FORMATS, PERIODS, inPeriod } from './io/listenio.js';
import { unzipText, isZip } from './io/zipread.js';
import { zipFiles, toBase64, stamp } from './io/transfer.js';
import { fromLastfm } from './io/listensrc.js';
import { wide } from './io/idhash.js';
import { DB, info, F_IMPORTED, FULL, PARTIAL, SKIP } from './data.js';

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export { PERIODS };

/** where your history can come from (shown on the Import page, with how to get each file) */
export const SOURCES = [
  ['spotify', 'Spotify', 'Account › Privacy › Download your data › tick Extended streaming history. You get my_spotify_data.zip by email in a few days: pick the zip as it is.', '#1DB954'],
  ['apple', 'Apple Music', 'privacy.apple.com › Request a copy of your data › Apple Media Services. Pick the zip, or "Apple Music Play Activity.csv" from it.', '#FA243C'],
  ['lastfm', 'Last.fm', 'Type your Last.fm user name below (with a free API key), or pick a scrobbles CSV / JSON export.', '#D51007'],
  ['ytmusic', 'YouTube Music', 'takeout.google.com › YouTube and YouTube Music › history › JSON. Pick the zip or watch-history.json.', '#FF0000'],
  ['listenbrainz', 'ListenBrainz', 'listenbrainz.org › Settings › Export listens. Pick the zip or the JSON.', '#EB743B'],
  ['tempo', 'Tempo', 'In Tempo: Settings › Data, backup & privacy › Export backup. Pick the backup zip.', '#D59BB7'],
  ['liquiddark', 'Liquid Dark', 'In Liquid Dark: Settings › Listening data › Export › Liquid Dark backup.', '#FF375F'],
  ['liquidstats', 'Liquid Stats', 'A Liquid Stats backup from another phone, the PC app or Downloads › Liquid Stats.', '#BF5AF2'],
  ['more', 'Maloja, scrobbler.log, CSV', 'Maloja exports, Rockbox / Audioscrobbler .scrobbler.log files and any CSV with date, artist and title columns.', '#64D2FF'],
];

export const EXPORTS = [{ id: 'liquidstats', label: 'Liquid Stats backup (.json)', note: 'Everything, exactly as measured (completion, pauses, loops, apps). Best for a new phone or the PC app.', ext: 'json', mime: 'application/json' }]
  .concat(LD_FORMATS.map(f => f.id === 'liquid' ? { ...f, label: 'Liquid Dark history (.json)', note: 'Open it in Liquid Dark: Settings › Listening data › Import. Your plays count there too.' } : f));

// ===================================================== reading files =====================================================
/** bytes of one picked file -> [{ name, text }] (a zip is opened and its data files are read) */
export async function filesOf(name, bytes) {
  if (isZip(bytes)) return unzipText(bytes, { max: 200 * 1024 * 1024 });
  return [{ name, text: new TextDecoder('utf-8').decode(bytes) }];
}

/** one file's text -> { format, rows } (rows ready for the history), or throws */
export function parseFile(text, name = '') {
  const t = String(text ?? '').replace(/^﻿/, '');
  if (/^\s*\{/.test(t)) { let o = null; try { o = JSON.parse(t); } catch { } if (o && o.app === 'liquid-stats' && Array.isArray(o.plays)) return { format: 'liquidstats', rows: o.plays.filter(p => p && p.id && p.t && p.s > 0).map(p => ({ ...p, del: 0 })) }; }
  const r = parseListens(t, name);
  if (r.format === 'liquid') return { format: 'liquiddark', rows: fromLiquidDark(r.segs) };
  return { format: r.format === 'json' ? guessJson(t) : r.format, rows: r.plays.map(p => rowOf(p, r.format)) };
}
const guessJson = t => (/master_metadata_track_name|"msPlayed"/.test(t.slice(0, 20000)) ? 'spotify' : /track_metadata/.test(t.slice(0, 20000)) ? 'listenbrainz' : 'json');

/** a play from another app -> a row. Its id comes from the start + artist + title, so importing the same file twice adds nothing. */
export function rowOf(p, format = '') {
  const known = p.ms > 0, dur = p.dur > 0 ? Math.round(p.dur) : 0;
  const ms = Math.min(216e5, Math.round(known ? p.ms : (dur || 180000)));
  const pct = dur > 0 ? Math.min(100, Math.round(ms / dur * 100)) : -1;
  const k = pct >= 0 ? (pct >= 80 ? FULL : pct >= 30 ? PARTIAL : SKIP) : (known && ms < 30000 ? SKIP : FULL);
  const spotify = p.src === 'spotify' || format === 'spotify';
  const q = spotify ? (ms >= 30000 ? 1 : 0) : (!known ? 1 : (ms >= Math.min(30000, dur ? dur / 2 : 30000) && k !== SKIP ? 1 : 0));
  return { id: 'i-' + wide(p.start + '|' + norm(p.rawArtist ?? p.artist) + '|' + norm(p.rawTitle ?? p.title)), s: p.start, e: p.start + ms, ms, dur, pct, t: p.title, a: p.artist, al: p.album || '', aa: p.albumArtist || '',
    src: spotify ? 'spotify' : format || p.src || 'import', pz: 0, sk: 0, k, q, fl: F_IMPORTED, dev: 'import' };
}
/** Liquid Dark's own history: segments of one play (same pid) become one play */
export function fromLiquidDark(segs) {
  const m = new Map();
  for (const g of segs) { const k = g.pid || 's' + g.s; let p = m.get(k); if (!p) m.set(k, p = { start: g.s, ms: 0, title: g.t, artist: g.a, album: g.al, albumArtist: g.aa, dur: g.l || 0, q: 0 }); p.start = Math.min(p.start, g.s); p.ms += g.d; if (g.q) p.q = 1; if (g.l > 0) p.dur = Math.max(p.dur, g.l); }
  return [...m.values()].map(p => { const r = rowOf(p, 'liquiddark'); r.q = p.q; r.src = 'com.liquid.flacplayer'; if (!p.q && r.k !== SKIP) r.k = SKIP; return r; });
}

/** which rows are new: not the same id, and not the same song starting within 90 s of a play already here (the phone tracked it live, the file has it too) */
export function plan(rows, have = DB.plays) {
  const ids = new Set(have.map(p => p.id)), near = new Map();
  for (const p of have) { const k = norm(p.t) + '|' + norm(p.a); (near.get(k) || near.set(k, []).get(k)).push(p.s); }
  const out = [], seen = new Set(); let dup = 0;
  for (const r of rows) {
    if (ids.has(r.id) || seen.has(r.id)) { dup++; continue; }
    const l = near.get(norm(r.t) + '|' + norm(r.a)); if (l && l.some(s => Math.abs(s - r.s) < 90000)) { dup++; continue; }
    seen.add(r.id); out.push(r);
  }
  out.sort((a, b) => a.s - b.s);
  return { rows: out, dup, total: rows.length, from: out.length ? out[0].s : 0, to: out.length ? out[out.length - 1].s : 0 };
}

// ===================================================== Last.fm by user name =====================================================
/** every scrobble of a Last.fm user (200 a page), newest first; onPage(done, pages) for the progress bar. Needs a free API key (last.fm/api/account/create). */
export async function lastfmUser(user, key, onPage = () => {}, fetchFn = fetch) {
  const url = page => `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${encodeURIComponent(user)}&api_key=${encodeURIComponent(key)}&format=json&limit=200&extended=0&page=${page}`;
  const rows = []; let pages = 1;
  for (let page = 1; page <= pages && page <= 2000; page++) {
    let j = null;
    for (let tries = 0; tries < 3 && !j; tries++) { try { const r = await fetchFn(url(page)); j = await r.json(); if (j.error) throw new Error(j.message || 'Last.fm said no'); } catch (e) { if (tries === 2 || /user not found|invalid api key/i.test(String(e.message))) throw e; await new Promise(r => setTimeout(r, 1500)); } }
    pages = +(j.recenttracks && j.recenttracks['@attr'] && j.recenttracks['@attr'].totalPages) || 1;
    for (const p of fromLastfm(j) || []) rows.push(rowOf(p, 'lastfm'));
    onPage(page, pages);
  }
  return rows;
}

// ===================================================== writing =====================================================
/** our plays in Liquid Dark's segment shape (what listenio's exporters read) */
export function segsOf(plays) {
  return plays.map(p => ({ i: info(p).song, t: p.t, a: p.a, al: p.al, aa: p.aa, s: p.s, d: p.ms, f: 1, q: p.q ? 1 : 0, sid: '', pid: p.id, n: 0, l: p.dur || 0, tz: -new Date(p.s).getTimezoneOffset() }));
}
/** a file in the chosen format for the chosen period: { name, mime, text } or { name, mime, b64 } (a zip), and how many plays it holds */
export function exportFile(fmt, period = 'all', userName = '', now = new Date()) {
  const plays = inPeriod(DB.plays.map(p => ({ ...p })), period, now);   // (inPeriod reads .s)
  if (fmt === 'liquidstats') {
    const text = JSON.stringify({ app: 'liquid-stats', kind: 'listening-stats', version: 1, exported: now.getTime(), plays: plays.map(({ art, ...p }) => p) });
    return { name: `liquid-stats-backup-${stamp(now)}.json`, mime: 'application/json', text, count: plays.length };
  }
  const f = buildExport(fmt, segsOf(plays), now, userName);
  const name = f.name.replace(/^liquid-dark-listening/, fmt === 'liquid' ? 'liquid-dark-listening' : 'liquid-stats');
  if (f.files) return { name, mime: f.mime, b64: toBase64(zipFiles(f.files, now)), count: f.count };
  return { name, mime: f.mime, text: f.text, count: f.count };
}
