// v385 (owner): "Liquid Stats Wrapped" — like Spotify Wrapped and Apple Music Replay, but for ANY stretch of time (a day, a week, a month, a year, all time or custom dates).
// Unlike the Snapshot (one still picture), Wrapped is a full-screen story: animated slides that play one after another, tap right / left to skip, hold to pause.
// Ideas taken from the real ones (researched 2025-26): Spotify's 2025 "visual mixtape" (bold colour on black, textures, a Top Song Quiz before the reveal,
// a Top Artist "sprint" race), Apple Replay's moving colour gradients, full-screen reels with the artist / album art woven in, and an all-time view.
// This file has two parts: wrappedModel() = pure numbers -> slide list (tested in node), playWrapped() = the animated player (DOM).
import { rank, bestDay, obsession, personality, dayNight, discoveries, fmtDur, hour12 } from './listenstats.js';

const MIN = 60000;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hashOf = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Slide palettes (three blob colours + the text accent). Bold colour on near-black, like both apps' 2025 designs; the app's red leads. */
export const PALETTES = [
  ['#5e5ce6', '#00e0ff', '#ff4fd8', '#dcd9ff'],
  ['#ff6a3d', '#ff2e7e', '#ffd23f', '#ffe3d6'],
  ['#00d68f', '#0a84ff', '#b4ff3a', '#d6fff0'],
  ['#bf5af2', '#ff375f', '#ff9f0a', '#f3dcff'],
  ['#00c7be', '#5856d6', '#64d2ff', '#d4fbf9'],
  ['#ff2d55', '#af52de', '#30b0ff', '#ffd6df'],
  ['#ffcc00', '#ff6b00', '#ff2d9a', '#fff4c7'],
  ['#34c759', '#00c2ff', '#7d5cff', '#dcffe4']
];

/**
 * The slides for one period. A = aggregate() of the period, o = { label, period ('daily'|'weekly'|'monthly'|'yearly'|'overall'|'custom'), cover(kind, entry) -> { url, g },
 * seen ({ songs:Set, artists:Set } of everything before the period, or null), streak ({ current, best } or null) }.
 * Only real numbers: a slide whose numbers are missing is left out (no invented data).
 */
export function wrappedModel(A, o = {}) {
  const cover = o.cover || (() => ({ url: '', g: '' }));
  const label = String(o.label || ''), period = o.period || 'custom';
  const mins = Math.round((A && A.totalMs || 0) / MIN);
  const M = { label, period, mins, empty: !A || A.totalMs < MIN || !A.songs || !A.songs.size, slides: [] };
  const add = (k, d, ms) => M.slides.push({ k, ms, ...d });
  add('intro', { label }, 4600);
  if (M.empty) { add('empty', { label }, 6000); return M; }
  const songs = rank(A.songs, 'plays'), artists = rank(A.artists, 'plays'), albums = rank(A.albums, 'plays'), genres = rank(A.genres, 'time');
  const songCov = e => cover('song', e), top = songs[0];
  // Apple Replay-style opening reel: a moving wall of your covers
  const wallC = [], wk = new Set(); for (const e of [...songs.slice(0, 30), ...albums.slice(0, 12)]) { const c = e.albumKey !== undefined || e.artists ? songCov(e) : cover('album', e); const k = (c && (c.url || c.g)) || ''; if (k && !wk.has(k)) { wk.add(k); wallC.push(c); } if (wallC.length >= 18) break; }
  if (wallC.length >= 4) add('wall', { covs: wallC, songs: A.songs.size, albums: A.albums.size }, 6400);
  add('minutes', { mins, ms0: A.totalMs, plays: A.plays, songs: A.songs.size, artists: A.artists.size, days: [...A.days.values()].filter(d => d.ms > 0).length }, 7600);
  // Apple Replay-style milestones: the day you passed 100, 500, 1,000 … minutes (real days from the history)
  const dl = [...A.days.values()].filter(d => d.ms > 0).sort((a, b) => a.t - b.t), ms = []; let acc = 0, mi = 0; const MS = [60, 300, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000];
  for (const d of dl) { acc += d.ms; while (mi < MS.length && acc >= MS[mi] * MIN) { ms.push({ mins: MS[mi], t: d.t }); mi++; } }
  if (ms.length >= 2) add('milestones', { list: ms.slice(-5) }, 7400);
  // your rhythm: days of a week / month, months of a year, months or years of all time (Replay's monthly highlights)
  const rh = rhythmOf(A, period, o.from || A.from, o.to || A.to); if (rh && rh.bars.filter(b => b.ms > 0).length >= 2) add('rhythm', rh, 7600);
  if (songs.length >= 3) {
    const pool = songs.slice(1, 8), seed = hashOf(label + top.id), others = [];
    for (let i = 0; others.length < Math.min(3, pool.length) && i < pool.length; i++) others.push(pool[(seed + i) % pool.length]);   // up to 3 other top songs, a different set each time
    const opts = [top, ...others].map(e => ({ id: e.id, name: e.name, artists: e.artists.join(', '), cov: songCov(e) }));
    const pos = seed % opts.length; [opts[0], opts[pos]] = [opts[pos], opts[0]];   // the right answer is not always first
    add('quiz', { opts, answer: top.id }, 9000);
  }
  add('topsong', { id: top.id, name: top.name, artists: top.artists.join(', '), plays: top.plays, dur: fmtDur(top.ms), cov: songCov(top), loops: top.loops || 0 }, 7600);
  if (songs.length >= 2) add('topsongs', { list: songs.slice(0, 5).map((e, i) => ({ n: i + 1, id: e.id, name: e.name, artists: e.artists.join(', '), plays: e.plays, dur: fmtDur(e.ms), cov: songCov(e) })) }, 7800);
  const ta = artists[0];
  if (ta) {
    const share = A.totalMs ? Math.round(ta.ms / A.totalMs * 100) : 0, best = rank([...A.songs.values()].filter(s => s.artists.includes(ta.id)), 'plays')[0];
    add('topartist', { name: ta.name, plays: ta.plays, dur: fmtDur(ta.ms), songs: ta.songs.size, share, cov: cover('artist', ta), best: best ? best.name : '' }, 7600);
  }
  if (artists.length >= 2) { const mx = Math.max(1, ...artists.slice(0, 5).map(a => a.ms)); add('sprint', { list: artists.slice(0, 5).map((a, i) => ({ n: i + 1, name: a.name, plays: a.plays, dur: fmtDur(a.ms), mins: Math.max(1, Math.round(a.ms / MIN)), w: Math.max(8, Math.round(a.ms / mx * 100)), cov: cover('artist', a) })) }, 8000); }
  const tal = albums[0];
  const goodAl = albums.filter(a => a.name && !/^unknown album$/i.test(a.name));
  if (goodAl.length >= 3) add('albumflow', { list: goodAl.slice(0, 5).map((a, i) => ({ n: i + 1, name: a.name, plays: a.plays, cov: cover('album', a) })) }, 7600);   // Replay-style cover flow of your top albums
  if (tal && tal.name && !/^unknown album$/i.test(tal.name)) add('topalbum', { name: tal.name, plays: tal.plays, dur: fmtDur(tal.ms), songs: tal.songs.size, cov: cover('album', tal), more: albums.slice(1, 4).map(a => cover('album', a)) }, 7200);
  if (genres.length) { const sum = genres.reduce((s, g) => s + g.ms, 0) || 1; add('genre', { name: genres[0].name, list: genres.slice(0, 7).map(g => ({ name: g.name, pct: Math.max(1, Math.round(g.ms / sum * 100)) })) }, 7200); }
  const dn = dayNight(A);
  if (dn) { let bh = 0; A.hours.forEach((v, h) => { if (v > A.hours[bh]) bh = h; }); add('clock', { hours: A.hours.map(v => Math.round(v / MIN)), busiest: hour12(bh), bh, dn }, 7800); }
  const activeDays = [...A.days.values()].filter(d => d.ms > 0);
  if (period !== 'daily' && activeDays.length >= 2) {
    const b = bestDay(A), wd = A.weekdays.indexOf(Math.max(...A.weekdays));
    const span = Math.max(1, Math.min(366, Math.round(((o.to || A.to) - (o.from || A.from)) / 864e5)));
    add('days', { active: activeDays.length, span: period === 'overall' ? 0 : span, best: b ? { t: b.t, dur: fmtDur(b.ms), plays: b.plays } : null, weekday: A.weekdays[wd] > 0 ? WD[wd] : '',
      dots: period === 'overall' ? [] : Array.from({ length: Math.min(span, 371) }, (_, i) => { const d = new Date(o.from || A.from); d.setDate(d.getDate() + i); const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); const e = A.days.get(k); return e ? e.ms : 0; }),
      streak: o.streak || null }, 7600);
  }
  const ob = obsession(A);
  if (ob && ob.plays >= 3) { const s = A.songs.get(ob.id); if (s) add('obsession', { name: s.name, artists: s.artists.join(', '), plays: ob.plays, t: ob.t, cov: songCov(s) }, 6800); }
  if (o.seen) { const dc = discoveries(A, o.seen); if (dc.songs.length || dc.artists.length) add('discover', { songs: dc.songs.length, artists: dc.artists.length, first: dc.songs[0] ? { name: dc.songs[0].name, artists: dc.songs[0].artists.join(', '), cov: songCov(dc.songs[0]) } : null }, 7000); }
  const pe = personality(A);
  if (pe) add('persona', { name: pe.name, text: pe.text }, 7200);
  const iA = M.slides.findIndex(x => x.k === 'albumflow'), iT = M.slides.findIndex(x => x.k === 'topalbum'); if (iA >= 0 && iT > iA) M.slides.splice(iT, 0, M.slides.splice(iA, 1)[0]);   // the flow comes after the top album
  add('summary', { label, mins, top5: songs.slice(0, 5).map(e => ({ name: e.name, cov: songCov(e) })), art5: artists.slice(0, 5).map(a => ({ name: a.name })), genre: genres[0] ? genres[0].name : '', persona: pe ? pe.name : '', cov: songCov(top) }, 12000);
  return M;
}

const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Bars of the period: days (a week / a month / short custom), months (a year / long custom / all time up to 2 years), years (longer). Real minutes from A.days. */
export function rhythmOf(A, period, from, to) {
  if (period === 'daily' || !A || !A.days) return null;
  const days = [...A.days.values()].filter(d => d.ms > 0); if (!days.length) return null;
  const first = period === 'overall' ? Math.min(...days.map(d => d.t)) : from, last = period === 'overall' ? Math.max(...days.map(d => d.t)) + 864e5 : to;
  const nDays = Math.round((last - first) / 864e5); let bars = [], unit;
  if (nDays <= 62) { unit = 'day'; for (let i = 0; i < nDays; i++) { const d = new Date(first); d.setDate(d.getDate() + i); if (d.getTime() > Date.now() && bars.length >= 7) break; /* days still to come are left out */ const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); const e = A.days.get(k); bars.push({ l: nDays <= 7 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : String(d.getDate()), long: d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), ms: e ? e.ms : 0 }); } }
  else {
    const a = new Date(first), b = new Date(last - 1), months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
    if (months <= 24) { unit = 'month'; for (let i = 0; i < months; i++) { const y = a.getFullYear() + Math.floor((a.getMonth() + i) / 12), m = (a.getMonth() + i) % 12; bars.push({ y, m, l: MONS[m], long: MONL[m] + (period === 'yearly' ? '' : ' ' + y), ms: 0 }); } for (const d of days) { const x = new Date(d.t), j = (x.getFullYear() - a.getFullYear()) * 12 + x.getMonth() - a.getMonth(); if (bars[j]) bars[j].ms += d.ms; } }
    else { unit = 'year'; for (let y = a.getFullYear(); y <= b.getFullYear(); y++) bars.push({ y, l: String(y), long: String(y), ms: 0 }); for (const d of days) { const j = new Date(d.t).getFullYear() - a.getFullYear(); if (bars[j]) bars[j].ms += d.ms; } }
  }
  let pk = 0; bars.forEach((x, i) => { if (x.ms > bars[pk].ms) pk = i; });
  return { unit, bars: bars.map(x => ({ l: x.l, ms: x.ms, mins: Math.round(x.ms / MIN) })), peak: pk, peakLabel: bars[pk].long, peakDur: fmtDur(bars[pk].ms) };
}

/* ===================================================================== the player ===================================================================== */
const letters = (s, cls = '', max = 0) => { let t = String(s).replace(/&(amp|lt|gt|quot|#39);/g, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[m])); /* v389 (owner): names are never cut; a long one gets a smaller size instead (l1 / l2) */ const lw = Math.max(0, ...t.split(' ').map(w => w.length)); if (max && (t.length > max || lw > 13)) cls += t.length > max * 1.6 || lw > 18 ? ' l2' : ' l1'; let i = 0; return `<span class="wrl ${cls}" role="text" aria-label="${esc(t)}" style="--ls:${Math.max(12, Math.min(34, Math.round(900 / Math.max(1, t.length))))}ms">${t.split(' ').map(w => `<span class="w" aria-hidden="true">${[...w].map(ch => `<span style="--i:${i++}">${esc(ch)}</span>`).join('')}</span>`).join('<span class="sp" aria-hidden="true"> </span>')}</span>`; };
const odo = n => { const s = Number(n).toLocaleString(); let i = 0; return `<span class="wrodo" aria-label="${esc(s)}">${[...s].map(ch => /\d/.test(ch) ? `<span class="wrdig" aria-hidden="true" style="--d:${ch};--i:${i++}"><span>${'0123456789'.split('').map(x => `<b>${x}</b>`).join('')}</span></span>` : `<span class="wrsep" aria-hidden="true">${esc(ch)}</span>`).join('')}</span>`; };
const pl = (n, w) => Number(n) === 1 ? w : w + 's';   // v390: "1 play", "1 song" (not "1 plays")
const cnt = (n, delay = 0) => `<b class="wrcnt" data-n="${Number(n) || 0}" data-delay="${delay}">0</b>`;
/* v390 (owner: "the top albums still blink with many GIFs and pictures"): a picture is a real <img> drawn only once it is decoded (decoding="sync": the phone
   never shows a cover before its picture is ready, which a CSS background can do). Only the one big picture of a slide (live) plays your GIF; every other copy of
   a GIF (the fan behind, the album flow, the race, lists, the quiz) shows its still frame, so the phone does not redraw 4-5 moving pictures every GIF frame. */
const art = (c, cls = '', i = 0, live = false) => { const src = c && (c.gif && !live && c.still ? c.still : c.url);
  if (src) return `<span class="wrart ${cls}" style="--g:#18181d;--i:${i}"><img src="${esc(String(src))}" alt="" decoding="sync" draggable="false"></span>`;
  return `<span class="wrart ${cls}" style="--g:${(c && c.g) || 'linear-gradient(135deg,#333,#111)'};--i:${i}"></span>`; };
/* v390: the soft colour shapes (the liquid background, the drop that opens a slide) are drawn once into tiny canvases that the phone's graphics chip stretches: a
   soft gradient looks the same, but each takes a few kilobytes instead of a full-screen picture of several megabytes (too many of those and a phone drops parts of
   the screen: the blinking and the empty square in the corner). */
const rgba = (h, a) => { const m = /^#?([0-9a-f]{6})/i.exec(String(h || '')), n = m ? parseInt(m[1], 16) : 0x888888; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
function paintSoft(cv, stops) { const x = cv && cv.getContext && cv.getContext('2d'); if (!x) return; const w = cv.width, r = w / 2, g = x.createRadialGradient(r, r, 0, r, r, r); stops.forEach(([o, c]) => g.addColorStop(o, c)); x.clearRect(0, 0, w, w); x.fillStyle = g; x.fillRect(0, 0, w, w); }
const BLOBS = { b1: p => [[0, rgba(p[0], 1)], [.45, rgba(p[0], .4)], [1, rgba(p[0], 0)]], b2: p => [[0, rgba(p[1], 1)], [.45, rgba(p[1], .35)], [1, rgba(p[1], 0)]], b3: p => [[0, rgba(p[2], 1)], [.45, rgba(p[2], .4)], [1, rgba(p[2], 0)]], b4: p => [[0, rgba(p[3], 1)], [1, rgba(p[3], 0)]] };
const dayName = t => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

function slideHtml(s, M) {
  switch (s.k) {
    case 'intro': return `<div class="wrc wrintro"><div class="wrdrop"><i></i><i></i><i></i></div><p class="wrkick">Liquid Stats</p>${letters('Wrapped', 'wrhuge')}<p class="wrliq" data-t="${esc(s.label)}"><span>${esc(s.label)}</span></p><p class="wrhint wrup" style="--i:13">Tap to go on · hold to pause</p></div>`;
    case 'empty': return `<div class="wrc"><p class="wrkick">${esc(s.label)}</p>${letters('Quiet time', 'wrbig')}<p class="wrsub wrup" style="--i:8">There is not enough listening here yet. Play some music, or choose a longer stretch of time.</p></div>`;
    case 'wall': { const rows = [0, 1, 2, 3].map(r => { const c = s.covs.filter((_, i) => i % 4 === r).concat(s.covs.filter((_, i) => i % 4 !== r)).slice(0, 6); return `<div class="wrwrow" style="--r:${r}"><div class="wrwtrack">${[...c, ...c].map((x, i) => art(x && x.still ? { url: x.still, g: x.g } : x, 'wrwart', i)).join('')}</div></div>`; }).join('');
      return `<div class="wrc wrwall"><div class="wrwplane" aria-hidden="true">${rows}</div><div class="wrwtext"><p class="wrkick wrup">Your music, in pictures</p>${letters(s.songs + ' songs', 'wrbig')}<p class="wrsub wrup" style="--i:10">from ${s.albums} ${pl(s.albums, 'album')}</p></div></div>`; }
    case 'milestones': return `<div class="wrc wrmiles"><p class="wrkick wrup">Milestones</p>${letters('Every minute counts', 'wrmid')}<div class="wrmline">${s.list.map((m, i) => `<div class="wrms" style="--i:${i}"><i></i><span><b>${m.mins.toLocaleString()} minutes</b><small>${esc(new Date(m.t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))}</small></span></div>`).join('')}</div></div>`;
    case 'rhythm': { const mx = Math.max(1, ...s.bars.map(b => b.ms)), many = s.bars.length > 14; return `<div class="wrc wrrhythm"><p class="wrkick wrup">Your ${s.unit === 'day' ? 'days' : s.unit === 'month' ? 'months' : 'years'}</p>${letters(s.peakLabel, 'wrmid')}<p class="wrsub wrup" style="--i:8">was your biggest ${s.unit} · ${esc(s.peakDur)}</p>
      <div class="wrrbars${many ? ' many' : ''}">${s.bars.map((b, i) => `<div class="wrrb${i === s.peak ? ' pk' : ''}" style="--i:${i};--h:${Math.max(b.ms ? 4 : 1, Math.round(b.ms / mx * 100))}%"><i></i>${!many || i % Math.ceil(s.bars.length / 10) === 0 || i === s.peak ? `<em>${esc(b.l)}</em>` : ''}</div>`).join('')}</div></div>`; }
    case 'albumflow': return `<div class="wrc wrflow"><p class="wrkick wrup">Your top albums</p><div class="wrfstage" aria-hidden="true">${s.list.map((a, i) => `<div class="wrfi" style="--i:${i};--n:${s.list.length}">${art(a.cov, 'wrfart')}</div>`).join('')}</div><div class="wrflist">${s.list.map((a, i) => `<p class="wrup" style="--i:${8 + i}"><em>${a.n}</em><span>${a.name}</span><small>${a.plays} ${pl(a.plays, 'play')}</small></p>`).join('')}</div></div>`;
    case 'minutes': return `<div class="wrc wrmin"><div class="wrwave"><i></i><i></i></div><p class="wrkick wrup">You listened for</p><div class="wrnum wrlensbox">${odo(s.mins)}<i class="wrlens" aria-hidden="true"></i></div><p class="wrbigw wrup" style="--i:10">minutes</p>
      <div class="wrchips"><span class="wrchip wrup" style="--i:14">${cnt(s.plays, 1300)} ${pl(s.plays, 'play')}</span><span class="wrchip wrup" style="--i:16">${cnt(s.songs, 1450)} ${pl(s.songs, 'song')}</span><span class="wrchip wrup" style="--i:18">${cnt(s.artists, 1600)} ${pl(s.artists, 'artist')}</span>${s.days > 1 ? `<span class="wrchip wrup" style="--i:20">${cnt(s.days, 1750)} ${pl(s.days, 'day')}</span>` : ''}</div>
      <p class="wrsub wrup" style="--i:22">That is ${esc(fmtDur(s.ms0))} of music.</p></div>`;
    case 'quiz': return `<div class="wrc wrquiz"><p class="wrkick wrup">Quick quiz</p>${letters('Which song was your #1?', 'wrmid')}<div class="wrqgrid">${s.opts.map((o, i) => `<button class="wrq" data-wr="guess" data-id="${esc(o.id)}" style="--i:${i}">${art(o.cov, 'wrqart')}<span class="wrqt"><b>${o.name}</b><small>${o.artists}</small></span></button>`).join('')}</div><p class="wrsub wrqres" aria-live="polite">Tap your guess</p></div>`;
    case 'topsong': return `<div class="wrc wrtopsong"><p class="wrkick wrup">Your top song</p><div class="wrvinyl">${art(s.cov, 'wrbigart', 0, true)}<i class="wrdisc"></i></div>${letters(s.name, 'wrtitle', 20)}<p class="wrsub wrup" style="--i:14">${s.artists}</p>
      <div class="wrchips"><span class="wrchip wrup" style="--i:17">${cnt(s.plays, 1500)} ${pl(s.plays, 'play')}</span><span class="wrchip wrup" style="--i:19">${esc(s.dur)}</span>${s.loops ? `<span class="wrchip wrup" style="--i:21">on repeat ${cnt(s.loops, 1800)}×</span>` : ''}</div></div>`;
    case 'topsongs': return `<div class="wrc wrlist"><p class="wrkick wrup">Your top songs</p><div class="wrrows">${s.list.map((e, i) => `<div class="wrrow" style="--i:${i}"><span class="wrrank">${e.n}</span>${art(e.cov, 'wrrowart')}<span class="wrrowt"><b>${e.name}</b><small>${e.artists} · ${e.plays} ${pl(e.plays, 'play')}</small></span></div>`).join('')}</div></div>`;
    case 'topartist': return `<div class="wrc wrartist"><p class="wrkick wrup">Your top artist</p><div class="wrrings"><i></i><i></i><i></i>${art(s.cov, 'wrround', 0, true)}</div>${letters(s.name, 'wrtitle', 20)}
      <div class="wrchips"><span class="wrchip wrup" style="--i:14">${cnt(s.plays, 1500)} ${pl(s.plays, 'play')}</span><span class="wrchip wrup" style="--i:16">${esc(s.dur)}</span><span class="wrchip wrup" style="--i:18">${cnt(s.share, 1700)}% of your time</span></div>${s.best ? `<p class="wrsub wrup" style="--i:21">Most played: ${s.best}</p>` : ''}</div>`;
    case 'sprint': return `<div class="wrc wrsprint"><p class="wrkick wrup">The top artist race</p>${letters('Who got there first?', 'wrmid')}<div class="wrlanes">${s.list.map((a, i) => `<div class="wrlane" style="--i:${i};--w:${a.w}%"><span class="wrlname"><b>${a.n}</b> ${a.name}</span><span class="wrtrack"><i>${art(a.cov, 'wrrunner')}</i></span><span class="wrlmin">${cnt(a.mins, 900 + i * 120)} min</span></div>`).join('')}</div></div>`;
    case 'topalbum': return `<div class="wrc wralbum"><p class="wrkick wrup">Your top album</p><div class="wrfan">${s.more.map((c, i) => art(c, 'wrfanart', i + 1)).join('')}${art(s.cov, 'wrfanart wrfantop', 0, true)}</div>${letters(s.name, 'wrtitle', 20)}
      <div class="wrchips"><span class="wrchip wrup" style="--i:15">${cnt(s.plays, 1500)} ${pl(s.plays, 'play')}</span><span class="wrchip wrup" style="--i:17">${esc(s.dur)}</span><span class="wrchip wrup" style="--i:19">${cnt(s.songs, 1700)} ${pl(s.songs, 'song')}</span></div></div>`;
    case 'genre': return `<div class="wrc wrgenre"><p class="wrkick wrup">Your top genre</p><div class="wrbubbles">${s.list.map((g, i) => `<span class="wrbub${i ? '' : ' top'}" style="--n:${Math.max(6, ...String(g.name).replace(/&[a-z#0-9]+;/g, 'x').split(/[\s/]+/).map(w => w.length))};--i:${i};--s:${Math.max(66, Math.min(170, 52 + g.pct * 2.2))}px;--x:${[50, 18, 80, 28, 74, 12, 88][i]}%;--y:${[46, 22, 26, 78, 76, 52, 56][i]}%"><b>${g.name}</b><small>${g.pct}%</small></span>`).join('')}</div>${letters(s.name, 'wrtitle', 20)}</div>`;
    case 'clock': { const mx = Math.max(1, ...s.hours); return `<div class="wrc wrclock"><p class="wrkick wrup">When you listen</p><div class="wrdial" aria-hidden="true"><i class="wrdialr"></i>${s.hours.map((v, h) => `<span class="wrhs" style="--a:${h * 15}deg"><i class="wrht${h % 6 ? '' : ' big'}"></i><i class="wrhb" style="--i:${h};--h:${Math.max(.05, v / mx).toFixed(3)}"></i></span>`).join('')}
        ${[['12 AM', 'top'], ['6 AM', 'right'], ['12 PM', 'bottom'], ['6 PM', 'left']].map(([t, c]) => `<em class="wrhl ${c}">${t}</em>`).join('')}<span class="wrneedle" style="--to:${s.bh * 15}deg"><i></i></span><span class="wrdialt"><b>${s.dn.solar}%</b><small>daytime</small></span></div>
      ${letters(s.dn.name, 'wrmid')}<p class="wrsub wrup" style="--i:16">${esc(s.dn.text)} Busiest hour: <b>${esc(s.busiest)}</b>.</p></div>`; }
    case 'days': { const mx = Math.max(1, ...s.dots); return `<div class="wrc wrdays"><p class="wrkick wrup">Your days</p><div class="wrbignum">${odo(s.active)}</div><p class="wrbigw wrup" style="--i:8">${s.span ? `of ${s.span} days with music` : 'days with music'}</p>
      ${s.dots.length ? `<div class="wrdots${s.dots.length > 62 ? ' many' : ''}">${s.dots.map((v, i) => `<i style="--i:${i};--a:${v ? (0.35 + 0.65 * v / mx).toFixed(2) : 0}"${v ? ' class="on"' : ''}></i>`).join('')}</div>` : ''}
      ${s.best ? `<p class="wrsub wrup" style="--i:14">Biggest day: <b>${esc(dayName(s.best.t))}</b> · ${esc(s.best.dur)}</p>` : ''}${s.weekday ? `<p class="wrsub wrup" style="--i:17">Your music day: <b>${s.weekday}</b>${s.streak && s.streak.best > 1 ? ` · best streak ${s.streak.best} days` : ''}</p>` : ''}</div>`; }
    case 'obsession': return `<div class="wrc wrobs"><p class="wrkick wrup">Your obsession</p><div class="wrloop">${art(s.cov, 'wrbigart', 0, true)}<svg viewBox="0 0 100 100" aria-hidden="true"><circle r="47" cx="50" cy="50"/></svg></div><p class="wrsub wrup" style="--i:6">On ${esc(dayName(s.t))} you played</p>${letters(s.name, 'wrtitle', 20)}<p class="wrbigw wrup" style="--i:16">${cnt(s.plays, 1400)} ${pl(s.plays, 'time')}</p></div>`;
    case 'discover': return `<div class="wrc wrfinds"><div class="wrburst">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div><p class="wrkick wrup">New to you</p><div class="wrnum">${odo(s.songs)}</div><p class="wrbigw wrup" style="--i:8">new songs</p><p class="wrsub wrup" style="--i:11">and ${cnt(s.artists, 1200)} ${pl(s.artists, 'new artist')}</p>${s.first ? `<div class="wrnew wrup" style="--i:14">${art(s.first.cov, 'wrrowart')}<span class="wrrowt"><b>${s.first.name}</b><small>Your favourite find · ${s.first.artists}</small></span></div>` : ''}</div>`;
    case 'persona': return `<div class="wrc wrpersona"><p class="wrkick wrup">Your listening personality</p><div class="wrcard3d"><div class="wrcardin"><div class="wrcardf"><span>?</span></div><div class="wrcardb"><b>${esc(s.name)}</b><small>${esc(s.text)}</small></div></div></div></div>`;
    case 'summary': return `<div class="wrc wrsum"><div class="wrsumcard"><div class="wrshine"></div><p class="wrsumh">Liquid Stats Wrapped<span>${esc(s.label)}</span></p><div class="wrsumtop">${art(s.cov, 'wrsumart', 0, true)}<div><small>Minutes listened</small><b class="wrsummin">${cnt(s.mins, 300)}</b>${s.genre ? `<small>Top genre</small><b>${s.genre}</b>` : ''}</div></div>
      <div class="wrsumcols"><div><small>Top songs</small>${s.top5.map((e, i) => `<p style="--i:${i}"><em>${i + 1}</em><span>${e.name}</span></p>`).join('')}</div><div><small>Top artists</small>${s.art5.map((e, i) => `<p style="--i:${i + 1}"><em>${i + 1}</em><span>${e.name}</span></p>`).join('')}</div></div>${s.persona ? `<p class="wrsumfoot">${esc(s.persona)}</p>` : ''}</div>
      <div class="wrsumbtns"><button class="wrbtn" data-wr="replay">Play again</button><button class="wrbtn main" data-wr="close">Done</button></div></div>`;
  }
  return '';
}

/**
 * v388 (owner: "with my own pictures / GIFs it blinks everywhere in Wrapped"): every picture of the story is read ONCE before it starts.
 * A still picture (a phone photo can be 4000 px) is made small (720 px) and kept decoded, so a slide never waits for it (that wait was the blink);
 * a GIF keeps its own file (it keeps moving) but is decoded up front and held in memory. Each picture also gets a tiny copy (48 px) for the soft art
 * behind a slide and for its colour, and a GIF a still copy for the moving wall of covers (dozens of moving GIFs at once would stutter).
 * Pictures that can not be read in time stay as they are. Returns { keep, made } (cleared by the player when it closes).
 */
export async function prepareArt(M, { maxMs = 4000, big = 720 } = {}) {
  const objs = [], keep = [], made = [];
  const visit = o => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach(visit); return; } if (typeof o.url === 'string' && 'g' in o) { objs.push(o); return; } Object.values(o).forEach(visit); };
  visit(M && M.slides);
  const byUrl = new Map(); for (const c of objs) if (c.url) { if (!byUrl.has(c.url)) byUrl.set(c.url, []); byUrl.get(c.url).push(c); }
  if (!byUrl.size || typeof document === 'undefined' || typeof createImageBitmap !== 'function') return { keep, made };
  const canvasOf = (bm, max) => { const k = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bm.width * k)); c.height = Math.max(1, Math.round(bm.height * k)); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); return c; };
  const blobUrl = c => new Promise(res => { try { c.toBlob(b => { if (!b) return res(''); const u = URL.createObjectURL(b); made.push(u); res(u); }, 'image/webp', .9); } catch { res(''); } });
  const one = async (url, list) => {
    const b = await (await fetch(url)).blob(), h = new Uint8Array(await b.slice(0, 4).arrayBuffer());
    const gif = /gif/i.test(b.type) || (h[0] === 0x47 && h[1] === 0x49 && h[2] === 0x46);
    const bm = await createImageBitmap(b), th = canvasOf(bm, 48);
    // the soft art behind a slide: blurred ONCE here (a canvas filter), never by the screen while it moves
    const sc = document.createElement('canvas'); sc.width = sc.height = 200; const sx = sc.getContext('2d'); try { sx.filter = 'blur(9px) saturate(1.3)'; } catch { }
    const k0 = Math.max(240 / bm.width, 240 / bm.height); sx.drawImage(bm, (200 - bm.width * k0) / 2, (200 - bm.height * k0) / 2, bm.width * k0, bm.height * k0);
    const thumb = sc.toDataURL('image/jpeg', .85);
    let tint = null; try { const d = th.getContext('2d').getImageData(0, 0, th.width, th.height).data; let r = 0, g = 0, bl = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]), w = (1 + sat / 32) * (d[i + 3] / 255); r += d[i] * w; g += d[i + 1] * w; bl += d[i + 2] * w; n += w; } if (n) tint = [r / n, g / n, bl / n].map(Math.round); } catch { }
    let use = url, still = '';
    if (gif) { still = await blobUrl(canvasOf(bm, 480)); const im = new Image(); im.decoding = 'async'; im.src = url; try { await im.decode(); } catch { } keep.push(im); }
    else { const u = await blobUrl(canvasOf(bm, big)); if (u) { use = u; const im = new Image(); im.src = u; try { await im.decode(); } catch { } keep.push(im); } }
    try { bm.close(); } catch { }
    for (const c of list) { c.url = use; c.thumb = thumb; c.thumbCv = sc; c.gif = gif; if (still) c.still = still; if (tint) c.tint = tint; }
  };
  const jobs = [...byUrl.entries()]; let next = 0;
  const worker = async () => { while (next < jobs.length) { const [u, l] = jobs[next++]; try { await one(u, l); } catch { } } };
  await Promise.race([Promise.all([worker(), worker(), worker(), worker()]), new Promise(r => setTimeout(r, maxMs))]);
  return { keep, made };
}

/** Average colour of a picture (for the blobs behind a cover), null when it can not be read. */
function avgColor(url) {
  return new Promise(res => {
    if (!url) return res(null);
    const im = new Image(); im.crossOrigin = 'anonymous'; let done = false; const fin = v => { if (!done) { done = true; res(v); } };
    im.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const s = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); const w = 1 + s / 32; r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w; } fin(n ? [r / n, g / n, b / n].map(Math.round) : null); } catch { fin(null); } };
    im.onerror = () => fin(null); setTimeout(() => fin(null), 1500); im.src = url;
  });
}
const hex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
const boost = ([r, g, b], k) => { const m = (r + g + b) / 3; return [r, g, b].map(v => Math.round(m + (v - m) * 1.6 + k)); };

/**
 * Plays the story full screen in `host` (an element). opts: { reduced (bool), onClose(), bottom (px kept free for the glass bar) }.
 * Returns { close(), next(), prev(), pause(on), state }.
 */
export function playWrapped(host, M, opts = {}) {
  const st = { i: -1, t: 0, paused: false, hold: false, raf: 0, last: 0, closed: false, quiz: null };
  const root = document.createElement('div'); root.id = 'wrapstage'; root.className = 'wr'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Liquid Stats Wrapped');
  const ins = opts.inset || {}; if (ins.bottom) root.style.bottom = ins.bottom + 'px'; if (ins.left) { root.style.left = ins.left + 'px'; root.style.borderRadius = '0 28px 28px 0'; }   // the glass bar stays visible beside / under the story
  const bgL = ['b1', 'b2', 'b3', 'b4'].map(b => `<canvas class="${b}" width="96" height="96"></canvas>`).join('');
  root.innerHTML = `<div class="wrbg on" aria-hidden="true">${bgL}</div><div class="wrbg" aria-hidden="true">${bgL}</div><div class="wrgrain" aria-hidden="true"></div>
    <div class="wrbars">${M.slides.map(() => '<i><b></b></i>').join('')}</div>
    <button class="wrx" data-wr="close" aria-label="Close Wrapped">✕</button><button class="wrpause" data-wr="pause" aria-label="Pause">❚❚</button>
    <div class="wrslides"></div><div class="wrtap l" data-wr="prev" aria-hidden="true"></div><div class="wrtap r" data-wr="next" aria-hidden="true"></div>`;
  host.appendChild(root); document.documentElement.classList.add('wr-on');   // the page behind is hidden while the story plays (only the glass bar shows)
  const slidesEl = root.querySelector('.wrslides'), bars = [...root.querySelectorAll('.wrbars > i > b')];
  const tints = new Map();
  const palette = i => { const s = M.slides[i] || {}, p = PALETTES[i % PALETTES.length], c = s.cov || (s.k === 'summary' ? s.cov : null), t = c && c.url ? tints.get(c.url) : null;
    return t ? [hex(boost(t, 10)), p[1], hex(boost(t, -30)), p[3]] : p; };
  // read the cover colours early (the top song / album / artist slides take their colours from the art, like Replay's reels)
  M.slides.forEach(s => { const c = s.cov; if (c && c.url && c.tint) tints.set(c.url, c.tint); else if (c && c.url && !tints.has(c.url)) { tints.set(c.url, null); avgColor(c.url).then(v => { if (v) tints.set(c.url, v); }); } });
  /* v387 (owner: "the animations get stuck"): colours are never animated (that repaints the whole screen every frame on a phone). The next colours are put on the
     hidden background layer and the two layers cross-fade (opacity only, done by the GPU). */
  let bgOn = 0;
  const setColors = i => { const p = palette(i), L = root.querySelectorAll('.wrbg'), nx = L[1 - bgOn];
    if (nx) { nx.querySelectorAll('canvas').forEach(cv => paintSoft(cv, BLOBS[cv.className](p))); nx.style.setProperty('--c1', p[0]); nx.style.setProperty('--c2', p[1]); nx.style.setProperty('--c3', p[2]); nx.style.setProperty('--ca', p[3]); L[bgOn].classList.remove('on'); nx.classList.add('on'); bgOn = 1 - bgOn; }
    root.style.setProperty('--c1', p[0]); root.style.setProperty('--c2', p[1]); root.style.setProperty('--c3', p[2]); root.style.setProperty('--ca', p[3]); root.dataset.k = (M.slides[i] || {}).k || ''; };
  const ease = x => 1 - Math.pow(2, -10 * x);
  function counters(el) {
    el.querySelectorAll('.wrcnt').forEach(c => { const n = +c.dataset.n || 0, delay = +c.dataset.delay || 0, dur = 1100, t0 = performance.now() + (opts.reduced ? 0 : delay);
      const step = now => { if (st.closed || !c.isConnected) return; const x = Math.max(0, Math.min(1, (now - t0) / (opts.reduced ? 1 : dur))); c.textContent = Math.round(n * ease(x)).toLocaleString(); if (x < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step); });
  }
  /* v389 (owner: "names are cut off"): names wrap now, so a slide with very long names can be taller than the screen: it is scaled down to fit (never cut). */
  function fitSlide(sec) {
    const c = sec.querySelector('.wrc'); if (!c) return;
    const cs = getComputedStyle(sec), avail = sec.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), h = c.scrollHeight;
    if (h > avail && avail > 0) { const k = Math.max(.5, avail / h); c.style.transform = `scale(${k.toFixed(3)})`; c.style.transformOrigin = '50% 50%'; }
  }
  /* v394: the phone turned during the story: the slide on screen is fitted again to the new shape (upright <-> sideways) */
  let fitT = 0; const onResize = () => { clearTimeout(fitT); fitT = setTimeout(() => { const sec = slidesEl.querySelector('.ws.in'), c = sec && sec.querySelector('.wrc'); if (!c) return; c.style.transform = ''; fitSlide(sec); }, 150); };
  window.addEventListener('resize', onResize);
  function confetti(el, good = true) {
    const box = document.createElement('div'); box.className = 'wrconf'; box.setAttribute('aria-hidden', 'true');
    const cols = good ? ['#fa243c', '#ffd60a', '#1ed760', '#00c2ff', '#ff2fa0', '#fff'] : ['#888', '#555'];
    box.innerHTML = Array.from({ length: good ? 46 : 10 }, (_, i) => `<i style="--x:${Math.round(Math.random() * 100)}%;--dx:${Math.round((Math.random() - .5) * 260)}px;--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${Math.round(Math.random() * 400)}ms;--c:${cols[i % cols.length]};--s:${6 + Math.round(Math.random() * 8)}px"></i>`).join('');
    el.appendChild(box); setTimeout(() => box.remove(), 2600);
  }
  /* v390: the drop and the art behind a slide are painted into their tiny canvases; the drop is taken away once it has opened (no layer left behind) */
  function paintSlide(sec, s, i) {
    const p = palette(i), sp = sec.querySelector('.wrsplash'); paintSoft(sp, [[0, rgba(p[3], .7)], [.55, rgba(p[0], .45)], [1, rgba(p[0], 0)]]);
    if (sp) setTimeout(() => sp.remove(), opts.reduced ? 0 : 1300);
    const kb = sec.querySelector('.wrkbart'), c = s.cov; if (!kb || !c) return;
    const x = kb.getContext && kb.getContext('2d'); if (!x) return;
    const draw = im => { try { const k = Math.max(64 / (im.width || 64), 64 / (im.height || 64)), w = (im.width || 64) * k, h = (im.height || 64) * k; x.drawImage(im, (64 - w) / 2, (64 - h) / 2, w, h); } catch { } };
    if (c.thumbCv) draw(c.thumbCv);
    else if (c.url) { const im = new Image(); im.decoding = 'async'; im.onload = () => { if (sec.isConnected) draw(im); }; im.src = c.thumb || c.url; }
  }
  function show(i, dir = 1) {
    if (i < 0) i = 0; if (i >= M.slides.length) { close(); return; }
    const old = slidesEl.querySelector('.ws.in'); st.i = i; st.t = 0; st.quiz = null;
    const s = M.slides[i], sec = document.createElement('section'); sec.className = 'ws'; sec.dataset.k = s.k; sec.style.setProperty('--tx', dir > 0 ? '82%' : '18%');
    const kb = s.cov && ['topsong', 'topartist', 'topalbum', 'obsession'].includes(s.k) ? `<div class="wrkb" aria-hidden="true"><canvas class="wrkbart" width="64" height="64"></canvas></div>` : '';   // v390: the art behind, a 64 px canvas stretched (soft, tiny)   // v388: the tiny copy   // Replay: the art woven into the reel, slowly zooming
    sec.innerHTML = kb + `<canvas class="wrsplash" width="96" height="96" aria-hidden="true"></canvas><div class="wrdrips" aria-hidden="true"><i></i><i></i><i></i></div>` + slideHtml(s, M); setColors(i);
    if (old) { old.classList.remove('in'); old.classList.add('out'); setTimeout(() => old.remove(), 700); }
    paintSlide(sec, s, i);
    slidesEl.appendChild(sec); void sec.offsetWidth; sec.classList.add('in'); counters(sec);
    fitSlide(sec);   // v389: a slide with very long names never runs off the screen
    bars.forEach((b, k) => { b.style.transform = `scaleX(${k < i ? 1 : 0})`; });
    if (s.k === 'quiz') st.quiz = { answered: false };
    if (s.k === 'persona') setTimeout(() => { if (sec.isConnected) sec.classList.add('flip'); }, opts.reduced ? 0 : 1400);
    if (s.k === 'discover' || s.k === 'summary') setTimeout(() => { if (sec.isConnected) confetti(sec); }, opts.reduced ? 0 : 900);
    root.dataset.i = String(i);
  }
  function guess(id) {
    const s = M.slides[st.i]; if (!s || s.k !== 'quiz' || !st.quiz || st.quiz.answered) return;
    st.quiz.answered = true; const sec = slidesEl.querySelector('.ws.in'); if (!sec) return; const right = id === s.answer;
    sec.querySelectorAll('.wrq').forEach(b => { b.disabled = true; b.classList.add(b.dataset.id === s.answer ? 'right' : b.dataset.id === id ? 'wrong' : 'dim'); });
    const r = sec.querySelector('.wrqres'); if (r) r.innerHTML = id == null ? 'Here it is: your #1 song' : right ? '<b>You got it!</b> That was your #1 song' : 'Not quite. <b>This</b> was your #1 song';
    if (right || id == null) confetti(sec, true);
    st.t = Math.max(st.t, s.ms - 3200);   // a few seconds to see the answer, then on
  }
  function tick(now) {
    if (st.closed) return;
    const dt = st.last ? Math.min(100, now - st.last) : 0; st.last = now;
    const s = M.slides[st.i];
    if (s && !st.paused && !st.hold) {
      st.t += dt;
      if (s.k === 'quiz' && st.quiz && !st.quiz.answered && st.t >= 6200) guess(null);   // no guess: show the answer
      if (s.k === 'quiz' && st.quiz && !st.quiz.answered) st.t = Math.min(st.t, s.ms - 3300);
      const b = bars[st.i]; if (b) b.style.transform = `scaleX(${Math.min(1, st.t / s.ms)})`;
      if (st.t >= s.ms && s.k !== 'summary') show(st.i + 1);
    }
    st.raf = requestAnimationFrame(tick);
  }
  function pause(on) { st.paused = on; root.classList.toggle('paused', on); const b = root.querySelector('.wrpause'); if (b) { b.textContent = on ? '▶' : '❚❚'; b.setAttribute('aria-label', on ? 'Play' : 'Pause'); } }
  function close() { if (st.closed) return; st.closed = true; if (opts.art) setTimeout(() => { (opts.art.made || []).forEach(u => { try { URL.revokeObjectURL(u); } catch { } }); opts.art.keep.length = 0; }, 800); cancelAnimationFrame(st.raf); clearTimeout(fitT); window.removeEventListener('resize', onResize); root.classList.add('bye'); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', vis); setTimeout(() => { root.remove(); if (!document.getElementById('wrapstage')) document.documentElement.classList.remove('wr-on'); }, opts.reduced ? 0 : 420); if (opts.onClose) opts.onClose(); }
  ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend'].forEach(ev => root.addEventListener(ev, e => e.stopPropagation()));   // the app's own swipe gestures do not see the story's taps
  let downAt = 0, holdT = 0, moved = false, y0 = 0;
  /* v388 (owner: "tapping right / left does not move to the next one"): a tap is told from a hold by the times of the touch itself (e.timeStamp), not by when the
     code got to run, so a busy moment never turns a tap into a hold; a hold starts after 350 ms. */
  const HOLD = 350;
  root.addEventListener('pointerdown', e => { if (e.target.closest('button:not(:disabled)')) return; downAt = e.timeStamp || performance.now(); moved = false; y0 = e.clientY; clearTimeout(holdT); holdT = setTimeout(() => { if (downAt) { st.hold = true; root.classList.add('holding'); } }, HOLD); });
  root.addEventListener('pointermove', e => { if (downAt && e.clientY - y0 > 90) moved = true; });
  const up = e => { if (!downAt) return; clearTimeout(holdT); const long = (e.timeStamp || performance.now()) - downAt >= HOLD; downAt = 0; const wasHold = st.hold; st.hold = false; root.classList.remove('holding'); if (moved) { close(); return; } if (long && wasHold) return;
    const zone = e.target.closest && e.target.closest('[data-wr]'); const w = root.getBoundingClientRect(); const left = e.clientX - w.left < w.width * .3;
    if (!zone || zone.classList.contains('wrtap') || zone === root || zone.disabled) {   // an answered quiz cover is a tap like anywhere else
      if (left) show(st.i - 1, -1); else show(st.i + 1, 1); } };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', () => { clearTimeout(holdT); downAt = 0; st.hold = false; root.classList.remove('holding'); });
  root.addEventListener('click', e => { const b = e.target.closest('button[data-wr]'); if (!b) return; e.stopPropagation(); const a = b.dataset.wr;
    if (a === 'close') close(); else if (a === 'pause') pause(!st.paused); else if (a === 'replay') { pause(false); show(0, -1); } else if (a === 'guess') guess(b.dataset.id); });
  const onKey = e => { if (e.key === 'ArrowRight') show(st.i + 1, 1); else if (e.key === 'ArrowLeft') show(st.i - 1, -1); else if (e.key === ' ') { e.preventDefault(); pause(!st.paused); } };
  document.addEventListener('keydown', onKey);
  const vis = () => { if (document.hidden && !st.paused) pause(true); }; document.addEventListener('visibilitychange', vis);
  show(0); st.raf = requestAnimationFrame(tick);
  return { close, next: () => show(st.i + 1, 1), prev: () => show(st.i - 1, -1), pause, state: st, el: root };
}
