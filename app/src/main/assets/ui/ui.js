// Liquid Stats: shared state and building blocks for the pages (the Liquid Dark glass rows, covers, little charts).
import { esc, artKey, artistArtKey } from './data.js';

export const LN = window.LN || window.LNMock;
export const MOCK = !window.LN;
export const K = { blue: '#0A84FF', purple: '#BF5AF2', green: '#30D158', orange: '#FF9F0A', pink: '#FF375F', red: '#FF453A', teal: '#40C8E0', cyan: '#64D2FF', indigo: '#5E5CE6', yellow: '#FFD60A', mint: '#63E6E2', gray: '#8E8E93', brown: '#AC8E68', rose: '#FF6FA8' };
/** everything the pages share */
export const U = {
  S: JSON.parse(LN.get()), ST: JSON.parse(LN.status()),
  ready: false, period: 'week', ref: Date.now(), topKind: 'songs', topSort: 'plays', histFilter: 'all', histQuery: '', histShown: 150, detailPeriod: 'all',
  apps: null, sync: null, now: [], importing: null, artV: {}, apics: new Set(),
};
U.period = U.S.period || 'week';
export { esc };
export function act(name, arg) { try { return LN.action(name, arg == null ? '' : String(arg)); } catch (e) { return ''; } }
export function put(k, v) { U.S[k] = v; try { LN.put(k, JSON.stringify(v)); } catch (e) { } }
export function toast(t) { const el = document.getElementById('toast'); if (!el) return; el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200); }
export const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };

// ---------------- rows (Liquid Dark .setcard / .setrow) ----------------
export const tile = (ic, c) => `<span class="tile" style="--t:${c}">${IC[ic] || ''}</span>`;
export const card = (...rows) => `<div class="setcard">${rows.join('')}</div>`;
export const head = t => `<div class="sethead">${esc(t)}</div>`;
export const note = (t, w) => `<p class="note${w ? ' w' : ''}">${t}</p>`;
export const tx = (t, s) => `<span class="tx"><b>${esc(t)}</b>${s ? `<span>${s}</span>` : ''}</span>`;
export const tg = (k, ic, c, t, s) => `<div class="setrow tap" data-tg="${k}">${ic ? tile(ic, c) : ''}${tx(t, s)}<span class="toggle${U.S[k] ? ' on' : ''}"></span></div>`;
export const nav = (ic, c, t, val, go, s) => `<button class="setrow" data-go="${go}">${tile(ic, c)}${tx(t, s)}${val != null ? `<span class="val${val === 'ON' ? ' on' : ''}">${esc(val)}</span>` : ''}<span class="chev">${IC.chev}</span></button>`;
export const actRow = (ic, c, t, s, a, arg, right) => `<button class="setrow" data-act="${a}" data-arg="${esc(arg || '')}">${tile(ic, c)}${tx(t, s)}${right || `<span class="chev">${IC.chev}</span>`}</button>`;
export const range = (t, k, min, max, unit, step = 1) => `<div class="setrow col"><div class="rowhead"><span>${esc(t)}</span><span class="vlab" data-vl="${k}">${U.S[k]}${unit}</span></div>
  <div class="slide"><button class="pm" data-pm="-${step}" data-k="${k}">−</button><input type="range" data-rg="${k}" data-u="${unit}" min="${min}" max="${max}" step="${step}" value="${U.S[k]}"><button class="pm" data-pm="${step}" data-k="${k}">+</button></div></div>`;
/** a choice: up to 3 short options = the sliding glass control; more or longer ones wrap as chips (nothing is ever cut off, a lesson from Liquid Notch) */
export const seg = (t, k, opts) => { const long = opts.length > 3 || opts.join('').length > 24;
  return `<div class="setrow col">${t ? `<div class="rowhead"><span>${esc(t)}</span></div>` : ''}${long
    ? `<div class="segwrap" data-segw="${k}">${opts.map((o, i) => `<button class="${(U.S[k] | 0) === i ? 'on' : ''}" data-sw="${i}">${esc(o)}</button>`).join('')}</div>`
    : `<div class="seg" data-seg="${k}">${opts.map((o, i) => `<button class="${(U.S[k] | 0) === i ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>`}</div>`; };
export const field = (t, s, k, ph) => `<div class="setrow col">${tx(t, s)}<input class="field" data-fd="${k}" value="${esc(U.S[k])}" placeholder="${esc(ph)}"></div>`;
export const button = (label, a, arg, color, ghost) => `<div class="setrow col"><button class="btn${ghost ? ' ghost' : ''}" style="${color ? '--b:' + color : ''}" data-act="${a}" data-arg="${esc(arg || '')}">${label}</button></div>`;
export const step = (ic, c, t, s, ok, a, arg, label = 'Allow') => `<div class="setrow">${tile(ic, c)}${tx(t, s)}${ok ? `<span class="ok">✓</span>` : `<button class="btn small" data-act="${a}" data-arg="${arg || ''}">${label}</button>`}</div>`;
export const top = (title, right) => `<div class="top"><button class="gbtn" data-back="1">${IC.back}</button><h2>${esc(title)}</h2>${right || '<span class="sp"></span>'}</div>`;

// ---------------- covers ----------------
const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const GRADS = [['#64D2FF', '#5E5CE6'], ['#BF5AF2', '#FF375F'], ['#FF9F0A', '#FF375F'], ['#30D158', '#40C8E0'], ['#FFD60A', '#FF9F0A'], ['#FF6FA8', '#BF5AF2'], ['#63E6E2', '#0A84FF'], ['#AC8E68', '#FF9F0A']];
/** a soft gradient that stands in for a missing cover (the same name always gets the same colours) */
export const gradOf = name => { const g = GRADS[hash(name) % GRADS.length]; return `linear-gradient(135deg,${g[0]},${g[1]})`; };
const initials = name => String(name || '?').replace(/[(\[].*$/, '').trim().split(/\s+/).slice(0, 2).map(w => [...w][0] || '').join('').toUpperCase() || '♪';
export const artUrl = key => !key ? '' : MOCK ? (window.LNMockArt ? window.LNMockArt(key) : '') : (U.ST.base || '') + 'art/' + key + (U.artV[key] ? '?v=' + U.artV[key] : '');
/** covers that already loaded once: drawn straight away next time (no letter placeholder blinking in between) */
const ARTOK = window.LSArtOk || (window.LSArtOk = new Set());
/** the cover key of a play (the one the phone stored, or the one the details lookup uses) */
export const playArt = p => p.art || artKey(p.a, p.al, p.t);
/** <img> on a gradient with initials: the picture fades in when the phone has it (or finds it online later) */
export function coverHtml(key, name, fb) {
  const u = artUrl(key), f = fb && fb !== key ? artUrl(fb) : '';
  // fb: a second picture to try (an artist without their own picture shows the cover of their most played song)
  return `<em class="ini" style="background:${gradOf(name)}">${esc(initials(name))}</em>${u ? `<img${ARTOK.has(u) ? ' class="ok"' : ' loading="lazy"'} decoding="async" data-ak="${esc(key)}"${f ? ` data-fb="${esc(f)}"` : ''} src="${esc(u)}" alt="" onload="this.classList.add('ok');window.LSArtOk.add(this.getAttribute('src'))" onerror="this.classList.remove('ok');if(this.dataset.fb){const f=this.dataset.fb;this.removeAttribute('data-fb');this.src=f}">` : ''}`;
}
export const artistCover = (name, fb) => coverHtml(artistArtKey(name), name, fb);
export const iconUrl = pkg => MOCK ? '' : (U.ST.base || '') + 'icon/' + encodeURIComponent(pkg);
export const appIcon = (pkg, name) => { const u = iconUrl(pkg); return `<span class="app" style="background:${gradOf(name || pkg)}">${u ? `<img loading="lazy" src="${esc(u)}" alt="" onerror="this.remove()">` : `<b>${esc(initials(name || pkg))}</b>`}</span>`; };

// ---------------- app names ----------------
const APPN = { 'com.spotify.music': 'Spotify', 'com.google.android.apps.youtube.music': 'YouTube Music', 'com.liquid.flacplayer': 'Liquid Dark', 'com.apple.android.music': 'Apple Music', 'com.soundcloud.android': 'SoundCloud', 'deezer.android.app': 'Deezer',
  'com.aspiro.tidal': 'TIDAL', 'com.amazon.mp3': 'Amazon Music', 'com.jio.media.jiobeats': 'JioSaavn', 'com.bsbportal.music': 'Wynk Music', 'com.gaana': 'Gaana', 'com.maxmpz.audioplayer': 'Poweramp', 'com.google.android.youtube': 'YouTube',
  spotify: 'Spotify (imported)', lastfm: 'Last.fm (imported)', apple: 'Apple Music (imported)', ytmusic: 'YouTube Music (imported)', listenbrainz: 'ListenBrainz (imported)', tempo: 'Tempo (imported)', liquiddark: 'Liquid Dark (imported)',
  import: 'Imported', pc: 'PC', csv: 'CSV (imported)', maloja: 'Maloja (imported)', scrobbler: 'scrobbler.log (imported)' };
export function appName(id) {
  if (!id) return 'Unknown app';
  if (APPN[id]) return APPN[id];
  const a = U.apps && (U.apps.installed || []).concat(U.apps.seen || []).find(x => x.p === id); if (a && a.n) return a.n;
  const last = String(id).split('.').pop(); return last.charAt(0).toUpperCase() + last.slice(1);
}

// ---------------- small charts ----------------
/** bars: [{v, label, peak}] */
export function bars(list, c1, c2, labels = true) {
  const mx = Math.max(1, ...list.map(b => b.v));
  return `<div class="bars${labels ? ' lbl' : ''}">${list.map((b, i) => `<div class="b${b.peak ? ' pk' : ''}" style="--i:${i}"><i style="height:${Math.max(2, Math.round(b.v / mx * 100))}%;--c1:${c1};--c2:${c2}"></i>${labels && b.label != null ? `<em>${esc(b.label)}</em>` : ''}</div>`).join('')}</div>`;
}
/** a progress ring (0..100) */
export const ring = (pct, c) => `<svg class="ring" viewBox="0 0 52 52"><circle cx="26" cy="26" r="22" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="6"/><circle cx="26" cy="26" r="22" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(138.2 * Math.min(100, pct) / 100).toFixed(1)} 200" transform="rotate(-90 26 26)"/></svg>`;
export const hourLabel = h => U.S.hour24 ? String(h).padStart(2, '0') + ':00' : (h % 12 || 12) + (h < 12 ? ' AM' : ' PM');
export const timeOf = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: !U.S.hour24 });
export const dateOf = (t, year) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: year || new Date(t).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
