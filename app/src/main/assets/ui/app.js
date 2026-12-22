// Liquid Stats: the app (tabs, setup, settings, import / export, Wrapped, and what the phone tells the page).
// Built like Liquid Notch, which is built like Liquid Dark: the same glass rows, sheets, cards that never clash, the update card
// (your GIF + OK, downloaded by itself) and the setup steps with Back buttons.
import { DB, load, fromDump, upsert, setOpts, range, stats, periodLabel, plural, fmtTime, ago, seenBefore, F_IMPORTED } from './data.js';
import { U, K, LN, MOCK, act, put, toast, ls, tile, card, head, note, tx, tg, nav, actRow, range as slider, seg, field, button, step, top, coverHtml, appIcon, appName, artUrl, gradOf, esc } from './ui.js';
import * as PG from './pages.js';
import { SOURCES, EXPORTS, PERIODS as XPERIODS, filesOf, parseFile, plan, lastfmUser, exportFile } from './port.js';
import { wrappedModel, playWrapped, prepareArt } from './io/wrapped.js';

const $ = s => document.querySelector(s);
const TABS = [['home', 'Stats', 'chart', K.purple], ['top', 'Top', 'trophy', K.pink], ['insights', 'Insights', 'spark', K.cyan], ['history', 'History', 'history', K.orange], ['more', 'More', 'gear', K.green]];
let tab = 0, stack = [], bar = null;
const buzz = k => act('buzz', k || 'tap');

// ===================================================== your history =====================================================
function applyOpts() {
  let aliases = {}, hidden = []; try { aliases = JSON.parse(U.S.aliases || '{}'); } catch (e) { } try { hidden = JSON.parse(U.S.hidden || '[]'); } catch (e) { }
  setOpts({ mergeVersions: !!U.S.mergeVersions, mergeLive: !!U.S.mergeLive, splitArtists: !!U.S.splitArtists, aliases, hidden });
}
async function loadData() {
  try {
    if (MOCK) { const d = fromDump(window.LNMockDump); load(d.plays, d.seq); DB.meta = new Map(Object.entries(window.LNMockMeta || {})); }
    else {
      const d = fromDump(await (await fetch((U.ST.base || '') + 'db/dump')).json()); load(d.plays, d.seq);
      try { DB.meta = new Map(Object.entries(await (await fetch((U.ST.base || '') + 'meta/all')).json())); } catch (e) { }
    }
  } catch (e) { toast('Could not read your history'); }
  applyOpts(); U.ready = true; rerender();
}
let rrT = 0;
/** draw the page you are on again (after new plays, a setting, details found online), keeping where you scrolled */
function rerender(now) {
  clearTimeout(rrT);
  const go = () => { const t = stack.length ? stack[stack.length - 1] : null, el = t ? t.el : $('#main'); if (!el) return; const y = el.scrollTop; el.innerHTML = pageHTML(t ? t.key : TABS[tab][0]); el.scrollTop = y; afterRender(el); };
  if (now) go(); else rrT = setTimeout(go, 250);
}

// ===================================================== pictures from your repo (GitHub folders) =====================================================
const picUrl = f => MOCK ? '' : (U.ST.base || '') + 'pic/' + f + '?v=' + ((U.ST.pics || {})[f] || 0);
const hasPic = f => !MOCK && !!(U.ST.pics && U.ST.pics[f]);
const pic = (f, cls) => `<img data-pic="${f}"${cls ? ` class="${cls}"` : ''}${hasPic(f) ? ` src="${picUrl(f)}"` : ' style="display:none"'} alt="">`;

// ===================================================== setup: your GIF, steps with pictures, a button that takes you there =====================================================
// Order: Notification access (with Android 13+ "restricted settings", Back buttons on every card), Run in the background,
// then your phone's own Allow background activity + Allow auto launch (Battery usage › Power consumption controls), like Liquid Dark.
const GC = [K.cyan, K.purple, K.green, K.orange, K.pink, K.yellow, K.blue, K.teal, K.indigo, K.mint];
const GPIC = { listener: 'notification-access-gif-pic', battery: 'background-allow-gif-pic', bgactivity: 'background-activity-gif-pic' };
const PC = () => U.ST.dev === 'pc';   // the Windows app shows the same screens (no phone setup there)
const stepDone = k => PC() ? true : k === 'bgactivity' ? ls('ls.bgActDone') === '1' : !!U.ST[k];
let gn = 0;
const gstep = (text, key) => { const c = GC[gn++ % GC.length]; return `<div class="gstep"><span class="gnum" style="--g:${c}">${gn}</span><span class="gtx">${text}</span></div>${key ? `<img class="gshot" style="--g:${c}" src="assist/${key}.jpg" alt="">` : ''}`; };
const gpic = k => pic(GPIC[k], 'pic gpic');
const gLater = new Set();
let rsIgnore = false;   // you pressed a Back button: Android's "restricted" answer does not skip cards for the rest of this open
function nlCard() {     // which notification-access card: Android 13+ locks it for apps installed from GitHub until "Allow restricted settings"
  const saved = +(ls('ls.nlStage') || 0);
  if (U.ST.sdk < 33) return 2;
  if (rsIgnore) return Math.min(saved, 2);
  if (U.ST.restricted === 'allowed') return 2;
  return U.ST.restricted === 'restricted' ? Math.min(saved, 1) : saved;
}
function guideHtml(k) {
  gn = 0; const top3 = (n, t) => `<div class="gtop"><span class="gbadge" style="--g:${GC[(n * 3) % GC.length]}">${n ? 'Step ' + n + ' of 3' : 'Setup'}</span><h3>${t}</h3></div>`;
  const later = `<button class="btn ghost" data-act="gLater" data-arg="${k}">Not now</button>`;
  if (k === 'listener') {
    const c = nlCard(), lock = !(U.ST.sdk < 33 || U.ST.restricted === 'allowed');
    if (c === 0) return gpic(k) + top3(1, 'Open Notification access once') +
      `<p>Liquid Stats sees what plays through Android's Notification access. Apps installed from GitHub are locked there until you ask once, so do these taps first:</p>` +
      gstep('In the list, find <b>Liquid Stats</b>. It is greyed out: tap it anyway.', '') + gstep('Android says <b>Restricted setting</b>. Tap <b>OK</b>, then come back here.', 'a3') +
      `<div class="stack"><button class="btn" style="--b:${K.cyan}" data-act="gGo" data-arg="nl0">Open Notification access</button>${later}</div>`;
    if (c === 1) return gpic(k) + top3(2, 'Allow restricted settings') +
      `<p>Android hides this option when an app opens App info for you, so <b>Liquid Stats closes</b> when you tap the button (your home screen shows first). Then:</p>` +
      gstep('On your home screen <b>long press</b> the <b>Liquid Stats</b> icon.', 'c1') + gstep('Tap <b>App info</b>.', 'c2') + gstep('Tap the <b>three dots</b> at the top right.', 'a4') +
      gstep('Tap <b>Allow restricted settings</b> and confirm with your PIN or fingerprint. Then open Liquid Stats again.', 'a5') +
      `<div class="gwarn"><b>Only "Uninstall for all users"?</b> Step 1 was not done. Tap <b>Back to step 1</b>, open Notification access, tap the greyed-out Liquid Stats and OK, then come back.<img class="gshot" style="--g:${K.red}" src="assist/s1.jpg" alt=""></div>` +
      `<div class="stack"><button class="btn" style="--b:${K.purple}" data-act="gGo" data-arg="nl1">Got it, close Liquid Stats</button><button class="btn ghost" data-act="gBack1">Back to step 1</button></div>`;
    return gpic(k) + top3(U.ST.sdk >= 33 ? 3 : 0, 'Turn on Notification access') + `<p>${lock ? 'Restricted settings are allowed now, so the switch works. ' : ''}Liquid Stats reads only what music apps play (title, artist, album, how long). Never your messages, and nothing leaves your phone.</p>` +
      gstep('Switch on <b>Allow notification access</b>.', 'n1') + gstep('Tap <b>Allow</b>, then come back here.', 'n2') +
      `<div class="stack"><button class="btn" style="--b:${K.pink}" data-act="gGo" data-arg="nl2">Open Notification access</button>${U.ST.sdk >= 33 ? `<button class="btn ghost" data-act="gBack2">Back to step 2 (switch greyed out?)</button><button class="btn ghost" data-act="gBack1">Back to step 1</button>` : ''}${later}</div>`;
  }
  if (k === 'battery') return gpic(k) + top3(0, 'Run in the background') +
    `<p>Some phones stop apps in the background to save battery. Then songs are missed.</p>` +
    gstep('Android asks to let Liquid Stats always run in the background: tap <b>Allow</b>.', 'g1') +
    `<div class="stack"><button class="btn" style="--b:${K.orange}" data-act="gGo" data-arg="battery">Allow</button>${later}</div>`;
  if (k === 'bgactivity') return gpic(k) + top3(0, 'Allow background activity') +
    `<p>Your phone also has its own switches that stop apps in the background (on OnePlus, OPPO and Realme the page is called <b>Power consumption controls</b>). Turn on both, or songs are missed after a while.</p>` +
    gstep('Turn on <b>Allow background activity</b>.', 'h1') + gstep('Turn on <b>Allow auto launch</b>, then come back here and tap <b>Done</b>.', 'h2') +
    `<div class="gwarn">Liquid Stats opened <b>App info</b> instead? Tap <b>Battery usage</b>, then turn on both switches.</div>` +
    `<div class="stack"><button class="btn" style="--b:${K.teal}" data-act="gGo" data-arg="bgactivity">Open Battery usage</button><button class="btn ghost" style="--b:${K.green}55" data-act="gDone" data-arg="bgactivity">Done, both are on</button>${later}</div>`;
  return '';
}
let curGuide = '';
function showGuide(k) { const h = guideHtml(k); if (!h) return; openSheet(`<div class="gsheet">${h}</div>`); curGuide = k; }
function nextGuide() {
  if (U.S.setupDone && U.ST.listener) return '';
  for (const [k, done] of [['listener', U.ST.listener], ['battery', U.ST.battery], ['bgactivity', stepDone('bgactivity')]]) { if (done) continue; if (gLater.has(k)) return ''; return k; }
  return '';
}
function autoGuide() { if (nextGuide()) showCard('guide', 1, () => { const k = nextGuide(); if (k) showGuide(k); else runCards(); }); }
let trip = false;
function guideAct(a, arg) {
  switch (a) {
    case 'gLater': gLater.add(arg); closeSheet(); return true;
    case 'gDone': ls('ls.bgActDone', '1'); closeSheet(); rerender(); setTimeout(autoGuide, 450); return true;
    case 'gBack1': rsIgnore = true; ls('ls.nlStage', '0'); showGuide('listener'); return true;
    case 'gBack2': rsIgnore = true; ls('ls.nlStage', '1'); showGuide('listener'); return true;
    case 'gGo':
      trip = true; holdUntil = Date.now() + 2500; closeSheet();
      if (arg === 'nl0') { ls('ls.nlStage', '1'); act('guide', 'Tap the greyed-out Liquid Stats, then OK'); act('open', 'listener'); }
      else if (arg === 'nl1') { ls('ls.nlStage', '2'); act('finish'); }   // home screen first, then Liquid Stats closes
      else if (arg === 'nl2') { act('guide', 'Switch on “Allow notification access”, then tap Allow'); act('open', 'listener'); }
      else if (arg === 'battery') { act('guide', 'Tap Allow'); act('open', 'battery'); }
      else if (arg === 'bgactivity') { act('guide', 'Turn on Allow background activity and Allow auto launch'); act('open', 'bgactivity'); }
      return true;
  }
  return false;
}

// ===================================================== sheets and cards (one at a time, never under the splash) =====================================================
let sheetLocked = false;
function openSheet(html, locked) { curGuide = ''; const s = $('#sheet'); s.querySelector('.sheetbox').innerHTML = html; sheetLocked = !!locked; s.classList.add('open'); afterRender(s); }
function closeSheet() { curGuide = ''; sheetLocked = false; $('#sheet').classList.remove('open'); setTimeout(runCards, 380); }
const cardQ = []; let holdUntil = 0, hiddenAt = 0;
const sheetBusy = () => $('#sheet').classList.contains('open') || !!document.getElementById('splash') || document.hidden || Date.now() < holdUntil || !!document.getElementById('wrapstage');
function showCard(kind, pri, fn) { const i = cardQ.findIndex(c => c.kind === kind); if (i >= 0) cardQ.splice(i, 1); cardQ.push({ kind, pri, fn }); cardQ.sort((a, b) => a.pri - b.pri); runCards(); }
function runCards() { if (sheetBusy()) { if (Date.now() < holdUntil) setTimeout(runCards, holdUntil - Date.now() + 50); return; } const c = cardQ.shift(); if (c) c.fn(); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!trip && hiddenAt && Date.now() - hiddenAt >= 10000) { gLater.clear(); rsIgnore = false; }
  trip = false; setTimeout(runCards, 400);
});

// ===================================================== MORE and its pages =====================================================
const nApps = () => { const a = U.apps; if (!a) return ''; return (a.installed || []).filter(x => x.d === 0).length + ' tracked'; };
const P = {};
P.home = () => pic('stats-banner-gif-pic', 'pic sbanner') + PG.home();   // your banner (GitHub folder stats-banner-gif-pic), hidden until you upload one P.top = PG.topPage; P.insights = PG.insights; P.history = PG.history; P.levels = PG.levels;
P.more = () => {
  const need = !U.ST.listener || !U.ST.battery || !stepDone('bgactivity');
  return `<div class="hello"><span><h1>More</h1><p>Liquid Stats ${esc(U.ST.version || '')} · made with ♡ by Ai Hoshino</p></span></div>` +
    (need ? head('Setup') + setupCard() : '') +
    head('Tracking') + card(nav('grid', K.blue, 'Apps to track', nApps(), 'apps', 'Music apps count; video, browsers and chats do not'), nav('repeat', K.purple, 'Counting & loops', null, 'count', 'What counts as a play, loops, short plays'), nav('edit', K.orange, 'Names & merging', null, 'library', 'Versions, live recordings, hidden and renamed')) +
    head('Your data') + card(nav('upload', K.green, 'Import', null, 'import', 'Spotify, Apple Music, Last.fm, YouTube Music, Tempo, Liquid Dark…'), nav('download', K.cyan, 'Export', null, 'export', 'Backups and files for other apps'), nav('backup', K.teal, 'Backups', U.S.autoBackup ? (U.S.autoBackup === 1 ? 'Daily' : 'Weekly') : 'OFF', 'backup'), nav(PC() ? 'phone' : 'pc', K.indigo, PC() ? 'Phone sync' : 'PC app', U.S.syncOn ? 'ON' : 'OFF', 'pc', PC() ? 'Your phone and this PC keep the same history' : 'Your Windows PC tracks too, and both stay in sync')) +
    head('You') + card(nav('user', K.pink, 'You & look', null, 'you', 'Name, photo, levels, week start, haptics'), nav('globe', K.blue, 'Details from the internet', U.S.online ? 'ON' : 'OFF', 'online', 'Covers, genres, release dates, previews')) +
    head('Liquid Stats') + card(nav('shield', K.green, 'Setup', need ? 'Needed' : 'Done', 'setup'), actRow('refresh', K.blue, 'Check for updates', 'Version ' + esc(U.ST.version || ''), 'checkUpdate', ''), nav('star', K.yellow, "What's new", null, 'new'), nav('help', K.gray, 'Questions', null, 'faq'), nav('heart', K.pink, 'About & credits', null, 'about')) +
    card(actRow('trash', K.red, 'Delete all history', 'Every play on this phone. Your backups stay.', 'deleteAll', ''));
};
function setupCard() {
  return card(step('bell', K.pink, '1 · Notification access', 'So Liquid Stats sees what plays (music apps only).', U.ST.listener, 'open', 'listener'),
    step('battery', K.orange, '2 · Run in the background', 'So Android never stops the tracker.', U.ST.battery, 'open', 'battery'),
    step('bolt', K.yellow, '3 · Background activity & auto launch', 'Your phone\'s own switches (Battery usage).', stepDone('bgactivity'), 'open', 'bgactivity'),
    ...(U.ST.sdk >= 33 ? [step('bell', K.blue, 'Notifications (optional)', 'For the backup and "keep tracking" notes.', U.ST.notif, 'ask', 'notif')] : []));
}
P.setup = () => top('Setup') + setupCard() + note('Each step opens a card with your GIF and pictures of every tap. Android 13+ locks Notification access for apps installed from GitHub: the card walks you through "Allow restricted settings" (and has Back buttons if a step did not take).') +
  card(button('Show the steps again', 'setupAgain', '', K.green));

P.apps = () => {
  const a = U.apps; if (!a) act('apps');
  const all = new Map(); if (a) { (a.installed || []).forEach(x => all.set(x.p, { ...x })); (a.seen || []).forEach(x => all.set(x.p, { ...(all.get(x.p) || { d: 2 }), ...x, ...(all.get(x.p) || {}) })); }
  const list = [...all.values()].sort((x, y) => (y.plays || 0) - (x.plays || 0) || String(x.n).localeCompare(String(y.n)));
  const wait = list.filter(x => x.d === 2 && (x.plays || 0) >= 0 && (a.seen || []).some(s => s.p === x.p));
  return top('Apps to track') + card(tg('trackUnknown', 'grid', K.blue, 'Track new music apps by themselves', 'Off: a new app that plays something waits for you here.')) +
    (wait.length ? head('Waiting for you') + `<div class="setcard">${wait.map(x => `<div class="setrow">${appIcon(x.p, x.n)}${tx(x.n || appName(x.p), 'Played something. Track it?')}<span class="pair"><button class="btn small" data-act="setApp" data-arg="${esc(x.p)}|track">Track</button><button class="btn small ghost" data-act="setApp" data-arg="${esc(x.p)}|block">Block</button></span></div>`).join('')}</div>` : '') +
    head('Your apps') + `<input class="appsearch" type="search" placeholder="Search apps" autocomplete="off">` +
    `<div class="allrow"><button class="btn small" data-act="appsAll" data-arg="track">All on</button><button class="btn small ghost" data-act="appsAll" data-arg="block">All off</button><span>Searched? Only the apps shown change.</span></div>` +
    `<div class="setcard" id="applist">${!a ? '<div class="setrow"><span class="tx"><span>Loading apps…</span></span></div>' : list.map(x => `<div class="setrow tap" data-app="${esc(x.p)}">${appIcon(x.p, x.n)}${tx(x.n || appName(x.p), x.video ? 'Video app: off unless you turn it on' : x.music ? 'Music app' : (x.plays ? plural(x.plays, 'play') : ''))}<span class="toggle${x.d === 0 ? ' on' : ''}"></span></div>`).join('')}</div>` +
    note('On = what it plays is tracked. Off = it never is. Browsers (Chrome…), YouTube, chats, podcasts and audiobooks start off; turn one on if you play music there.');
};
P.count = () => top('Counting & loops') + card(seg('A play counts after', 'countRule', ['30% (like Tempo)', 'Half or 4 min (Last.fm)']), slider('Shortest play kept', 'keepSec', 1, 15, ' s'), slider('Counts after at least', 'minPlay', 10, 60, ' s')) +
  head('Loops') + card(slider('Loops in a row that count', 'loopCap', 1, 50, '')) +
  note('Repeat one: every time the song starts over by itself it is a new play (a loop). Going back to the start yourself after hearing half of it is a replay. After the number above in a row, more loops are still kept but do not count (no one listens to the same song 300 times on purpose). Short songs (under a minute) count 3 in a row.') +
  head('What is tracked') + card(tg('podcasts', 'mic', K.purple, 'Podcasts and audiobooks', 'Off: only music.'), tg('tidy', 'edit', K.blue, 'Tidy names', 'Drops "- Topic", "(Official Video)", "[Lyrics]"…'), tg('muteStop', 'sound', K.orange, 'Muted time does not count', 'Like Tempo: if the phone is muted, nothing is heard.'), tg('keepAlive', 'bell', K.green, 'Keep tracking note', 'A small silent notification that keeps Android from stopping the tracker on strict phones.'));
P.library = () => {
  let al = {}, hid = []; try { al = JSON.parse(U.S.aliases || '{}'); } catch (e) { } try { hid = JSON.parse(U.S.hidden || '[]'); } catch (e) { }
  const ren = []; for (const kind of ['song', 'artist', 'album']) { for (const [k, v] of Object.entries(al[kind] || {})) ren.push([kind, k, v, 'rename']); for (const [k, v] of Object.entries(al[kind + 'To'] || {})) ren.push([kind, k, v, 'merge']); }
  return top('Names & merging') + card(tg('mergeVersions', 'merge', K.blue, 'One song for all versions', '"Song", "Song (Remastered)", "Song - Radio Edit" count as one.'), tg('mergeLive', 'mic', K.purple, 'Live recordings too', '"Song (Live)" joins "Song".'), tg('splitArtists', 'user', K.pink, 'Split featured artists', '"A feat. B" counts for A and for B.')) +
    head('Hidden from stats') + (hid.length ? `<div class="setcard">${hid.map(h => `<div class="setrow">${tx(h.replace(/^\w+:/, ''), h.split(':')[0])}<button class="btn small ghost" data-act="unhide" data-arg="${esc(h)}">Show</button></div>`).join('')}</div>` : note('Nothing hidden. On any song, artist or album page: ✎ › Hide.')) +
    head('Renamed and merged') + (ren.length ? `<div class="setcard">${ren.map(([kind, k, v, how]) => `<div class="setrow">${tx(how === 'merge' ? 'Merged into another ' + kind : esc(v), kind + (how === 'merge' ? '' : ' · was ' + esc(k)))}<button class="btn small ghost" data-act="unalias" data-arg="${kind}|${esc(k)}|${how}">Undo</button></div>`).join('')}</div>` : note('Nothing renamed. On any song, artist or album page: ✎ › Rename or merge.'));
};
P.import = () => top('Import') + note('Bring in your history from other apps. The same play is never added twice, so importing a file again is safe.') +
  `<div class="srcs">${SOURCES.map(([id, n, how, c]) => `<div class="src" style="--c:${c}"><b>${esc(n)}</b><span>${esc(how)}</span></div>`).join('')}</div>` +
  card(button(`${IC.upload} Pick files`, 'pickFiles', '', K.green)) +
  head('Last.fm by user name') + card(`<div class="setrow col">${tx('Last.fm user name', '')}<input class="field" id="lfu" value="${esc(ls('ls.lfu') || '')}" placeholder="your user name"></div>`, `<div class="setrow col">${tx('API key', 'Free at last.fm/api/account/create (stays on this phone).')}<input class="field" id="lfk" value="${esc(ls('ls.lfk') || '')}" placeholder="32 letters and numbers"></div>`, button('Get my scrobbles', 'lastfm', '', '#D51007')) +
  (U.importing ? `<div class="load"><b>${esc(U.importing)}</b></div>` : '');
P.export = () => { const per = U.expPeriod || 'all';
  return top('Export') + card(seg('Which plays', 'expPeriod', XPERIODS.map(p => p.label))) +
    `<div class="setcard">${EXPORTS.map(e => `<button class="setrow" data-act="export" data-arg="${e.id}">${tile('download', K.cyan)}${tx(e.label, esc(e.note || ''))}<span class="chev">${IC.chev}</span></button>`).join('')}</div>` +
    note('You choose where each file goes. The Liquid Stats backup keeps everything exactly as measured; the others are for Liquid Dark, Last.fm tools, ListenBrainz, Maloja, spreadsheets…'); };
P.backup = () => top('Backups') + card(seg('Back up by itself', 'autoBackup', ['Off', 'Every day', 'Every week']), actRow('backup', K.green, 'Back up now', U.S.lastBackup ? 'Last: ' + ago(U.S.lastBackup) : 'Not yet', 'backupNow', ''), actRow('dl', K.blue, 'Open Downloads', 'Backups are in Downloads › Liquid Stats', 'open', 'downloads')) +
  note('Backups are Liquid Stats files (.json) in your Downloads folder: they survive uninstalling. Import one on a new phone (More › Import).');
P.pc = () => { let i = {}; try { i = JSON.parse(act('syncInfo') || '{}'); } catch (e) { }
  if (PC()) {   // on the PC: type the code your phone shows (More › PC app on the phone)
    const SAY = { off: 'Sync is off', code: 'Type the pairing code from your phone', finding: 'Looking for your phone on this Wi-Fi…', notfound: 'Phone not found: same Wi-Fi? Liquid Stats open on the phone with PC sync on?', wrongcode: 'Wrong code: check More › PC app on your phone', error: 'Could not sync, trying again in a minute', ok: 'In sync' };
    return top('Phone sync') + card(tg('syncOn', 'phone', K.indigo, 'Sync with my phone', 'Both keep the same history. Plays are matched, so nothing counts twice.'), field('Pairing code', 'On your phone: More › PC app.', 'syncCode', '6 digits'), field('Phone address (only if it is not found)', 'Shown on the phone under the code.', 'phoneIp', '192.168.1.20')) +
      `<div class="box"><h4>${IC.sync} ${esc(SAY[i.state] || '')}</h4><div class="drow"><span>Last sync</span><b>${i.last ? ago(i.last) + (i.dev ? ' · ' + esc(i.dev) : '') : 'not yet'}</b><span>Plays</span><b>${(i.got || 0)} in · ${(i.sent || 0)} out</b></div></div>` +
      card(actRow('refresh', K.green, 'Sync now', '', 'syncNow', ''));
  }
  return top('PC app') + card(tg('syncOn', 'display', K.indigo, 'Sync with my PC', 'The Windows app tracks what plays on your PC (Spotify, Chrome, any player) and both keep the same history.')) +
    (U.S.syncOn ? `<div class="box"><h4>${IC.link} Pairing code</h4><div class="kpi"><b style="letter-spacing:.12em">${esc(i.code || U.S.syncCode || '')}</b></div><div class="drow"><span>This phone</span><b>${esc(i.ip || '–')}:${esc(String(i.port || 8765))}</b><span>Last sync</span><b>${i.last ? ago(i.last) + (i.dev ? ' · ' + esc(i.dev) : '') : 'not yet'}</b><span>Plays</span><b>${(i.got || 0)} in · ${(i.sent || 0)} out</b></div></div>` + card(actRow('refresh', K.orange, 'New code', 'The PC asks again', 'syncNewCode', '')) : '') +
    note('1. Install the Windows app (Liquid Stats Setup.exe from the GitHub releases). 2. Phone and PC on the same Wi-Fi. 3. The PC finds this phone by itself and asks for the code above. Plays are matched, so nothing counts twice.'); };
P.you = () => top('You & look') + card(field('Your name', 'Shown on Home and on Wrapped.', 'name', 'Ai'),
    actRow('user', K.pink, U.ST.photo ? 'Change photo' : 'Add a photo', '', 'pickPhoto', ''), ...(U.ST.photo ? [actRow('trash', K.gray, 'Remove photo', '', 'removePhoto', '')] : [])) +
  card(tg('gami', 'trophy', K.yellow, 'Levels, badges & challenges', 'XP for every play, a daily challenge, 24 badges.'), seg('Week starts on', 'weekStart', ['Sunday', 'Monday']), tg('hour24', 'clock', K.blue, '24-hour clock'), tg('reduceMotion', 'spark', K.gray, 'Less motion', 'Calmer animations and Wrapped.')) +
  (PC() ? '' : head('Haptics') + card(tg('haptic', 'hand', K.pink, 'Haptics', 'Small vibrations when you tap, switch and swipe. Off = none at all.'), seg('Strength', 'hapticStrength', ['Light', 'Medium', 'Strong'])));
P.online = () => top('Details from the internet') + card(tg('online', 'globe', K.blue, 'Look up details', 'Covers when an app gives none, artist pictures, genres, release dates, tempo (BPM) from iTunes and Deezer. Only the song, artist and album names are sent.'), tg('wifiOnly', 'wifi', K.green, 'Only on Wi-Fi'), tg('previews', 'play', K.pink, '30-second previews', 'A Preview button on song pages.')) +
  note('Genres, the mood mix and artist pictures need this. Your history itself never leaves your phone.');
const NEW10 = ['New: players your phone forgot to announce are found through their music notification, one listen is never split in two by a moment of "no state", and Copy diagnostics says why a song counted or was left out', 'Liquid Stats 10: a listening tracker for every music app on your phone (and your PC), with a Liquid Glass look', 'Accurate: real listening time only (pauses, buffering and mute do not count), speed-aware, loops and replays told apart, a loop cap, frozen players and wrong lengths caught, two apps playing the same song counted once, nothing lost after a crash', 'Top songs, artists, albums, genres and apps for a day, week, month, year or all time, with rank changes and all-time positions', 'A page for every song, artist, album, genre and app: plays, time, completion, skips, loops, engagement, first and last heard, peak, trend, heatmap, when you play it', 'Insights: circadian rhythm, weekly pulse, listening quality score, mood mix, sessions, new to you, on repeat, streaks, forgotten favorites, personality, records, milestones, plus share cards in six themes', 'Wrapped for any period, an animated story of your music', 'Import from Spotify, Apple Music, Last.fm, YouTube Music, ListenBrainz, Tempo, Liquid Dark, Maloja, scrobbler.log and CSV; export to all of them', 'Choose which apps count (All on / All off), levels and badges, backups, widgets, the PC app with sync', 'Setup like Liquid Dark: Notification access with Back buttons, Run in the background, Allow background activity and auto launch', 'Updates like Liquid Dark: found within a second, downloaded by themselves, your GIF and OK'];
P.new = () => top("What's new") + `<div class="setcard">${NEW10.map(t => `<div class="setrow">${tile('star', K.yellow)}${tx('', esc(t))}</div>`).join('')}</div>`;
const FAQ = [['Which apps are tracked?', 'Every music app on your phone: Spotify, YouTube Music, Apple Music, Liquid Dark, SoundCloud, Deezer, JioSaavn, Poweramp… Video apps, browsers, chats, podcasts and audiobooks are not, unless you turn them on in More › Apps to track.'],
  ['How is a play counted?', 'A play counts when you heard at least 30% of the song (or 30 seconds), like Tempo. Choose Last.fm\'s rule (half or 4 minutes) in More › Counting. Pauses, buffering and mute never count as listening.'],
  ['What about songs on repeat?', 'Every time a song starts over by itself it is a new play, a loop. Going back to the start after hearing half of it is a replay. After your loop cap (10 by default) more loops in a row are kept but do not count.'],
  ['A song was missed', 'Finish all three Setup steps. Strict phones (OnePlus, OPPO, Realme, Xiaomi, Vivo, Samsung) stop apps in the background unless step 3 is done. The "Keep tracking" note helps too.'],
  ['Is my data sent anywhere?', 'No. Your history stays on your phone (and your PC if you pair it). Only if "Details from the internet" is on, song, artist and album names are looked up on iTunes and Deezer.'],
  ['How do updates work?', 'An open Liquid Stats checks for a new version every second (1000 ms), downloads it by itself and shows your update GIF with OK. OK opens Android\'s installer; your history and settings stay.']];
P.faq = () => top('Questions') + FAQ.map(([q, a]) => `<div class="box"><h4>${esc(q)}</h4><p class="tip" style="margin:0">${esc(a)}</p></div>`).join('');
P.about = () => top('About & credits') + `<div class="about">${pic('app-logo-pic', 'logo')}<h2>Liquid Stats</h2><p>Version ${esc(U.ST.version || '')} · MIT license</p></div>` +
  `<div class="box">${pic('credit-gif-pic', 'pic')}<h4>${IC.heart} Credits</h4><p class="credline">♥︎★ Ai Hoshino <span class="credheart" aria-hidden="true">♥️</span><img class="credstar" alt="" aria-hidden="true" src="credstar.png"></p><p class="tip" style="margin:0">Made with ♡ by <b>Ai Hoshino</b> ★. Listening math inspired by Tempo's ideas (not its code); Wrapped, the glass and the import formats come from Liquid Dark.</p></div>` +
  card(actRow('code', K.gray, 'Source code', esc(U.ST.repo || ''), 'url', 'https://github.com/' + (U.ST.repo || '')), actRow('list', K.blue, 'Copy diagnostics', 'For a bug report', 'copyLog', ''));

// ===================================================== rendering + navigation =====================================================
function pageHTML(key) {
  if (key.startsWith('item:')) { const i = key.indexOf(':', 5); return PG.detailPage(key.slice(5, i), key.slice(i + 1)); }
  return (P[key] || P.home)();
}
function afterRender(root) {
  root.querySelectorAll('[data-seg]').forEach(el => { const k = el.dataset.seg; window.glide(el, { initial: (k === 'expPeriod' ? XPERIODS.findIndex(p => p.id === (U.expPeriod || 'all')) : U.S[k]) | 0, selector: 'button', magnify: false, onChange: i => { if (k === 'expPeriod') { U.expPeriod = XPERIODS[i].id; return; } if (U.S[k] !== i) { put(k, i); buzz('tick'); settingChanged(k); } } }); });
  root.querySelectorAll('[data-pseg]').forEach(el => window.glide(el, { initial: Math.max(0, PG.PER.findIndex(p => p[0] === U.period)), selector: 'button', magnify: false, onChange: i => { const p = PG.PER[i][0]; if (p !== U.period) { U.period = p; U.ref = Date.now(); put('period', p); buzz('tick'); rerender(true); } } }));
  root.querySelectorAll('input[type=range]').forEach(fill);
  if (U.S.online && root.querySelector('[data-open]')) askMeta(root);
}
function fill(r) { const p = (r.value - r.min) / (r.max - r.min) * 100; r.style.setProperty('--p', p + '%'); }
function renderTab() { const m = $('#main'); m.innerHTML = pageHTML(TABS[tab][0]); m.scrollTop = 0; afterRender(m); }
function push(key) {
  const el = document.createElement('div'); el.className = 'screen sub'; el.innerHTML = pageHTML(key);
  $('#app').insertBefore(el, $('.tabbar')); stack.push({ key, el }); afterRender(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
}
function back() {
  if (document.getElementById('wrapstage')) { const x = document.querySelector('#wrapstage [data-wr=close]'); if (x) x.click(); return true; }
  if ($('#sheet').classList.contains('open')) { if (!sheetLocked) closeSheet(); return true; }
  if (!stack.length) { if (tab !== 0) { setTab(0); return true; } return false; }
  const s = stack.pop(); s.el.classList.add('out'); setTimeout(() => s.el.remove(), 320); rerender(true);
  return true;
}
window.lnBack = () => back();
function setTab(i) { while (stack.length) stack.pop().el.remove(); tab = i; bar && bar.set(i, true); renderTab(); }
/** a setting that changes how the history is read: read it again */
function settingChanged(k) {
  if (['mergeVersions', 'mergeLive', 'splitArtists', 'aliases', 'hidden'].includes(k)) { applyOpts(); rerender(); }
  if (['weekStart', 'hour24', 'gami'].includes(k)) rerender();
}

// ===================================================== details found online (covers, genres…) =====================================================
const asked = new Set();
function askMeta(root) {
  const want = [];
  root.querySelectorAll('[data-open]').forEach(el => {
    const kind = el.dataset.open, key = el.dataset.key; if (asked.has(kind + key) || want.length > 24 || (kind !== 'song' && kind !== 'artist' && kind !== 'album')) return;
    const p = DB.plays.findLast ? DB.plays.findLast(x => kindKey(kind, x) === key) : null; if (!p) return;
    asked.add(kind + key); want.push({ kind, a: kind === 'album' ? (p.aa || p.a) : p.a, t: p.t, al: p.al });
  });
  if (want.length) act('meta', JSON.stringify(want));
}
function kindKey(kind, p) { const i = PG.infoOf(p); return kind === 'song' ? i.song : kind === 'album' ? i.album : i.artists[0]; }

// ===================================================== import / export =====================================================
async function importFiles(list) {
  let rows = [], kinds = new Set(), bad = 0;
  for (const [i, f] of list.entries()) {
    U.importing = `Reading ${f.name} (${i + 1} of ${list.length})…`; rerender(true);
    try {
      const bytes = new Uint8Array(await (await fetch((U.ST.base || '') + 'picked/' + f.i)).arrayBuffer());
      for (const ff of await filesOf(f.name, bytes)) { try { const r = parseFile(ff.text, ff.name); if (r.rows.length) { rows = rows.concat(r.rows); kinds.add(r.format); } } catch (e) { bad++; } }
    } catch (e) { bad++; }
  }
  U.importing = null; offerImport(rows, [...kinds].join(', '), bad);
}
function offerImport(rows, from, bad) {
  const pl = plan(rows);
  if (!pl.rows.length) { rerender(true); toast(rows.length ? 'All of it is already here' : bad ? 'No plays found in these files' : 'Nothing to import'); return; }
  U.pendingImport = pl.rows;
  openSheet(`<h3>${plural(pl.rows.length, 'new play')}</h3><p>From ${esc(from || 'your files')}: ${new Date(pl.from).toLocaleDateString()} to ${new Date(pl.to).toLocaleDateString()}.${pl.dup ? ` ${plural(pl.dup, 'play')} you already have ${pl.dup === 1 ? 'is' : 'are'} skipped.` : ''}</p>
    <div class="stack"><button class="btn" style="--b:${K.green}" data-act="importGo">Import</button><button class="btn ghost" data-act="closeSheet">Not now</button></div>`);
}
function importGo() {
  const rows = U.pendingImport || []; U.pendingImport = null; closeSheet(); let n = 0;
  for (let i = 0; i < rows.length; i += 2000) n += +act('importRows', JSON.stringify({ rows: rows.slice(i, i + 2000).map(r => ({ ...r, fl: (r.fl | 0) | F_IMPORTED })), dev: 'import' })) || 0;
  if (MOCK) { upsert(rows.map(r => ({ ...r, fl: (r.fl | 0) | F_IMPORTED }))); n = rows.length; }
  toast(n ? 'Imported ' + plural(n, 'play') + ' ♡' : 'Nothing new'); buzz('ok'); if (!MOCK) loadData(); else rerender(true);
}
async function lastfm() {
  const u = ($('#lfu') || {}).value || '', k = ($('#lfk') || {}).value || ''; if (!u.trim() || !k.trim()) { toast('Type your user name and API key'); return; }
  ls('ls.lfu', u.trim()); ls('ls.lfk', k.trim());
  try { const rows = await lastfmUser(u.trim(), k.trim(), (d, n) => { U.importing = `Last.fm: page ${d} of ${n}…`; rerender(true); }); U.importing = null; offerImport(rows, 'Last.fm', 0); }
  catch (e) { U.importing = null; rerender(true); toast('Last.fm: ' + (e.message || 'could not connect')); }
}
function doExport(id) {
  const f = exportFile(id, U.expPeriod || 'all', U.S.name || '');
  if (!f || !f.count) { toast('No plays in that period'); return; }
  act('saveFile', JSON.stringify(f.b64 ? { name: f.name, mime: f.mime, b64: f.b64 } : { name: f.name, mime: f.mime, text: f.text }));
}

// ===================================================== Wrapped =====================================================
async function openWrapped() {
  const per = U.period, r = per === 'all' ? range('all') : range(per, U.ref, U.S.weekStart | 0), A = stats(r.from, r.to), T = PG.tops(r.from, r.to);
  const find = (list, e) => list.find(x => x.id === e.id) || list.find(x => esc(x.name) === e.name);
  const cover = (kind, e) => { const x = kind === 'artist' ? find(T.artists, e) : kind === 'album' ? find(T.albums, e) : find(T.songs, e); return { url: x && x.art ? artUrl(x.art) : '', g: gradOf((e && e.name) || '') }; };
  const label = per === 'all' ? 'All time' : periodLabel(per, U.ref, U.S.weekStart | 0);
  const M = wrappedModel(A, { label, period: per, cover, name: (U.S.name || '').trim(), seen: per === 'all' ? null : seenBefore(r.from) });
  try { await prepareArt(M, { maxMs: 2500 }); } catch (e) { }
  buzz('ok');
  playWrapped(document.body, M, { reduced: !!U.S.reduceMotion, onClose: () => rerender() });
}

// ===================================================== the menu on an item page (rename, merge, hide) =====================================================
function itemMenu(kind, key) {
  const name = kind === 'genre' || kind === 'app' ? key : (PG.nameOfItem(kind, key) || key);
  openSheet(`<h3>${esc(name)}</h3><p>Change how it shows in your stats. Your plays themselves stay as they are.</p>
    ${kind === 'song' || kind === 'artist' || kind === 'album' ? `<div class="setrow col">${tx('Rename', 'Everywhere in Liquid Stats.')}<input class="field" id="rn" value="${esc(name)}"></div>
    <div class="stack"><button class="btn" style="--b:${K.blue}" data-act="rename" data-arg="${kind}|${esc(key)}">Save the name</button></div>
    <div class="setrow col" style="margin-top:12px">${tx('Merge into another ' + kind, 'Type a few letters, then pick the one it really is.')}<input class="field" id="mq" placeholder="Search ${kind}s"></div><div id="mres"></div>` : ''}
    <div class="stack" style="margin-top:12px"><button class="btn ghost" style="--b:${K.red}55" data-act="hideItem" data-arg="${kind}|${esc(key)}">Hide from stats</button><button class="btn ghost" data-act="closeSheet">Close</button></div>`);
  const q = $('#mq'); if (q) q.oninput = () => {
    const v = q.value.trim().toLowerCase(), r = range('all'), T = PG.tops(r.from, r.to)[kind + 's'] || [];
    $('#mres').innerHTML = v.length < 2 ? '' : `<div class="setcard">${T.filter(e => e.id !== key && (e.name + ' ' + e.sub).toLowerCase().includes(v)).slice(0, 8).map(e => `<button class="setrow" data-act="merge" data-arg="${kind}|${esc(key)}|${esc(e.id)}">${tx(e.name, esc(e.sub))}<span class="chev">${IC.chev}</span></button>`).join('')}</div>`;
  };
}
function aliases() { try { return JSON.parse(U.S.aliases || '{}'); } catch (e) { return {}; } }
function hiddenList() { try { return JSON.parse(U.S.hidden || '[]'); } catch (e) { return []; } }

// ===================================================== actions =====================================================
function doAct(a, arg) {
  if (guideAct(a, arg)) return;
  if (a === 'open' && GPIC[arg] && !stepDone(arg)) return showGuide(arg);   // the guide first, then Settings
  switch (a) {
    case 'closeSheet': closeSheet(); break;
    case 'pprev': U.ref = PG.shiftRef(-1); buzz('tick'); rerender(true); break;
    case 'pnext': U.ref = PG.shiftRef(1); buzz('tick'); rerender(true); break;
    case 'seeAll': U.topKind = arg; setTab(1); break;
    case 'topKind': U.topKind = arg; U.topQuery = ''; buzz('tick'); rerender(true); break;
    case 'topSort': U.topSort = U.topSort === 'time' ? 'plays' : 'time'; buzz('tick'); rerender(true); break;
    case 'histFilter': U.histFilter = arg; U.histShown = 150; buzz('tick'); rerender(true); break;
    case 'histApp': U.histApp = arg; U.histShown = 150; buzz('tick'); rerender(true); break;
    case 'histDates': U.histFrom = U.histTo = ''; rerender(true); break;
    case 'histMore': U.histShown += 300; rerender(true); break;
    case 'dper': U.detailPeriod = arg; buzz('tick'); rerender(true); break;
    case 'play': { const h = PG.playSheet(arg); if (h) openSheet(h); break; }
    case 'delPlay': act('deletePlays', JSON.stringify([arg])); upsert([{ id: arg, del: 1 }]); closeSheet(); toast('Play deleted'); rerender(); break;
    case 'editPlay': { const p = DB.byId.get(arg); if (!p) break;
      openSheet(`<h3>Edit this play</h3><div class="setrow col">${tx('Title', '')}<input class="field" id="et" value="${esc(p.t)}"></div><div class="setrow col">${tx('Artist', '')}<input class="field" id="ea" value="${esc(p.a)}"></div><div class="setrow col">${tx('Album', '')}<input class="field" id="eal" value="${esc(p.al)}"></div><div class="stack"><button class="btn" data-act="savePlay" data-arg="${esc(arg)}">Save</button><button class="btn ghost" data-act="closeSheet">Cancel</button></div>`); break; }
    case 'savePlay': { const o = { id: arg, t: $('#et').value.trim(), a: $('#ea').value.trim(), al: $('#eal').value.trim() }; if (!o.t || !o.a) { toast('Title and artist are needed'); break; } act('editPlay', JSON.stringify(o)); upsert([o]); closeSheet(); toast('Saved'); rerender(); break; }
    case 'itemMenu': { const i = String(arg).indexOf('|'); itemMenu(arg.slice(0, i), arg.slice(i + 1)); break; }
    case 'rename': { const i = arg.indexOf('|'), kind = arg.slice(0, i), key = arg.slice(i + 1), v = ($('#rn') || {}).value || ''; const al = aliases(); al[kind] = al[kind] || {}; if (v.trim()) al[kind][key] = v.trim(); else delete al[kind][key]; put('aliases', JSON.stringify(al)); applyOpts(); closeSheet(); toast('Renamed'); rerender(); break; }
    case 'merge': { const [kind, from, to] = arg.split('|'); const al = aliases(); al[kind + 'To'] = al[kind + 'To'] || {}; al[kind + 'To'][from] = to; put('aliases', JSON.stringify(al)); applyOpts(); closeSheet(); toast('Merged'); back(); break; }
    case 'unalias': { const [kind, k, how] = arg.split('|'); const al = aliases(), m = al[how === 'merge' ? kind + 'To' : kind]; if (m) delete m[k]; put('aliases', JSON.stringify(al)); applyOpts(); rerender(true); break; }
    case 'hideItem': { const i = arg.indexOf('|'), kind = arg.slice(0, i), key = arg.slice(i + 1), h = hiddenList(); const id = kind + ':' + key; if (!h.includes(id)) h.push(id); put('hidden', JSON.stringify(h)); applyOpts(); closeSheet(); toast('Hidden (More › Names & merging to show it again)'); if (stack.length) back(); else rerender(); break; }
    case 'unhide': { put('hidden', JSON.stringify(hiddenList().filter(x => x !== arg))); applyOpts(); rerender(true); break; }
    case 'preview': { const au = U.audio || (U.audio = new Audio()); if (!au.paused && au.src === arg) { au.pause(); break; } au.src = arg; au.play().catch(() => toast('Could not play the preview')); break; }
    case 'share': openSheet(`<h3>Share card</h3><p>Pick a look.</p><div class="themes">${PG.THEMES.map((t, i) => `<button data-act="shareGo" data-arg="${arg}|${i}" style="background:linear-gradient(135deg,${t[1][0]},${t[1][1]});color:${t[3]}">${esc(t[0])}</button>`).join('')}</div>`); break;
    case 'shareGo': { const [kind, th] = arg.split('|'); const cv = PG.drawCard(kind, +th); closeSheet(); act('shareImage', JSON.stringify({ name: 'Liquid Stats ' + kind + '.png', b64: cv.toDataURL('image/png').split(',')[1] })); if (MOCK) toast('Preview: the card is ready'); break; }
    case 'wrapped': openWrapped(); break;
    case 'setApp': { const [p, mode] = arg.split('|'); act('setApp', JSON.stringify({ p, mode })); buzz('tick'); U.apps = null; act('apps'); break; }
    case 'appsAll': { const shown = [...document.querySelectorAll('#applist [data-app]')].filter(r => r.style.display !== 'none').map(r => r.dataset.app); shown.forEach(p => act('setApp', JSON.stringify({ p, mode: arg }))); toast((arg === 'track' ? 'Tracking ' : 'Not tracking ') + plural(shown.length, 'app')); U.apps = null; act('apps'); break; }
    case 'setupAgain': gLater.clear(); rsIgnore = false; put('setupDone', false); ls('ls.bgActDone', ''); autoGuide(); break;
    case 'pickFiles': act('pickFiles'); break;
    case 'lastfm': lastfm(); break;
    case 'importGo': importGo(); break;
    case 'export': doExport(arg); break;
    case 'backupNow': act('backupNow'); toast('Backing up…'); break;
    case 'syncNewCode': act('syncNewCode'); rerender(true); break;
    case 'syncNow': act('syncNow'); toast('Syncing…'); setTimeout(() => rerender(true), 3000); break;
    case 'pickPhoto': act('pickPhoto'); break;
    case 'removePhoto': act('removePhoto'); break;
    case 'copyLog': act('list', act('log')); toast('Copied'); break;
    case 'deleteAll': openSheet(`<h3>Delete all history?</h3><p>Every play on this phone goes (${plural(DB.plays.length, 'play')}). Backups in Downloads stay. This cannot be undone.</p><div class="stack"><button class="btn" style="--b:${K.red}" data-act="deleteAllGo">Delete everything</button><button class="btn ghost" data-act="closeSheet">Keep it</button></div>`); break;
    case 'deleteAllGo': act('deleteAll'); load([], 0); closeSheet(); toast('History deleted'); rerender(true); break;
    case 'checkUpdate': act('checkUpdate'); toast('Checking…'); break;
    case 'install': case 'retryUpdate': act(a); break;
    case 'popupOk': act('seenPopup', arg); closeSheet(); break;
    case 'url': act('url', arg); break;
    case 'open': act('open', arg); break;
    case 'ask': act('ask', arg); break;
    default: act(a, arg);
  }
}

// ===================================================== taps, switches, sliders =====================================================
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tg],[data-go],[data-act],[data-back],[data-open],[data-app],[data-pm],[data-sw],#sheet .scrim');
  if (!t) return;
  if (t.matches('#sheet .scrim')) { if (!sheetLocked) closeSheet(); return; }
  if (t.dataset.back) { buzz('tick'); return back(); }
  if (t.dataset.tg) { const k = t.dataset.tg, tgl = t.querySelector('.toggle'); put(k, !U.S[k]); tgl.classList.toggle('on', !!U.S[k]); tgl.classList.remove('lq-on'); void tgl.offsetWidth; tgl.classList.add('lq-on'); buzz('tick'); settingChanged(k); if (k === 'trackUnknown') { U.apps = null; act('apps'); } if (k === 'syncOn') rerender(); return; }
  if (t.dataset.app) { const p = t.dataset.app, tgl = t.querySelector('.toggle'), on = !tgl.classList.contains('on'); const d = act('setApp', JSON.stringify({ p, mode: on ? 'track' : 'block' })); tgl.classList.toggle('on', d === '0' || (MOCK && on)); tgl.classList.remove('lq-on'); void tgl.offsetWidth; tgl.classList.add('lq-on'); buzz('tick'); return; }
  if (t.dataset.go) { buzz('tap'); return push(t.dataset.go); }
  if (t.dataset.open) { buzz('tap'); U.detailPeriod = 'all'; if ($('#sheet').classList.contains('open')) closeSheet(); return push('item:' + t.dataset.open + ':' + t.dataset.key); }
  if (t.dataset.pm) { const r = t.parentNode.querySelector('input[type=range]'); r.value = +r.value + +t.dataset.pm; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); buzz('tick'); return; }
  if (t.dataset.sw != null && t.parentNode.dataset.segw) { const k = t.parentNode.dataset.segw, i = +t.dataset.sw; if (k === 'expPeriod') U.expPeriod = XPERIODS[i].id; else { put(k, i); settingChanged(k); } t.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === t)); buzz('tick'); return; }
  if (t.dataset.act) { buzz('tap'); return doAct(t.dataset.act, t.dataset.arg); }
});
let rgT = 0, qT = 0;
document.addEventListener('input', e => {
  const r = e.target;
  if (r.dataset.rg) { fill(r); const k = r.dataset.rg, v = +r.value; U.S[k] = v; document.querySelectorAll(`[data-vl="${k}"]`).forEach(l => l.textContent = v + r.dataset.u); clearTimeout(rgT); rgT = setTimeout(() => put(k, v), 120); }
  if (r.dataset.fd) { clearTimeout(rgT); const k = r.dataset.fd; rgT = setTimeout(() => { put(k, r.value); if (k === 'name') rerender(); }, 400); }
  if (r.id === 'topq') { U.topQuery = r.value; const q = r.value.trim().toLowerCase(); document.querySelectorAll('#toplist [data-q]').forEach(x => { x.style.display = !q || x.dataset.q.includes(q) ? '' : 'none'; }); }
  if (r.id === 'histq') { U.histQuery = r.value; clearTimeout(qT); qT = setTimeout(() => { U.histShown = 150; rerender(true); const n = $('#histq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 350); }
  if (r.classList.contains('appsearch')) { const q = r.value.trim().toLowerCase(); document.querySelectorAll('#applist .setrow').forEach(x => { x.style.display = !q || x.textContent.toLowerCase().includes(q) ? '' : 'none'; }); }
});
document.addEventListener('change', e => { const r = e.target; if (r.id === 'hfrom' || r.id === 'hto') { U[r.id === 'hfrom' ? 'histFrom' : 'histTo'] = r.value; U.histShown = 150; rerender(true); } });

// ===================================================== what the phone tells the page =====================================================
let updD = null, updS = {};
window.lnEvent = (name, data) => {
  let d = data; try { if (typeof data === 'string') d = JSON.parse(data); } catch (e) { }
  switch (name) {
    case 'insets': document.documentElement.style.setProperty('--sat', d.top + 'px'); document.documentElement.style.setProperty('--sab', d.bottom + 'px'); break;
    case 'resume': U.ST = JSON.parse(LN.status()); U.S = JSON.parse(LN.get()); U.photoV = Date.now(); if (U.ST.listener) ls('ls.nlStage', '0'); rerender(); autoGuide(); break;
    case 'pics': {
      U.ST = JSON.parse(LN.status()); const ch = Array.isArray(d) ? d : [];
      document.querySelectorAll('[data-pic]').forEach(im => { const f = im.dataset.pic; if (!ch.includes(f)) return; if (hasPic(f)) { im.src = picUrl(f); im.style.display = ''; } else { im.removeAttribute('src'); im.style.display = 'none'; } });
      break; }
    case 'apps': U.apps = d; if (stack.length && stack[stack.length - 1].key === 'apps') rerender(true); break;
    case 'play': { const p = { ...d, src: d.pkg || d.src || '' }; upsert([p]); if (!stack.length) rerender(); break; }
    case 'now': U.now = Array.isArray(d) ? d : []; { const b = $('#nowbox'); if (b) b.innerHTML = PG.nowHtml(); } break;
    case 'reload': loadData(); break;
    case 'meta': if (d && d.k) { DB.meta.set(d.k, d.data || {}); const ak = d.data && d.data.art; if (ak) document.querySelectorAll(`img[data-ak="${CSS.escape(ak)}"]`).forEach(im => { im.src = artUrl(ak) + '?v=' + Date.now(); }); clearTimeout(window._mT); window._mT = setTimeout(() => rerender(), 1200); } break;
    case 'picked': { const l = Array.isArray(d) ? d : []; if (l.length) importFiles(l); break; }
    case 'sync': if (stack.length && stack[stack.length - 1].key === 'pc') rerender(); break;
    case 'update': updD = d; updS = {}; showCard('update', 0, () => { openSheet(`${pic('update-popup-gif-pic', 'pic')}<button class="btn ubtn" id="ubtn" data-act="install" disabled style="--p:0%;margin-top:14px">OK</button>`, true); if (updS.ready) window.lnEvent('updateReady'); else if (updS.failed) window.lnEvent('updateFailed'); else if (updS.pct) window.lnEvent('updateProgress', updS.pct); }); break;
    case 'updateProgress': { updS.pct = d; updS.failed = false; const b = $('#ubtn'); if (b) { if (b.dataset.act === 'retryUpdate') { b.disabled = true; b.textContent = 'OK'; b.dataset.act = 'install'; b.style.removeProperty('--c-green'); } b.style.setProperty('--p', d + '%'); } break; }   // the download fills the OK button itself
    case 'updateReady': { updS.ready = true; const b = $('#ubtn'); if (b) { b.disabled = false; b.style.removeProperty('--c-green'); b.style.setProperty('--p', '100%'); b.textContent = 'OK'; b.dataset.act = 'install'; }
      if (!updS.auto && !document.hidden) { updS.auto = true; act('installAuto'); }   // downloaded: Android's installer opens by itself (once); OK opens it again
      break; }
    case 'updateFailed': { updS.failed = true; const b = $('#ubtn'); if (b) { b.disabled = false; b.style.setProperty('--p', '100%'); b.style.setProperty('--c-green', 'var(--c-orange)'); b.textContent = 'Retry'; b.dataset.act = 'retryUpdate'; } break; }
    case 'noUpdate': toast('You have the newest version'); break;
    case 'toast': toast(String(d)); break;
    case 'popup': showCard('popup', 2, () => openSheet(`${pic('notification-popup-gif-pic', 'pic')}${d.message ? `<p>${esc(d.message)}</p>` : ''}<button class="btn" data-act="popupOk" data-arg="${d.stamp}">OK</button>`)); break;
  }
};

// ===================================================== start =====================================================
function start() {
  const app = $('#app');
  app.insertAdjacentHTML('beforeend', `<div class="screen" id="main"></div>
    <nav class="tabbar">${TABS.map(([k, l, ic, c]) => `<button class="tab" style="--tc:${c}" data-tab="${k}">${IC[ic] || ''}<span>${l}</span></button>`).join('')}</nav>
    <div id="sheet"><div class="scrim"></div><div class="sheetbox"></div></div><div id="toast"></div>`);
  if (!U.ST.listener) tab = 4;   // first time: More, with Setup on top (and its card)
  bar = window.glide($('.tabbar'), { initial: tab, selector: '.tab', onChange: i => { if (i !== tab || stack.length) { buzz('tick'); setTab(i); } } });
  renderTab();
  if (hasPic('splash-pic')) { const sp = document.createElement('div'); sp.id = 'splash'; sp.innerHTML = pic('splash-pic'); app.appendChild(sp); setTimeout(() => { sp.style.opacity = 0; setTimeout(() => { sp.remove(); runCards(); }, 450); }, 1600); }
  act('ready'); act('apps');
  loadData();
  autoGuide();
  setInterval(() => { if (!document.hidden) act('pollPics'); }, 1000);   // your uploads, and a new version, show within a second or two while the app is open
  setInterval(() => { if (!document.hidden && tab === 0 && !stack.length && U.ready) { try { U.now = JSON.parse(act('now') || '[]'); } catch (e) { } const b = $('#nowbox'); if (b) b.innerHTML = PG.nowHtml(); } }, 1000);
}
start();
