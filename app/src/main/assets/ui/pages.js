// Liquid Stats: the statistics pages (Home, Top, Insights, History, and the page of one song / artist / album / genre / app).
// Every number comes from your real plays (data.js / deep.js / xp.js); nothing is guessed. Names are escaped here, at the moment they go into the page.
import { DB, info, visible, stats, range, shift, periodLabel, streak, seenBefore, allRanks, nameOf, genreOf, mk, metaKeyArtist, artistArtKey, artKey,
  fmtTime, fmtMin, pct, plural, ago, DAY, MIN, FULL, PARTIAL, SKIP, F_LOOP, F_CAPPED, F_RECOVERED, F_IMPORTED, F_PC, esc } from './data.js';
import { detail, forgotten, onRepeat, weekPulse, sessionStats, heat, milestones, tempoOf } from './deep.js';
import { progress } from './xp.js';
import { personality, dayNight, discoveries, pctChange, dayKey, rank } from './io/listenstats.js';
import { U, K, act, tile, card, head, note, tx, top, coverHtml, artistCover, playArt, appIcon, appName, bars, ring, hourLabel, timeOf, dateOf, gradOf, MOCK } from './ui.js';

export const PER = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All']];
const ws = () => U.S.weekStart | 0;
const curRange = () => range(U.period, U.ref, ws());
const prevRange = () => U.period === 'all' ? null : range(U.period, shift(U.period, U.ref, -1), ws());
const isNow = () => U.period === 'all' || range(U.period, U.ref, ws()).from === range(U.period, Date.now(), ws()).from;

// ===================================================== lists of one period =====================================================
const lower = (a, t) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].s < t) lo = m + 1; else hi = m; } return lo; };
export function playsIn(from, to) { const a = visible(); return a.slice(lower(a, from), lower(a, to)); }
const topCache = new Map();
/** the top songs / artists / albums / genres / apps of [from, to): { songs: [{ id, kind, name, sub, art, plays, ms, last }], … } */
export function tops(from, to) {
  const ck = DB.ver + ':' + from + ':' + to; if (topCache.has(ck)) return topCache.get(ck);
  if (topCache.size > 40) topCache.clear();
  const m = { songs: new Map(), artists: new Map(), albums: new Map(), genres: new Map(), apps: new Map() };
  const bump = (map, id, init, p) => { let e = map.get(id); if (!e) map.set(id, e = { id, plays: 0, ms: 0, last: 0, ...init() }); e.plays += p.q ? 1 : 0; e.ms += p.ms; e.last = Math.max(e.last, p.s); return e; };
  for (const p of playsIn(from, to)) {
    const i = info(p);
    bump(m.songs, i.song, () => ({ kind: 'song', name: i.title, sub: i.artistNames.join(', '), art: playArt(p) }), p);
    i.artists.forEach((a, j) => bump(m.artists, a, () => ({ kind: 'artist', name: i.artistNames[j], sub: '', art: artistArtKey(i.artistNames[j]), fb: playArt(p), round: true, songs: new Set() }), p).songs.add(i.song));
    if (i.album) bump(m.albums, i.album, () => ({ kind: 'album', name: i.albumName, sub: i.artistNames[0], art: playArt(p) }), p);
    const g = genreOf(p); if (g) bump(m.genres, g, () => ({ kind: 'genre', name: g, sub: '', art: '', artists: new Set() }), p).artists.add(i.artistNames[0]);
    const src = p.src || p.dev || 'import'; bump(m.apps, src, () => ({ kind: 'app', name: appName(src), sub: '', app: true }), p);
  }
  const out = {};
  for (const k of Object.keys(m)) out[k] = [...m[k].values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms || b.last - a.last);
  out.artists.forEach(a => { a.sub = plural(a.songs.size, 'song'); });
  out.genres.forEach(g => { g.sub = [...g.artists].slice(0, 3).join(', '); });
  topCache.set(ck, out); return out;
}
const sortBy = (list, how) => how === 'time' ? [...list].sort((a, b) => b.ms - a.ms || b.plays - a.plays) : list;

// ===================================================== pieces =====================================================
const loading = () => `<div class="empty">${IC.chart}<p>Reading your history…</p></div>`;
const emptyBox = (t, s) => `<div class="empty">${IC.music}<p><b>${esc(t)}</b><br>${s || ''}</p></div>`;
export function periodBar() {
  const r = curRange(), canNext = !isNow();
  return `<div class="pbar"><div class="seg" data-pseg="1">${PER.map(([k, l]) => `<button class="${U.period === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  ${U.period === 'all' ? `<div class="pnav"><span></span><b>All time</b><span></span></div>` : `<div class="pnav"><button data-act="pprev" aria-label="Before">${IC.left}</button><b>${esc(periodLabel(U.period, U.ref, ws()))}</b><button data-act="pnext" aria-label="After"${canNext ? '' : ' disabled'}>${IC.right}</button></div>`}`;
}
const chg = (cur, prev) => { if (prev == null) return ''; const c = pctChange(cur, prev); if (c == null) return cur > 0 ? `<span class="up">new</span>` : ''; return `<span class="${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '▲' : '▼'} ${Math.abs(c)}%</span>`; };
const stat = (label, val, sub, color, wide) => `<div class="stat${wide ? ' wide' : ''}" style="--g:${color}"><small>${esc(label)}</small><b>${val}</b><span>${sub || '&nbsp;'}</span></div>`;
const coverEl = e => e.app ? appIcon(e.id, e.name) : e.kind === 'genre' ? `<em class="ini" style="background:${gradOf(e.name)}">${IC.disc}</em>` : coverHtml(e.art, e.name, e.fb);
export const goAttr = e => `data-open="${e.kind}" data-key="${esc(e.id)}"`;
const railItem = (e, n) => `<button class="cov${e.round ? ' round' : ''}" ${goAttr(e)}><span class="im">${coverEl(e)}<span class="n">${n}</span></span><b>${esc(e.name)}</b><span>${e.sub ? esc(e.sub) + ' · ' : ''}${plural(e.plays, 'play')}</span></button>`;
const rail = (title, list, kind) => list.length ? `<div class="secthead"><h3>${esc(title)}</h3><button data-act="seeAll" data-arg="${kind}">See all</button></div><div class="rail">${list.slice(0, 12).map((e, i) => railItem(e, i + 1)).join('')}</div>` : '';
const box = (title, body, right) => `<div class="box"><h4>${title}${right ? `<em style="margin-left:auto">${right}</em>` : ''}</h4>${body}</div>`;
const shareBtn = kind => `<button class="pill" data-act="share" data-arg="${kind}" style="margin-top:12px">${IC.share} Share card</button>`;

/** the 24-hour circle (Tempo's circadian rhythm): one petal per hour, longer = more music */
export function clockSvg(hours, color1 = '#64D2FF', color2 = '#FF6FA8') {
  const mx = Math.max(1, ...hours), cx = 110, cy = 110, r0 = 34, r1 = 100;
  let s = `<svg class="clockc" viewBox="0 0 220 220"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color1}"/><stop offset="1" stop-color="${color2}"/></linearGradient></defs><circle cx="110" cy="110" r="${r1}" fill="none" stroke="rgba(255,255,255,.07)"/><circle cx="110" cy="110" r="${r0 - 4}" fill="rgba(255,255,255,.04)"/>`;
  hours.forEach((v, h) => {
    const a0 = (h / 24) * Math.PI * 2 - Math.PI / 2 + 0.035, a1 = ((h + 1) / 24) * Math.PI * 2 - Math.PI / 2 - 0.035, rr = r0 + (r1 - r0) * Math.max(0.04, v / mx);
    const p = (a, r) => `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
    s += `<path d="M${p(a0, r0)} L${p(a0, rr)} A${rr},${rr} 0 0 1 ${p(a1, rr)} L${p(a1, r0)} A${r0},${r0} 0 0 0 ${p(a0, r0)}Z" fill="url(#cg)" opacity="${(0.35 + 0.65 * v / mx).toFixed(2)}"/>`;
  });
  [[0, '12a'], [6, '6a'], [12, '12p'], [18, '6p']].forEach(([h, l]) => { const a = (h / 24) * Math.PI * 2 - Math.PI / 2; s += `<text x="${(cx + Math.cos(a) * 20).toFixed(1)}" y="${(cy + Math.sin(a) * 20 + 3).toFixed(1)}" font-size="8" fill="rgba(255,255,255,.55)" text-anchor="middle">${U.S.hour24 ? String(h).padStart(2, '0') : l}</text>`; });
  return s + '</svg>';
}
/** activity of the period: hours of a day, days of a week / month, months of a year, years (or months) of all time */
export function activity(from, to, period, list = null) {
  const ps = list || playsIn(from, to), out = [];
  if (period === 'day') { const h = new Array(24).fill(0); ps.forEach(p => { h[new Date(p.s).getHours()] += p.ms; }); h.forEach((v, i) => out.push({ v, label: i % 6 === 0 ? hourLabel(i).replace(':00', '') : '' })); }
  else if (period === 'week' || period === 'month') {
    const days = Math.round((to - from) / DAY), b = new Array(days).fill(0); ps.forEach(p => { const i = Math.floor((p.s - from) / DAY); if (i >= 0 && i < days) b[i] += p.ms; });
    b.forEach((v, i) => { const d = new Date(from + i * DAY + 3600e3); out.push({ v, label: period === 'week' ? d.toLocaleDateString(undefined, { weekday: 'narrow' }) : (i % 5 === 0 ? String(d.getDate()) : '') }); });
  } else if (period === 'year') { const b = new Array(12).fill(0); ps.forEach(p => { b[new Date(p.s).getMonth()] += p.ms; }); b.forEach((v, i) => out.push({ v, label: new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'narrow' }) })); }
  else {
    if (!ps.length) return out;
    const y0 = new Date(ps[0].s).getFullYear(), y1 = new Date(ps[ps.length - 1].s).getFullYear();
    if (y1 - y0 >= 2) { const b = new Array(y1 - y0 + 1).fill(0); ps.forEach(p => { b[new Date(p.s).getFullYear() - y0] += p.ms; }); b.forEach((v, i) => out.push({ v, label: String(y0 + i).slice(2) })); }
    else { const m0 = y0 * 12 + new Date(ps[0].s).getMonth(), m1 = y1 * 12 + new Date(ps[ps.length - 1].s).getMonth(), b = new Array(m1 - m0 + 1).fill(0); ps.forEach(p => { const d = new Date(p.s); b[d.getFullYear() * 12 + d.getMonth() - m0] += p.ms; }); b.forEach((v, i) => out.push({ v, label: i % 3 === 0 ? new Date(Math.floor((m0 + i) / 12), (m0 + i) % 12, 1).toLocaleDateString(undefined, { month: 'short' }) : '' })); }
  }
  const mx = Math.max(...out.map(b => b.v)); out.forEach(b => { b.peak = b.v === mx && mx > 0; b.v = b.v / MIN; });
  return out;
}
/** how you listened: full / partial / skips, as a bar + legend */
const brk = (f, p, s) => { const t = Math.max(1, f + p + s); return `<div class="brk"><i class="f" style="width:${f / t * 100}%"></i><i class="p" style="width:${p / t * 100}%"></i><i class="s" style="width:${s / t * 100}%"></i></div>
  <div class="leg"><span style="--d:#30D158">Full ${pct(f, t)}%</span><span style="--d:#FF9F0A">Partial ${pct(p, t)}%</span><span style="--d:#FF453A">Skipped ${pct(s, t)}%</span></div>`; };
/** the calendar of one year (days coloured by minutes) */
export function heatHtml(days, year) {
  const start = new Date(year, 0, 1), pad = (start.getDay() - ws() + 7) % 7, vals = [...days.values()].filter(v => v > 0).sort((a, b) => a - b);
  const q = f => vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * f))] : 1;
  const t1 = q(.25), t2 = q(.5), t3 = q(.8); let s = '';
  for (let i = 0; i < pad; i++) s += '<i style="visibility:hidden"></i>';
  for (let d = new Date(start); d.getFullYear() === year; d.setDate(d.getDate() + 1)) { const v = days.get(dayKey(d.getTime())) || 0; s += `<i class="${!v ? '' : v >= t3 ? 'l4' : v >= t2 ? 'l3' : v >= t1 ? 'l2' : 'l1'}" title="${dateOf(d.getTime(), true)}"></i>`; }
  return `<div class="heat">${s}</div>`;
}

// ===================================================== XP (cached per data version and day) =====================================================
let xpC = null, xpK = '';
export function xpNow() { const k = DB.ver + ':' + dayKey(Date.now()); if (xpK !== k) { xpC = progress(Date.now()); xpK = k; } return xpC; }
function xpCard(X) {
  const c = X.challenge;
  return `<div class="xp"><div class="row1"><span class="lv">${X.level}</span><span style="flex:1"><b>${esc(X.title)}</b><span>${X.xp.toLocaleString()} XP · ${X.next.toLocaleString()} XP to level ${X.level + 1}</span></span><button class="gbtn" data-go="levels">${IC.trophy}</button></div><div class="bar"><i style="width:${X.pct}%"></i></div></div>
  <div class="chal${c.done ? ' done' : ''}">${ring(c.pct, c.done ? '#30D158' : '#FF9F0A')}<span><b>${c.done ? 'Challenge done! +50 XP' : 'Today’s challenge'}</b><span>${esc(c.text)} · ${Math.min(c.val, c.target)} / ${c.target} ${esc(c.unit)}</span></span></div>`;
}

// ===================================================== now playing =====================================================
/** the Now card, updated in place every second: only the progress moves; the cover is drawn again only when the song changes (it used to blink to its letter every second) */
export function paintNow(b) {
  const list = (U.now || []).filter(n => n.t);
  const sig = list.map(n => [artKey(n.a, n.al, n.t), n.t, n.a, n.al, n.pkg, n.tracked, n.playing, n.loops, n.muted].join('|')).join('§') + (list.length ? '' : '§T' + JSON.stringify(U.tracker || null));
  if (b.dataset.sig === sig && (b.children.length === list.length || !list.length)) {
    list.forEach((n, i) => { const bar = b.children[i].querySelector('.pg i'); if (bar) bar.style.width = (n.dur > 0 && n.pos >= 0 ? Math.min(100, n.pos / n.dur * 100) : 0).toFixed(1) + '%'; });
    return;
  }
  b.dataset.sig = sig; b.innerHTML = nowHtml();
}
/** an artist's name from their picture key (for the list of your artist pictures) */
export function artistOfKey(k) { const r = range('all', Date.now(), 1), T = tops(r.from, r.to); const a = T.artists.find(x => x.art === k); return a ? a.name : ''; }
/** nothing playing: the tracker itself, so you can see it is on and which music apps it follows (phone only) */
function trackerHtml() {
  const T = U.tracker; if (!T || U.ST.dev === 'pc') return '';
  const pl = (T.players || []), on = T.on;
  const doors = [T.access ? 'Accessibility ✓' : 'Accessibility off', T.listener ? 'Notification access ✓' : 'Notification access off'].join(' · ');
  const apps = pl.length ? pl.map(p => `${esc(p.name)}${p.playing ? ' (playing)' : ''}${p.tracked ? '' : ' (not counted: More › Apps)'}`).join(', ') : 'no music app open yet';
  return `<div class="now trk${on ? '' : ' off'}"><div class="in"><span class="tx"><small><i></i>${on ? 'Tracker on · waiting for music' : 'Tracker off'}</small><b>${on ? (pl.length ? 'Following ' + esc(pl.map(p => p.name).join(', ')) : 'Play a song in any music app') : 'Turn on Accessibility to start counting'}</b><span>${doors}</span><span class="tip" style="display:block;margin-top:4px">${on ? 'Music apps seen: ' + apps : ''}</span></span>${on ? '' : `<button class="btn small" data-act="open" data-arg="access">Set up</button>`}</div></div>`;
}
export function nowHtml() {
  const list = (U.now || []).filter(n => n.t);
  if (!list.length) return trackerHtml();
  return list.map(n => { const k = artKey(n.a, n.al, n.t), p = n.dur > 0 && n.pos >= 0 ? Math.min(100, n.pos / n.dur * 100) : 0;
    return `<div class="now${n.playing ? '' : ' paused'}"><div class="bgart" style="background-image:url('${esc(MOCK ? window.LNMockArt(k) : (U.ST.base || '') + 'art/' + k)}')"></div><div class="in"><span class="cv">${coverHtml(k, n.t)}</span><span class="tx"><small><i></i>${!n.tracked ? 'Not tracked (this app is off)' : n.playing ? 'Tracking now · ' + esc(appName(n.pkg)) + (n.loops ? ` · loop ${n.loops + 1}` : '') : 'Paused'}${n.muted ? ' · muted' : ''}</small><b>${esc(n.t)}</b><span>${esc(n.a)}${n.al ? ' · ' + esc(n.al) : ''}</span><div class="pg"><i style="width:${p.toFixed(1)}%"></i></div></span>${appIcon(n.pkg, appName(n.pkg))}</div></div>`; }).join('');
}

// ===================================================== HOME =====================================================
export function home() {
  const name = (U.S.name || '').trim(), h = new Date().getHours(), hi = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const photo = U.ST.photo ? `<img src="${(U.ST.base || '') + 'photo.png?v=' + (U.photoV || 0)}" alt="">` : IC.user;
  let s = `<div class="hello"><span class="av">${photo}</span><span><h1>${hi}${name ? ', ' + esc(name) : ''} <span class="grad">♡</span></h1><p>${U.ready ? (() => { const st = streak(), td = stats(range('day').from, range('day').to); return `${fmtTime(td.totalMs)} today · ${st.current ? plural(st.current, 'day') + ' streak 🔥' : 'start a streak today'}`; })() : 'Liquid Stats'}</p></span><button class="gbtn" data-act="wrapped" aria-label="Wrapped">${IC.gift}</button></div>`;
  s += `<div id="nowbox">${nowHtml()}</div>`;
  if (!U.ready) return s + loading();
  if (!DB.plays.length) return s + emptyBox('No music yet', U.ST.listener ? 'Play a song in any music app: it shows up here in a few seconds.' : 'Finish the setup (More › Setup) so Liquid Stats can see what plays.') + `<div class="stack"><button class="btn" data-go="import">${IC.upload} Bring in your old history</button></div>`;
  const r = curRange(), A = stats(r.from, r.to), pr = prevRange(), B = pr ? stats(pr.from, pr.to) : null, T = tops(r.from, r.to);
  s += periodBar();
  s += `<div class="big4">${stat('Minutes', fmtMin(A.totalMs), chg(A.totalMs, B && B.totalMs), K.purple)}${stat('Plays', A.plays.toLocaleString(), chg(A.plays, B && B.plays), K.blue)}${stat('Songs', T.songs.length.toLocaleString(), chg(T.songs.length, B ? tops(pr.from, pr.to).songs.length : null), K.pink)}${stat('Artists', T.artists.length.toLocaleString(), chg(T.artists.length, B ? tops(pr.from, pr.to).artists.length : null), K.orange)}
    ${stat('Listening quality', A.quality + '<small style="display:inline;font-size:1rem"> / 100</small>', `${A.completion}% heard on average · ${plural(A.skips, 'skip')} · ${plural(A.loops, 'loop')}`, K.green, true)}</div>`;
  if (U.S.gami) s += xpCard(xpNow());
  s += rail('Top songs', T.songs, 'songs') + rail('Top artists', T.artists, 'artists') + rail('Top albums', T.albums, 'albums');
  if (T.genres.length) s += `<div class="secthead"><h3>Top genres</h3><button data-act="seeAll" data-arg="genres">See all</button></div><div class="chips">${T.genres.slice(0, 8).map(g => `<button ${goAttr(g)}>${esc(g.name)} · ${fmtMin(g.ms)}m</button>`).join('')}</div>`;
  const act0 = activity(r.from, r.to, U.period);
  if (act0.some(b => b.v > 0)) s += box(`${IC.chart} Listening over time`, bars(act0, '#BF5AF2', '#0A84FF') + `<p class="tip">Minutes per ${U.period === 'day' ? 'hour' : U.period === 'year' ? 'month' : U.period === 'all' ? (act0.length > 30 ? 'month' : 'year') : 'day'}${B ? ` · ${chg(A.totalMs, B.totalMs).replace(/<[^>]+>/g, '') || 'same as'} vs ${esc(periodLabel(U.period, shift(U.period, U.ref, -1), ws()).toLowerCase())}` : ''}</p>`);
  const busiest = A.hours.some(x => x > 0) ? A.hours.indexOf(Math.max(...A.hours)) : -1;
  if (busiest >= 0) s += box(`${IC.clock} Your listening clock`, bars(A.hours.map((v, i) => ({ v: v / MIN, label: i % 6 === 0 ? hourLabel(i).replace(':00', '') : '', peak: i === busiest })), '#64D2FF', '#5E5CE6') + `<p class="tip">Most music around <b>${hourLabel(busiest)}</b></p>`);
  s += box(`${IC.check} How you listened`, brk(A.full, A.partial, A.skips) + `<div class="cols cols3"><div><small>Loops</small><b>${A.loops}</b><span>played again by itself</span></div><div><small>Pauses</small><b>${A.pauses}</b><span>in all</span></div><div><small>Counted</small><b>${A.counted}</b><span>of ${A.full + A.partial + A.skips} starts</span></div></div>`);
  if (T.apps.length) s += box(`${IC.grid} Apps`, T.apps.slice(0, 6).map(a => `<button class="rk" ${goAttr(a)}>${appIcon(a.id, a.name)}<span class="tx"><b>${esc(a.name)}</b><span>${fmtTime(a.ms)}</span></span><span class="rt"><b>${a.plays.toLocaleString()}</b><span>plays</span></span></button>`).join(''));
  s += `<button class="banner wrapban" data-act="wrapped"><span class="tile" style="--t:${K.pink}">${IC.gift}</span><span><b>Your ${esc(U.period === 'all' ? 'all-time' : periodLabel(U.period, U.ref, ws()).toLowerCase())} Wrapped</b><span>An animated story of your music. Tap to play.</span></span></button>`;
  return s;
}

// ===================================================== TOP =====================================================
const KINDS = [['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['apps', 'Apps']];   // v10.1: no Genres (they came from Details from the internet, which is gone)
const ALLR = { songs: 'songs', artists: 'artists', albums: 'albums', genres: 'genres' };
export function topPage() {
  let s = `<div class="hello"><span><h1>Top</h1><p>Your charts, ranked by plays${U.topSort === 'time' ? ' (by time now)' : ''}</p></span></div>`;
  if (!U.ready) return s + loading();
  s += periodBar() + `<div class="chips">${KINDS.map(([k, l]) => `<button class="${U.topKind === k ? 'on' : ''}" data-act="topKind" data-arg="${k}">${l}</button>`).join('')}<button class="${U.topSort === 'time' ? 'on' : ''}" data-act="topSort" style="margin-left:auto">${IC.clock} Time</button></div>`;
  s += `<div class="search"><input type="search" id="topq" placeholder="Search ${esc(KINDS.find(k => k[0] === U.topKind)[1].toLowerCase())}" value="${esc(U.topQuery || '')}"></div>`;
  const r = curRange(), pr = prevRange(), T = tops(r.from, r.to), list = sortBy(T[U.topKind], U.topSort);
  if (!list.length) return s + emptyBox('Nothing here yet', U.topKind === 'genres' ? 'No genres yet.' : 'No plays in this period.');
  const before = pr ? new Map(sortBy(tops(pr.from, pr.to)[U.topKind], U.topSort).map((e, i) => [e.id, i + 1])) : null;
  const R = ALLR[U.topKind] ? allRanks()[ALLR[U.topKind]] : null, mx = list[0] ? (U.topSort === 'time' ? list[0].ms : list[0].plays) : 1;
  s += `<div class="setcard" id="toplist">${list.slice(0, 200).map((e, i) => {
    const n = i + 1, b = before && before.get(e.id), mv = !before ? '' : b == null ? '<span class="mv new">NEW</span>' : b > n ? `<span class="mv up">▲${b - n}</span>` : b < n ? `<span class="mv dn">▼${n - b}</span>` : '';
    const ar = R && R.get(e.id), glob = ar && U.period !== 'all' ? ` · #${ar.rank} all time` : '';
    return `<button class="rk${e.round ? ' round' : ''}" ${goAttr(e)} data-q="${esc((e.name + ' ' + e.sub).toLowerCase())}"><span class="no${n <= 3 ? ' t' + n : ''}">${n}</span><span class="cv">${coverEl(e)}</span><span class="tx"><b>${esc(e.name)}${mv}</b><span>${e.sub ? esc(e.sub) + ' · ' : ''}${fmtTime(e.ms)}${glob}</span><i class="meter" style="--w:${Math.round((U.topSort === 'time' ? e.ms : e.plays) / mx * 100)}%"></i></span><span class="rt"><b>${(U.topSort === 'time' ? fmtMin(e.ms) : e.plays.toLocaleString())}</b><span>${U.topSort === 'time' ? 'min' : 'plays'}</span></span></button>`;
  }).join('')}</div>`;
  return s;
}

// ===================================================== INSIGHTS =====================================================
const moodOf = bpm => bpm < 90 ? 0 : bpm < 115 ? 1 : bpm < 135 ? 2 : 3;
const MOODS = [['Calm', '#64D2FF'], ['Groovy', '#30D158'], ['Upbeat', '#FFD60A'], ['Energetic', '#FF375F']];
export function insights() {
  let s = `<div class="hello"><span><h1>Insights</h1><p>Patterns in how you listen</p></span></div>`;
  if (!U.ready) return s + loading();
  if (!DB.plays.length) return s + emptyBox('No music yet', 'Insights appear after your first plays.');
  const r = curRange(), A = stats(r.from, r.to), ps = playsIn(r.from, r.to);
  s += periodBar();
  // circadian rhythm
  if (A.totalMs > 0) { const dn = dayNight(A), bh = A.hours.indexOf(Math.max(...A.hours)); s += box(`${IC.clock} Circadian rhythm`, clockSvg(A.hours) + `<p class="tip">${dn ? `<b>${esc(dn.name)}</b> · ${esc(dn.text)}<br>` : ''}Busiest hour: <b>${hourLabel(bh)}</b></p>` + shareBtn('clock')); }
  // weekly pulse
  const wp = weekPulse(A); s += box(`${IC.cal} Weekly pulse`, `<div class="vs"><div><b>${wp.weekday}</b><small>min a weekday</small></div><div><b>${wp.weekend}</b><small>min a weekend day</small></div></div>${bars(A.weekdays.map((v, i) => ({ v: v / MIN, label: new Date(2024, 0, 1 + ((i + 0) % 7)).toLocaleDateString(undefined, { weekday: 'narrow' }), peak: v === Math.max(...A.weekdays) && v > 0 })), '#FF9F0A', '#FF375F')}<p class="tip">${wp.weekend > wp.weekday * 1.15 ? 'Weekends are your music days.' : wp.weekday > wp.weekend * 1.15 ? 'Music keeps your weekdays going.' : 'You listen about the same every day.'}</p>` + shareBtn('pulse'));
  // listening quality score
  const starts = A.full + A.partial + A.skips;
  if (starts) s += box(`${IC.target} Listening quality score`, `<div class="kpi"><b>${A.quality}</b><span>/ 100</span></div><div class="parts">
    <div><span>Heard to the end (full plays)</span><b>${pct(A.full, starts)}%</b><i style="--w:${pct(A.full, starts)}%"></i></div>
    <div><span>Average share of a song heard</span><b>${A.completion}%</b><i style="--w:${A.completion}%"></i></div>
    <div><span>Not skipped</span><b>${100 - pct(A.skips, starts)}%</b><i style="--w:${100 - pct(A.skips, starts)}%"></i></div>
    <div><span>Loops (played again by itself)</span><b>${A.loops}</b><i style="--w:${Math.min(100, pct(A.loops, starts) * 4)}%"></i></div></div><p class="tip">Full plays count fully, partial ones about half, skips nothing. Loops beyond your loop cap do not count.</p>`);
  // mood mix from the tempo of your songs
  const mm = [0, 0, 0, 0]; let mn = 0; for (const p of ps) { if (!p.q) continue; const m = DB.meta.get('s:' + metaKeyArtist(p.a) + '|' + mk(p.t)); if (m && m.bpm > 40) { mm[moodOf(m.bpm)] += p.ms; mn++; } }
  const tp = tempoOf(r.from, r.to, p => 's:' + metaKeyArtist(p.a) + '|' + mk(p.t));
  if (mn >= 5) { const t = mm.reduce((a, b) => a + b, 0) || 1; s += box(`${IC.mood} Mood mix`, `<div class="brk">${mm.map((v, i) => `<i style="width:${v / t * 100}%;background:${MOODS[i][1]}"></i>`).join('')}</div><div class="leg">${MOODS.map(([n, c], i) => `<span style="--d:${c}">${n} ${pct(mm[i], t)}%</span>`).join('')}</div><p class="tip">From the tempo (BPM) of ${plural(mn, 'play')}${tp ? ` · average <b>${tp.bpm} BPM</b>` : ''}. Calm under 90 BPM, groovy to 115, upbeat to 135, energetic above.</p>`); }
  // sessions
  const ss = sessionStats(r.from, r.to);
  if (ss) s += box(`${IC.timer} Sessions`, `<div class="cols cols3" style="border:0;margin:0;padding:0"><div><small>Sessions</small><b>${ss.count}</b><span>30 min apart</span></div><div><small>Average</small><b>${ss.avg}m</b><span>each</span></div><div><small>Longest</small><b>${fmtTime(ss.longest.end - ss.longest.start)}</b><span>${dateOf(ss.longest.start)}</span></div></div>`);
  // discoveries
  if (U.period !== 'all') { const dc = discoveries(A, seenBefore(r.from)); if (dc.songs.length || dc.artists.length) s += box(`${IC.spark} New to you`, `<div class="vs"><div><b>${dc.songs.length}</b><small>new songs</small></div><div><b>${dc.artists.length}</b><small>new artists</small></div></div>${dc.artists.length ? `<p class="tip">First time: ${dc.artists.slice(0, 6).map(a => `<b>${a.name}</b>`).join(', ')}</p>` : ''}`); }
  // on repeat
  const rep = onRepeat(r.from, r.to, 6); if (rep.length) s += box(`${IC.repeat} On repeat`, rep.map(e => `<button class="rk" data-open="song" data-key="${esc(e.id)}"><span class="cv">${coverHtml(e.art || '', e.name)}</span><span class="tx"><b>${esc(e.name)}</b><span>${esc(e.artist)}</span></span><span class="rt"><b>${e.loops}</b><span>loops</span></span></button>`).join(''));
  // streak + calendar
  const st = streak(), year = new Date(U.period === 'all' ? Date.now() : U.ref).getFullYear();
  s += box(`${IC.flame} Streak`, `<div class="vs"><div><b>${st.current}</b><small>days now</small></div><div><b>${st.best}</b><small>best ever</small></div></div><div style="height:12px"></div>${heatHtml(heat(year), year)}<p class="tip">${year}: each square is a day, brighter = more minutes</p>`);
  // forgotten favorites
  const ff = forgotten(Date.now(), 6); if (ff.length) s += box(`${IC.history} Forgotten favorites`, ff.map(e => `<button class="rk" data-open="song" data-key="${esc(e.id)}"><span class="cv">${coverHtml(e.art || '', e.name)}</span><span class="tx"><b>${esc(e.name)}</b><span>${esc(e.artist)} · ${plural(e.plays, 'play')}</span></span><span class="rt"><b>${e.days}</b><span>days ago</span></span></button>`).join('') + shareBtn('forgotten'));
  // personality
  const pe = personality(A); if (pe) s += `<div class="eng"><span class="ic">${IC.star}</span><span class="l"><span>Your listening type</span><b>${esc(pe.name)}</b><span style="text-transform:none;letter-spacing:0;font-weight:500;font-size:.84rem">${esc(pe.text)}</span></span></div>`;
  // records (all time)
  const AA = stats(range('all').from, range('all').to), bd = [...AA.days.values()].sort((a, b) => b.ms - a.ms)[0], bp = [...AA.days.values()].sort((a, b) => b.plays - a.plays)[0];
  if (bd) s += box(`${IC.trophy} Records`, `<div class="drow"><span>Biggest day</span><b>${fmtTime(bd.ms)} · ${dateOf(bd.t, true)}</b><span>Most plays in a day</span><b>${bp.plays} · ${dateOf(bp.t, true)}</b><span>Longest session</span><b>${AA.longest ? fmtTime(AA.longest.end - AA.longest.start) + ' · ' + dateOf(AA.longest.start, true) : '–'}</b><span>All time</span><b>${fmtTime(AA.totalMs)} · ${plural(AA.plays, 'play')}</b></div>` + shareBtn('summary'));
  // milestones
  const ms = milestones(); if (ms.length) s += box(`${IC.star} Milestones`, ms.slice(-6).reverse().map(m => `<div class="rk"><span class="cv">${coverHtml(m.art || '', m.name)}</span><span class="tx"><b>Play #${m.n.toLocaleString()}</b><span>${esc(m.name)} · ${esc(m.artist)}</span></span><span class="rt"><b>${dateOf(m.t, true)}</b></span></div>`).join(''));
  if (U.S.gami) s += `<button class="banner" data-go="levels"><span class="tile" style="--t:${K.yellow}">${IC.trophy}</span><span><b>Levels, badges & challenges</b><span>Level ${xpNow().level} · ${xpNow().earned} of ${xpNow().badges.length} badges</span></span></button>`;
  return s;
}

export function levels() {
  const X = xpNow();
  return top('Levels & badges') + xpCard(X) + `<div class="sethead">Badges · ${X.earned} of ${X.badges.length}</div><div class="bgrid">${X.badges.map(b => `<div class="bdg${b.at ? '' : ' off'}" style="--c:${b.color}"><span class="ic">${IC[b.icon] || IC.star}</span><b>${esc(b.name)}</b><span>${b.at ? dateOf(b.at, true) : esc(b.desc)}</span></div>`).join('')}</div>` +
    note(`A full play gives 10 XP, a partial one 3, a skip nothing; loops past your loop cap give nothing. A daily challenge gives 50 XP. ${plural(X.challengesDone, 'challenge')} done so far.`);
}

// ===================================================== HISTORY =====================================================
const TAG = p => p.fl & F_LOOP ? '<i class="tagL">LOOP</i>' : p.k === FULL ? '<i class="tagF">FULL</i>' : p.k === PARTIAL ? '<i class="tagP">' + (p.pct >= 0 ? p.pct + '%' : 'PART') + '</i>' : '<i class="tagS">SKIP</i>';
export function history() {
  let s = `<div class="hello"><span><h1>History</h1><p>${U.ready ? plural(DB.plays.length, 'play') + ' in all' : 'Every play, newest first'}</p></span></div>`;
  if (!U.ready) return s + loading();
  const srcs = [...new Set(DB.plays.slice(-3000).map(p => p.src || p.dev || 'import'))];
  s += `<div class="search"><input type="search" id="histq" placeholder="Search songs, artists, albums" value="${esc(U.histQuery)}"></div>
  <div class="chips">${[['all', 'All'], ['full', 'Full'], ['partial', 'Partial'], ['skip', 'Skips'], ['loop', 'Loops']].map(([k, l]) => `<button class="${U.histFilter === k ? 'on' : ''}" data-act="histFilter" data-arg="${k}">${l}</button>`).join('')}</div>
  <div class="chips">${['all'].concat(srcs).map(k => `<button class="${(U.histApp || 'all') === k ? 'on' : ''}" data-act="histApp" data-arg="${esc(k)}">${k === 'all' ? 'Every app' : esc(appName(k))}</button>`).join('')}</div>
  <div class="dates"><label>From <input type="date" id="hfrom" value="${U.histFrom || ''}"></label><label>To <input type="date" id="hto" value="${U.histTo || ''}"></label>${U.histFrom || U.histTo ? `<button class="pill" data-act="histDates">${IC.x} Clear</button>` : ''}</div>`;
  const q = U.histQuery.trim().toLowerCase(), f = U.histFilter, app = U.histApp || 'all';
  const from = U.histFrom ? new Date(U.histFrom + 'T00:00').getTime() : -Infinity, to = U.histTo ? new Date(U.histTo + 'T00:00').getTime() + DAY : Infinity;
  const out = [];
  for (let i = DB.plays.length - 1; i >= 0 && out.length < U.histShown + 1; i--) {
    const p = DB.plays[i]; if (p.s < from) break; if (p.s >= to) continue;
    if (f === 'full' && p.k !== FULL) continue; if (f === 'partial' && p.k !== PARTIAL) continue; if (f === 'skip' && p.k !== SKIP) continue; if (f === 'loop' && !(p.fl & F_LOOP)) continue;
    if (app !== 'all' && (p.src || p.dev || 'import') !== app) continue;
    if (q && !(p.t + ' ' + p.a + ' ' + p.al).toLowerCase().includes(q)) continue;
    out.push(p);
  }
  if (!out.length) return s + emptyBox('No plays found', q || f !== 'all' || app !== 'all' ? 'Try another search or filter.' : '');
  let day = '', body = '';
  for (const p of out.slice(0, U.histShown)) {
    const dk = dayKey(p.s);
    if (dk !== day) { if (day) body += '</div>'; day = dk; const d = new Date(p.s), today = dayKey(Date.now()) === dk, yest = dayKey(Date.now() - DAY) === dk; body += `<div class="dayh"><span>${today ? 'Today' : yest ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })}</span></div><div class="setcard">`; }
    body += `<button class="hr${p.k === SKIP ? ' skip' : ''}" data-act="play" data-arg="${esc(p.id)}"><span class="cv">${coverHtml(playArt(p), p.t)}</span><span class="tx"><b>${esc(p.t)}</b><span>${esc(p.a)} · ${esc(appName(p.src || p.dev))}</span></span><span class="rt">${timeOf(p.s)}${TAG(p)}</span></button>`;
  }
  body += '</div>';
  if (out.length > U.histShown) body += `<div class="stack"><button class="btn ghost" data-act="histMore">Show more</button></div>`;
  return s + body;
}
/** one play, in a sheet: everything that was measured */
export function playSheet(id) {
  const p = DB.byId.get(id); if (!p) return '';
  const i = info(p), fl = [p.fl & F_LOOP && 'loop (the player repeated it)', p.fl & F_CAPPED && 'past your loop cap (not counted)', p.fl & F_RECOVERED && 'saved after a restart', p.fl & F_IMPORTED && 'imported', p.fl & F_PC && 'from your PC'].filter(Boolean);
  return `<div class="gsheet"><div class="rk" style="padding:0 0 12px;border:0"><span class="cv">${coverHtml(playArt(p), p.t)}</span><span class="tx"><b>${esc(p.t)}</b><span>${esc(p.a)}${p.al ? ' · ' + esc(p.al) : ''}</span></span></div>
  <div class="drow"><span>Started</span><b>${new Date(p.s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: !U.S.hour24 })}</b><span>Listened</span><b>${fmtTime(p.ms)}${p.ms < 60000 ? ' (' + Math.round(p.ms / 1000) + ' s)' : ''}</b>
  <span>Song length</span><b>${p.dur > 0 ? fmtTime(p.dur) : 'unknown'}</b><span>Heard</span><b>${p.pct >= 0 ? p.pct + '%' : '–'} · ${p.k === FULL ? 'full play' : p.k === PARTIAL ? 'partial' : 'skip'}</b>
  <span>Counted</span><b>${p.q ? 'yes' : 'no'}</b><span>Pauses · seeks</span><b>${p.pz || 0} · ${p.sk || 0}</b><span>App</span><b>${esc(appName(p.src || p.dev))}</b>${p.dev && p.dev !== 'phone' && p.dev !== 'import' ? `<span>Device</span><b>${esc(p.dev)}</b>` : ''}${fl.length ? `<span>Notes</span><b>${esc(fl.join(', '))}</b>` : ''}</div>
  <div class="stack" style="margin-top:14px"><button class="btn" data-open="song" data-key="${esc(i.song)}">Song page</button><button class="btn ghost" data-act="editPlay" data-arg="${esc(p.id)}">Edit names</button><button class="btn ghost" style="--b:${K.red}55" data-act="delPlay" data-arg="${esc(p.id)}">Delete this play</button></div></div>`;
}

// ===================================================== ONE SONG / ARTIST / ALBUM / GENRE / APP =====================================================
const DPER = [['all', 'All time'], ['year', 'This year'], ['month', 'This month'], ['week', 'This week']];
export function metaFor(kind, key, d) {
  const p = (d && d.anyPlay) || null; if (!p) return null;
  const i = info(p);
  if (kind === 'song') return DB.meta.get('s:' + metaKeyArtist(p.a) + '|' + mk(p.t));
  if (kind === 'artist') return DB.meta.get('a:' + mk(nameOf('artist', key) || i.artistNames[0]));
  if (kind === 'album') return DB.meta.get('al:' + mk(p.aa || p.a) + '|' + mk(p.al));
  return null;
}
export function detailPage(kind, key) {
  if (!U.ready) return top('') + loading();
  const now = Date.now(), r = U.detailPeriod === 'all' ? { from: -Infinity, to: Infinity } : range(U.detailPeriod, now, ws());
  const d = detail(kind, key, r.from, r.to, now); d.anyPlay = playsOfFirst(kind, key);
  const p0 = d.anyPlay; if (!p0) return top('') + emptyBox('Nothing here', 'These plays were deleted or hidden.');
  const i0 = info(p0), name = kind === 'app' ? appName(key) : nameOf(kind, key) || (kind === 'genre' ? key : i0.title);
  const by = kind === 'song' ? i0.artistNames.join(', ') : kind === 'album' ? i0.artistNames[0] : kind === 'artist' ? (d.topSongs[0] ? 'Most played: ' + d.topSongs[0].name : '') : kind === 'genre' ? d.topArtists.slice(0, 3).map(a => a.name).join(', ') : '';
  const art = kind === 'artist' ? artistArtKey(name) : kind === 'song' || kind === 'album' ? (d.art || playArt(p0)) : '';
  const m = metaFor(kind, key, d) || {};
  const big = kind === 'app' ? appIcon(key, name) : kind === 'genre' ? `<em class="ini" style="background:${gradOf(name)}">${IC.disc}</em>` : coverHtml(art, name, kind === 'artist' ? ((d.topSongs[0] && d.topSongs[0].art) || d.art || playArt(p0)) : '');
  const label = { song: 'Song', artist: 'Artist', album: 'Album', genre: 'Genre', app: 'App' }[kind];
  let s = `<div class="top floating"><button class="gbtn" data-back="1">${IC.back}</button><span class="sp"></span><button class="gbtn" data-act="itemMenu" data-arg="${kind}|${esc(key)}">${IC.edit}</button></div>
  <div class="dhero${kind === 'artist' ? ' round' : ''}">${art ? `<div class="bgart" style="background-image:url('${esc(MOCK ? window.LNMockArt(art) : (U.ST.base || '') + 'art/' + art)}')"></div>` : `<div class="bgart" style="background:${gradOf(name)}"></div>`}
    <div class="big">${big}</div><h1>${esc(name)}</h1>${by ? `<div class="by">${esc(by)}</div>` : ''}
    <div class="meta">${label}${d.rank ? ' · #' + d.rank.rank + ' all time' : ''}${m.genre && kind !== 'genre' ? ' · ' + esc(m.genre) : ''}${m.release ? ' · ' + esc(String(m.release).slice(0, 4)) : ''}</div>
    <div class="acts">${kind === 'artist' ? `<button class="pill" data-act="artistPic" data-arg="${esc(name)}">${IC.user} Picture</button>` : ''}${kind === 'song' || kind === 'album' || kind === 'artist' ? `<button class="pill" data-act="itemMenu" data-arg="${kind}|${esc(key)}">${IC.edit} Rename or merge</button>` : ''}</div></div>`;
  s += `<div class="chips" style="justify-content:center">${DPER.map(([k, l]) => `<button class="${U.detailPeriod === k ? 'on' : ''}" data-act="dper" data-arg="${k}">${l}</button>`).join('')}</div>`;
  if (d.badge) s += `<div class="badge"><span class="ic">${IC.crown}</span><span><b>Top ${d.badge.pct}% ${label.toLowerCase()}</b><span>${esc(d.badge.text)}</span></span></div>`;
  if (kind !== 'app' && kind !== 'genre') s += `<div class="eng"><span class="ic">${IC.heart}</span><span class="l"><span>Engagement</span><b>${esc(d.engagement.label)}</b></span><span class="r"><b>${d.engagement.score}</b><span>${esc(d.engagement.sub)}</span></span></div>`;
  s += box(`${IC.play} Plays <em>${DPER.find(x => x[0] === U.detailPeriod)[1]}</em>`, `<div class="kpi"><b>${d.plays.toLocaleString()}</b><span>${fmtTime(d.ms)} listened</span></div><div class="cols"><div><small>Heard on average</small><b>${d.completion}%</b><span>of the song</span></div><div><small>Skips</small><b>${d.skips}</b><span>${d.starts ? pct(d.skips, d.starts) : 0}% of starts</span></div><div><small>Replays & loops</small><b>${d.replays}</b><span>${d.capped ? d.capped + ' past the cap' : 'played again'}</span></div><div><small>Daily average</small><b>${d.dailyAvg}</b><span>on ${plural(d.activeDays, 'day')}</span></div><div><small>Sessions</small><b>${d.sessions}</b><span>with it</span></div><div><small>Pauses</small><b>${d.pauses}</b><span>per play</span></div></div>`);
  s += box(`${IC.cal} Timeline`, `<div class="tline"><div><small>First heard</small><b>${d.firstEver ? dateOf(d.firstEver, true) : '–'}</b></div><div><small>Peak</small><b>${d.peak ? '#' + d.peak.rank + ' · ' + new Date(d.peak.month).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : d.peakDay ? dateOf(d.peakDay.t, true) : '–'}</b></div><div><small>Last heard</small><b>${d.lastEver ? ago(d.lastEver, now) : '–'}</b></div></div>${d.peakDay ? `<p class="tip">Biggest day: <b>${dateOf(d.peakDay.t, true)}</b> · ${plural(d.peakDay.plays, 'play')}</p>` : ''}`);
  if (d.starts) s += box(`${IC.check} How you listen to it`, brk(d.full, d.partial, d.skips));
  // trend: plays per month for the last 12 months (or per week inside a month / week)
  const all = playsOfAll(kind, key), months = [];
  for (let k = 11; k >= 0; k--) { const a = new Date(); a.setDate(1); a.setHours(0, 0, 0, 0); a.setMonth(a.getMonth() - k); const b = new Date(a); b.setMonth(b.getMonth() + 1); let n = 0; for (const p of all) if (p.q && p.s >= a.getTime() && p.s < b.getTime()) n++; months.push({ v: n, label: a.toLocaleDateString(undefined, { month: 'narrow' }) }); }
  const mxm = Math.max(...months.map(x => x.v)); months.forEach(x => { x.peak = x.v === mxm && mxm > 0; });
  if (mxm > 0) s += box(`${IC.chart} Trend`, bars(months, '#FF6FA8', '#BF5AF2') + '<p class="tip">Plays per month, last 12 months</p>');
  if (d.busiestHour >= 0) s += box(`${IC.clock} When you play it`, bars(d.hours.map((v, i) => ({ v, label: i % 6 === 0 ? hourLabel(i).replace(':00', '') : '', peak: i === d.busiestHour })), '#64D2FF', '#5E5CE6') + `<p class="tip">Mostly around <b>${hourLabel(d.busiestHour)}</b> · most on ${['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][d.weekdays.indexOf(Math.max(...d.weekdays))]}</p>`);
  const year = new Date().getFullYear(), hm = new Map(); for (const p of all) { if (new Date(p.s).getFullYear() === year) { const k = dayKey(p.s); hm.set(k, (hm.get(k) || 0) + p.ms); } }
  if (hm.size) s += box(`${IC.flame} ${year} heatmap`, heatHtml(hm, year));
  const sub = (title, list, kind2, round) => list.length > (kind2 === kind ? 1 : 0) ? `<div class="secthead"><h3>${title}</h3></div><div class="setcard">${list.slice(0, 10).map((e, n) => `<button class="rk${round ? ' round' : ''}" data-open="${kind2}" data-key="${esc(e.id)}"><span class="no${n < 3 ? ' t' + (n + 1) : ''}">${n + 1}</span><span class="cv">${kind2 === 'artist' ? artistCover(e.name) : kind2 === 'app' ? appIcon(e.id, appName(e.id)) : coverHtml(e.art || '', e.name)}</span><span class="tx"><b>${esc(kind2 === 'app' ? appName(e.id) : e.name)}</b><span>${e.artist ? esc(e.artist) + ' · ' : ''}${fmtTime(e.ms)}</span></span><span class="rt"><b>${e.plays}</b><span>plays</span></span></button>`).join('')}</div>` : '';
  if (kind !== 'song') s += sub('Top songs', d.topSongs, 'song');
  if (kind === 'artist' || kind === 'genre' || kind === 'app') s += sub('Top albums', d.topAlbums.filter(a => a.name), 'album');
  if (kind === 'album' || kind === 'genre' || kind === 'app') s += sub('Top artists', d.topArtists, 'artist', true);
  if (kind !== 'app') s += sub('Where you play it', d.topApps, 'app');
  const facts = [];
  if (m.genre && kind !== 'genre') facts.push(['Genre', `<button class="pill" data-open="genre" data-key="${esc(m.genre)}">${esc(m.genre)}</button>`]);
  if (m.release) facts.push(['Released', esc(new Date(m.release).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))]);
  if (m.bpm) facts.push(['Tempo', m.bpm + ' BPM · ' + MOODS[moodOf(m.bpm)][0].toLowerCase()]);
  if (m.len) facts.push(['Length', fmtTime(m.len)]);
  if (m.tracks) facts.push(['Songs on it', m.tracks]);
  if (m.explicit) facts.push(['Explicit', 'yes']);
  if (facts.length) s += box(`${IC.info} Details`, `<div class="drow">${facts.map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('')}</div>`);
  if (kind !== 'app') s += `<div class="stack" style="margin-top:10px"><button class="btn ghost" data-act="hideItem" data-arg="${kind}|${esc(key)}">${IC.eyeoff} Hide from stats</button></div>`;
  return s;
}
function playsOfFirst(kind, key) { const a = playsOfAll(kind, key); return a[a.length - 1] || null; }
import { playsOf } from './data.js';
const playsOfAll = (kind, key) => playsOf(kind, key);

// ===================================================== share cards (Tempo's spotlight cards, our own look) =====================================================
export const THEMES = [['Midnight', ['#05050a', '#1b1640'], '#BF5AF2', '#fff'], ['Glass', ['#0b2a4a', '#3b1d5a'], '#64D2FF', '#fff'], ['Sakura', ['#ffe3ef', '#ffd1e6'], '#FF375F', '#3a0d1f'],
  ['Daylight', ['#f6f7fb', '#e8ecf7'], '#0A84FF', '#111'], ['Neon', ['#000', '#000'], '#30D158', '#E5FFEA'], ['Idol ★', ['#2a0b3d', '#ff6fa8'], '#FFD60A', '#fff']];
export function drawCard(kind, theme = 0) {
  const T = THEMES[theme % THEMES.length], cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350; const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 1080, 1350); bg.addColorStop(0, T[1][0]); bg.addColorStop(1, T[1][1]); g.fillStyle = bg; g.fillRect(0, 0, 1080, 1350);
  if (theme === 4) { g.strokeStyle = 'rgba(48,209,88,.12)'; for (let y = 0; y < 1350; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(1080, y); g.stroke(); } }
  const glow = g.createRadialGradient(860, 220, 10, 860, 220, 520); glow.addColorStop(0, T[2] + '66'); glow.addColorStop(1, T[2] + '00'); g.fillStyle = glow; g.fillRect(0, 0, 1080, 1350);
  const F = (w, s) => `${w} ${s}px Inter, -apple-system, Roboto, sans-serif`; g.fillStyle = T[3]; g.textBaseline = 'alphabetic';
  const r = curRange(), A = stats(r.from, r.to), lab = U.period === 'all' ? 'All time' : periodLabel(U.period, U.ref, ws());
  g.font = F(700, 38); g.globalAlpha = .7; g.fillText(lab.toUpperCase(), 90, 150); g.globalAlpha = 1;
  const titles = { clock: 'Circadian rhythm', pulse: 'Weekly pulse', forgotten: 'Forgotten favorites', summary: 'My music' };
  g.font = F(800, 86); g.fillText(titles[kind], 90, 250);
  if (kind === 'clock') {
    const mx = Math.max(1, ...A.hours), cx = 540, cy = 720, r0 = 120, r1 = 400;
    A.hours.forEach((v, h) => { const a0 = h / 24 * Math.PI * 2 - Math.PI / 2 + .03, a1 = (h + 1) / 24 * Math.PI * 2 - Math.PI / 2 - .03, rr = r0 + (r1 - r0) * Math.max(.04, v / mx);
      g.beginPath(); g.arc(cx, cy, rr, a0, a1); g.arc(cx, cy, r0, a1, a0, true); g.closePath(); g.fillStyle = T[2]; g.globalAlpha = .3 + .7 * v / mx; g.fill(); });
    g.globalAlpha = 1; g.fillStyle = T[3]; g.font = F(700, 34); g.textAlign = 'center'; [[0, 'midnight'], [6, '6 AM'], [12, 'noon'], [18, '6 PM']].forEach(([h, l]) => { const a = h / 24 * Math.PI * 2 - Math.PI / 2; g.fillText(l, cx + Math.cos(a) * 455, cy + Math.sin(a) * 455 + 12); });
    const bh = A.hours.indexOf(Math.max(...A.hours)); g.font = F(800, 54); g.fillText(A.totalMs ? hourLabel(bh) : '–', cx, 1250); g.textAlign = 'left';
  } else if (kind === 'pulse') {
    const wp = weekPulse(A); g.font = F(900, 220); g.fillText(String(wp.weekday), 90, 640); g.font = F(600, 44); g.fillText('minutes a weekday', 96, 710);
    g.font = F(900, 220); g.fillStyle = T[2]; g.fillText(String(wp.weekend), 90, 1020); g.fillStyle = T[3]; g.font = F(600, 44); g.fillText('minutes a weekend day', 96, 1090);
  } else if (kind === 'forgotten') {
    const ff = forgotten(Date.now(), 6); g.font = F(600, 44); let y = 400;
    if (!ff.length) g.fillText('Nothing forgotten yet ♡', 90, y);
    ff.forEach((e, n) => { g.fillStyle = T[2]; g.font = F(900, 64); g.fillText(String(n + 1), 90, y + 20); g.fillStyle = T[3]; g.font = F(800, 50); g.fillText(clip(g, e.name, 760), 190, y); g.font = F(500, 36); g.globalAlpha = .75; g.fillText(clip(g, `${e.artist} · ${e.days} days ago`, 760), 190, y + 52); g.globalAlpha = 1; y += 150; });
  } else {
    const T2 = tops(r.from, r.to); g.font = F(900, 200); g.fillText(fmtMin(A.totalMs), 90, 520); g.font = F(600, 44); g.fillText('minutes of music', 96, 590);
    const rows = [['Top song', T2.songs[0] && T2.songs[0].name], ['Top artist', T2.artists[0] && T2.artists[0].name], ['Top album', T2.albums[0] && T2.albums[0].name], ['Top genre', T2.genres[0] && T2.genres[0].name], ['Plays', A.plays.toLocaleString()]];
    let y = 720; rows.forEach(([a, b]) => { if (!b) return; g.globalAlpha = .7; g.font = F(700, 32); g.fillText(a.toUpperCase(), 90, y); g.globalAlpha = 1; g.font = F(800, 54); g.fillText(clip(g, b, 900), 90, y + 62); y += 130; });
  }
  g.globalAlpha = .8; g.font = F(700, 32); g.fillStyle = T[3]; g.fillText('Liquid Stats ♡', 90, 1300); g.textAlign = 'right'; g.fillText((U.S.name || '').trim() ? '♪ ' + U.S.name.trim() : '', 990, 1300); g.textAlign = 'left'; g.globalAlpha = 1;
  return cv;
}
const clip = (g, t, w) => { t = String(t); if (g.measureText(t).width <= w) return t; while (t.length > 1 && g.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; };
export { rank };

// small helpers for the app shell
export const infoOf = p => info(p);
export const shiftRef = dir => shift(U.period, U.ref, dir);
export const nameOfItem = (kind, key) => nameOf(kind, key);
