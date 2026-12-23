// Liquid Stats for Windows: the phone's screens (desktop/app = app/src/main/assets/ui, copied by the Windows build) on top of
// a local history, the same tracker as the phone (lib/tracker.cjs) fed by Windows' media sessions (lib/smtc.ps1), and sync with the phone.
'use strict';
const { app, BrowserWindow, protocol, ipcMain, dialog, shell, clipboard, Tray, Menu, nativeImage, net } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), { spawn } = require('child_process');
const { Tracker, row, ST_PLAYING, ST_PAUSED, ST_STOPPED, ST_WAITING } = require('./lib/tracker.cjs');
const { Store } = require('./lib/store.cjs');
const Sync = require('./lib/sync.cjs');

let INFO = {}; try { INFO = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8')); } catch { }
const REPO = INFO.repo || '', BRANCH = INFO.branch || 'main', BUILD = INFO.build || 0, VERSION = require('./package.json').version.replace(/\.0$/, '');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
protocol.registerSchemesAsPrivileged([{ scheme: 'ls', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

const DATA = () => app.getPath('userData');
const ART = () => path.join(DATA(), 'art');   // artist pictures you chose (art/KEY.me: a photo, a GIF or the cover inside a music file)
let win = null, tray = null, store = null, tracker = null, helper = null, quitting = false;
const log = []; const L = m => { log.push(new Date().toISOString() + ' ' + m); if (log.length > 400) log.shift(); };

// ---------------- settings (the same names as on the phone) ----------------
const DEF = { track: true, trackUnknown: false, allow: '', block: '', podcasts: false, tidy: true, countRule: 0, minPlay: 30, keepSec: 5, loopCap: 10, muteStop: true, keepAlive: false,
  name: '', gami: true, weekStart: 1, sortBy: 0, period: 'week', hour24: false, reduceMotion: false, online: true, wifiOnly: false, previews: true, aliases: '{}', hidden: '[]',
  mergeVersions: true, mergeLive: false, splitArtists: true, syncOn: true, syncCode: '', syncPort: 8765, autoBackup: 2, lastBackup: 0, setupDone: true, seenPopup: 0, seenSplash: 0,
  haptic: false, hapticStrength: 1, firstRun: 0, phoneIp: '', syncLast: 0, syncDev: '', syncGot: 0, syncSent: 0, phoneSeq: 0, sentSeq: 0, apps: '{}' };
let S = { ...DEF };
const sPath = () => path.join(DATA(), 'settings.json');
function loadS() { try { S = { ...DEF, ...JSON.parse(fs.readFileSync(sPath(), 'utf8')) }; } catch { } if (!S.firstRun) S.firstRun = Date.now(); }
let sT = 0; function saveS() { clearTimeout(sT); sT = setTimeout(() => { try { fs.writeFileSync(sPath(), JSON.stringify(S)); } catch (e) { L('settings: ' + e); } }, 300); }
function put(k, v) { S[k] = v; saveS(); if (['countRule', 'minPlay', 'keepSec', 'loopCap'].includes(k)) applyRules(); if (k === 'syncOn' || k === 'syncCode') Sync.kick(); }
function applyRules() { if (!tracker) return; tracker.countRule = S.countRule | 0; tracker.countMs = (S.minPlay | 0) * 1000; tracker.keepMs = (S.keepSec | 0) * 1000; tracker.loopCap = S.loopCap | 0; }

// ---------------- which apps count (like the phone: browsers and video start off) ----------------
const OFF_BY_DEFAULT = /chrome|msedge|edge|firefox|opera|brave|vivaldi|arc\b|youtube|netflix|primevideo|disney|twitch|vlc|mpc-hc|potplayer|whatsapp|telegram|discord|teams|zoom|skype/i;
const appsMap = () => { try { return JSON.parse(S.apps || '{}'); } catch { return {}; } };
function appName(id) { const m = /!(.+)$/.exec(id) || /([^\\\/]+?)(?:\.exe)?$/i.exec(id); let n = m ? m[1] : id; n = n.replace(/^Microsoft\./, '').replace(/[._-]+/g, ' ').replace(/App$/, ''); return n.charAt(0).toUpperCase() + n.slice(1); }
/** 0 track, 1 do not, 2 waiting for you */
function decide(id) {
  const a = appsMap()[id]; if (a && a.d !== undefined && a.d !== 2) return a.d;
  if (OFF_BY_DEFAULT.test(id)) return 1;
  if (/spotify|music|itunes|deezer|tidal|amazon|soundcloud|foobar|musicbee|aimp|winamp|liquid|plexamp|youtubemusic|ytmusic/i.test(id)) return 0;
  return S.trackUnknown ? 0 : 2;
}
function seenApp(id) { const m = appsMap(); if (!m[id]) { m[id] = { n: appName(id), d: 2, plays: 0 }; S.apps = JSON.stringify(m); saveS(); } }
function appsJson() {
  const m = appsMap(), seen = Object.entries(m).map(([p, v]) => ({ p, n: v.n || appName(p), d: decide(p), plays: v.plays || 0, video: OFF_BY_DEFAULT.test(p), music: decide(p) === 0 }));
  return { installed: seen, seen: seen.filter(x => x.d === 2) };
}

// ---------------- the tracker, fed by Windows' media sessions ----------------
const t0 = Date.now(); const mono = () => Number(process.hrtime.bigint() / 1000000n);
const sess = new Map();   // id -> last line
function startTracker() {
  tracker = new Tracker(p => {
    const r = row(p, p.pkg); r.dev = 'pc';
    store.add([r], 'pc'); const m = appsMap(); if (m[p.pkg]) { m[p.pkg].plays = (m[p.pkg].plays | 0) + 1; S.apps = JSON.stringify(m); saveS(); }
    event('play', r); Sync.kick();
  }, wall => 'pc-' + wall.toString(36) + '-' + crypto.randomBytes(4).toString('hex'));
  applyRules();
  try { tracker.restore(JSON.parse(fs.readFileSync(path.join(DATA(), 'open.json'), 'utf8')), mono()); } catch { }
  setInterval(() => { const n = mono(), w = Date.now(); tracker.tick(n, w); try { fs.writeFileSync(path.join(DATA(), 'open.json'), JSON.stringify(tracker.snapshot(n, w))); } catch { } }, 3000);
  startHelper();
}
function startHelper() {
  if (process.platform !== 'win32') { L('not Windows: no media sessions'); return; }
  const ps1 = app.isPackaged ? path.join(process.resourcesPath, 'smtc.ps1') : path.join(__dirname, 'lib', 'smtc.ps1');
  helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], { windowsHide: true });
  let buf = '';
  helper.stdout.on('data', d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) try { line(JSON.parse(l)); } catch (e) { L('helper line: ' + e); } } });
  helper.stderr.on('data', d => L('helper: ' + d.toString().slice(0, 300)));
  helper.on('exit', c => { L('helper stopped ' + c); helper = null; if (!quitting) setTimeout(startHelper, 3000); });   // started again by itself
}
function line(o) {
  const now = mono(), wall = Date.now(), id = String(o.id || '');
  if (!id) return;
  if (o.gone) { tracker.gone(id, now, wall); sess.delete(id); pushNow(); return; }
  seenApp(id);
  if (!S.track || decide(id) !== 0) { if (sess.has(id)) { tracker.gone(id, now, wall); sess.delete(id); } if (decide(id) === 2) event('apps', appsJson()); return; }
  const old = sess.get(id) || {}; sess.set(id, o);
  const song = !!o.title && (S.podcasts || !/video/i.test(o.kind || '') || !!o.artist);
  if (o.title !== old.title || o.artist !== old.artist || o.album !== old.album || o.dur !== old.dur) tracker.meta(id, id, song, tidy(o.title), tidy(o.artist), o.album, o.albumArtist, o.dur > 0 ? o.dur : 0, '', now, wall);
  const st = o.status === 4 ? ST_PLAYING : o.status === 5 ? ST_PAUSED : o.status === 2 || o.status === 1 ? ST_WAITING : ST_STOPPED;   // Changing and Opened are 'no news' (between songs), not 'stopped' (same rule as the phone)
  const posAt = o.at > 0 ? now - Math.max(0, wall - o.at) : now;
  tracker.state(id, id, st, o.pos >= 0 ? o.pos : -1, posAt, o.rate > 0 ? o.rate : 1, now, wall);
  pushNow();
}
const tidy = s => !S.tidy ? String(s || '') : String(s || '').replace(/\s*[\(\[](official( music)? video|official audio|lyrics?( video)?|visuali[sz]er|audio|mv|hd|4k)[\)\]]/ig, '').replace(/\s+-\s+Topic$/i, '').trim();
function pushNow() { event('now', tracker.nowList(mono()).map(x => ({ ...x, pkg: x.pkg, app: appName(x.pkg) }))); }

// ---------------- pictures from the repo (the same folders as the phone), new ones within a second ----------------
let pics = {}, picBusy = false;
async function pollPics() {
  if (!REPO || picBusy) return; picBusy = true;
  try {
    const r = await net.fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/pics.json?t=${Date.now() >> 10}`); if (!r.ok) return;
    // pics.py writes each picture's name as 'file' (reading only 'name' left every picture, the credits GIF too, empty on the PC)
    const f = (await r.json()).folders || {}, changed = [];
    for (const [d, v] of Object.entries(f)) { const st = (v && v.stamp) || 0; if ((pics[d] || {}).stamp !== st) { pics[d] = { name: v.file || v.name, stamp: st }; changed.push(d); } }
    for (const d of Object.keys(pics)) if (!f[d]) { delete pics[d]; changed.push(d); }
    if (changed.length) event('pics', changed);
  } catch { } finally { picBusy = false; }
}
async function picBytes(folder) {
  const p = pics[folder]; if (!p) return null;
  const file = path.join(DATA(), 'pics', folder + '-' + p.stamp + path.extname(p.name || '.png'));
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const r = await net.fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${folder}/${encodeURIComponent(p.name)}`); if (!r.ok) return null;
  const b = Buffer.from(await r.arrayBuffer()); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b); return b;
}

// ---------------- updates: found within a second while the window is open, downloaded by itself, your GIF + OK ----------------
let upd = { state: 'none', build: 0, file: '' }, updBusy = false;
async function checkUpdate(manual) {
  if (!REPO || updBusy || upd.state === 'downloading' || upd.state === 'ready') { if (manual && upd.state === 'none') event('noUpdate', {}); return; }
  updBusy = true;
  try {
    const vr = await net.fetch(`https://github.com/${REPO}/releases/download/latest/windows-version.txt?t=${Date.now() >> 10}`);
    const newest = vr.ok ? parseInt((await vr.text()).trim(), 10) || 0 : 0;
    if (!(newest > BUILD)) { if (manual) event('noUpdate', {}); return; }   // this build or older: nothing to do
    const shaR = await net.fetch(`https://github.com/${REPO}/releases/download/latest/Liquid-Stats-Setup.exe.sha256?t=${Date.now() >> 10}`);
    const sha = shaR.ok ? (await shaR.text()).trim().split(/\s+/)[0] : ''; if (!sha) return;
    upd = { state: 'downloading', sha, file: path.join(os.tmpdir(), 'Liquid-Stats-Setup-' + sha.slice(0, 10) + '.exe') }; event('update', { sha });
    const d = await net.fetch(`https://github.com/${REPO}/releases/download/latest/Liquid-Stats-Setup.exe`); if (!d.ok) throw new Error('download ' + d.status);
    const total = +d.headers.get('content-length') || 0, chunks = []; let got = 0, lastPct = -1; const rd = d.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; const pct = total ? Math.floor(got * 100 / total) : 50; if (pct !== lastPct) { lastPct = pct; event('updateProgress', pct); } }
    const buf = Buffer.concat(chunks.map(c => Buffer.from(c)));
    if (crypto.createHash('sha256').update(buf).digest('hex') !== sha) throw new Error('checksum');
    fs.writeFileSync(upd.file, buf); upd.state = 'ready'; event('updateReady', {});
  } catch (e) { L('update: ' + e); if (upd.state === 'downloading') { upd.state = 'failed'; event('updateFailed', {}); } }
  finally { updBusy = false; }
}
function install() { if (upd.state !== 'ready') return; quitting = true; spawn(upd.file, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref(); setTimeout(() => app.quit(), 400); }

// ---------------- what the page asks (window.LN, the same as on the phone) ----------------
let picked = [];
function status() {
  return { access: true, listener: true, running: !!helper || process.platform !== 'win32', version: VERSION, build: BUILD, repo: REPO, maker: 'PC', model: os.hostname(), sdk: 99, notif: true, battery: true, install: true,
    restricted: 'allowed', photo: fs.existsSync(path.join(DATA(), 'photo.png')), base: '', count: store.count(), backups: true, autostart: app.getLoginItemSettings().openAtLogin, dev: 'pc',
    pics: Object.fromEntries(Object.entries(pics).map(([k, v]) => [k, v.stamp])) };
}
function action(a, arg) {
  switch (a) {
    case 'ready': case 'now': return JSON.stringify(tracker ? tracker.nowList(mono()) : []);
    case 'apps': setTimeout(() => event('apps', appsJson()), 0); return '';
    case 'setApp': { const o = JSON.parse(arg), m = appsMap(); m[o.p] = { ...(m[o.p] || { n: appName(o.p) }), d: o.mode === 'track' ? 0 : 1 }; S.apps = JSON.stringify(m); saveS(); return String(m[o.p].d); }
    case 'importRows': { const o = JSON.parse(arg); const n = store.add(o.rows || [], o.dev || 'import'); Sync.kick(); return String(n); }
    case 'editPlay': store.edit(JSON.parse(arg)); Sync.kick(); return '';
    case 'deletePlays': store.del(JSON.parse(arg)); Sync.kick(); return '';
    case 'deleteAll': store.clear(); return '';
    case 'pickFiles': dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }).then(r => { if (r.canceled) return; picked = r.filePaths; event('picked', picked.map((f, i) => ({ i, name: path.basename(f) }))); }); return '';
    case 'saveFile': { const o = JSON.parse(arg); dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), o.name) }).then(r => { if (r.canceled) return; fs.writeFileSync(r.filePath, o.b64 ? Buffer.from(o.b64, 'base64') : o.text); event('toast', 'Saved ' + path.basename(r.filePath)); }); return ''; }
    case 'shareImage': { const o = JSON.parse(arg); const f = path.join(app.getPath('pictures'), o.name); fs.writeFileSync(f, Buffer.from(o.b64, 'base64')); shell.showItemInFolder(f); event('toast', 'Saved to Pictures'); return ''; }
    case 'backupNow': backup(true); return '';
    case 'artistPics': { try { return JSON.stringify(fs.readdirSync(ART()).filter(n => n.endsWith('.me')).map(n => n.slice(0, -3))); } catch { return '[]'; } }
    case 'artistPic': {   // {key, mode: image | song | remove}: your photo or GIF, or the cover inside a music file
      let o = {}; try { o = JSON.parse(arg); } catch { } const key = String(o.key || ''); if (!/^[0-9a-zA-Z_.-]{4,80}$/.test(key)) return '';
      const file = path.join(ART(), key + '.me');
      if (o.mode === 'remove') { try { fs.unlinkSync(file); } catch { } event('artChanged', { key, has: false }); return ''; }
      const song = o.mode === 'song';
      dialog.showOpenDialog(win, { filters: [song ? { name: 'Music files', extensions: ['mp3', 'flac', 'm4a', 'mp4', 'aac', 'alac', 'ogg', 'opus'] } : { name: 'Pictures and GIFs', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] }).then(r => {
        if (r.canceled || !r.filePaths[0]) return;
        try {
          const b = fs.readFileSync(r.filePaths[0]), pic = song ? require('./lib/cover.cjs').coverOf(b) : b;
          if (!pic || !pic.length) { event('toast', 'That song has no cover inside. Pick another one, or a picture.'); return; }
          if (pic.length > 12 * 1024 * 1024) { event('toast', 'That picture is too big (12 MB at most)'); return; }
          fs.mkdirSync(ART(), { recursive: true }); fs.writeFileSync(file, pic); event('artChanged', { key, has: true });
        } catch (e) { event('toast', 'Could not use that file'); }
      });
      return '';
    }
    case 'pickPhoto': dialog.showOpenDialog(win, { filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] }).then(r => { if (r.canceled) return; fs.copyFileSync(r.filePaths[0], path.join(DATA(), 'photo.png')); event('resume', {}); }); return '';
    case 'removePhoto': try { fs.unlinkSync(path.join(DATA(), 'photo.png')); } catch { } event('resume', {}); return '';
    case 'syncInfo': return JSON.stringify({ code: S.syncCode, ip: S.phoneIp, port: S.syncPort, last: S.syncLast, dev: S.syncDev, got: S.syncGot, sent: S.syncSent, pc: true, state: Sync.state() });
    case 'syncNow': Sync.kick(true); return '';
    case 'copy': clipboard.writeText(String(arg || '')); return '';
    case 'log': return log.join('\n');
    case 'url': shell.openExternal(String(arg)); return '';
    case 'open': if (arg === 'downloads') shell.openPath(path.join(app.getPath('downloads'), 'Liquid Stats')); return '';
    case 'checkUpdate': checkUpdate(true); return '';
    case 'retryUpdate': upd.state = 'none'; checkUpdate(true); return '';
    case 'install': case 'installAuto': install(); return '';
    case 'seenPopup': put('seenPopup', +arg || 0); return '';
    case 'pollPics': pollPics(); if (!quitting && upd.state === 'none') checkUpdate(false); return '';
    case 'autostart': app.setLoginItemSettings({ openAtLogin: !!arg, args: ['--hidden'] }); return '';
    case 'meta': case 'buzz': case 'guide': case 'finish': case 'ask': return '';
    default: return '';
  }
}
function backup(manual) {
  try {
    const dir = path.join(app.getPath('downloads'), 'Liquid Stats'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'Liquid Stats backup ' + new Date().toISOString().slice(0, 10) + ' (PC).json');
    fs.writeFileSync(f, JSON.stringify({ app: 'liquid-stats', v: 1, made: Date.now(), dev: 'pc', plays: store.all() }));
    put('lastBackup', Date.now()); if (manual) event('toast', 'Backed up to Downloads › Liquid Stats');
  } catch (e) { L('backup: ' + e); if (manual) event('toast', 'Backup failed'); }
}
ipcMain.on('ln', (e, k, a, b) => {
  try {
    if (k === 'get') e.returnValue = JSON.stringify(S);
    else if (k === 'put') { let v = b; try { v = JSON.parse(b); } catch { } put(a, v); e.returnValue = ''; }
    else if (k === 'status') e.returnValue = JSON.stringify(status());
    else e.returnValue = action(a, b) || '';
  } catch (err) { L('ln ' + k + ' ' + a + ': ' + err); e.returnValue = ''; }
});
function event(name, data) { if (win && !win.isDestroyed()) win.webContents.executeJavaScript(`window.lnEvent && window.lnEvent(${JSON.stringify(name)}, ${JSON.stringify(JSON.stringify(data))})`).catch(() => { }); }

// ---------------- the page and its files ----------------
const UI = () => app.isPackaged ? path.join(__dirname, 'app') : (fs.existsSync(path.join(__dirname, 'app')) ? path.join(__dirname, 'app') : path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'ui'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
async function serve(req) {
  const u = new URL(req.url), p = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  const send = (b, type, code) => new Response(b, { status: code || 200, headers: { 'content-type': type || 'application/octet-stream', 'cache-control': 'no-store' } });
  if (p === 'db/dump') return send(JSON.stringify(store.dump()), 'application/json');
  if (p === 'meta/all') return send('{}', 'application/json');
  if (p.startsWith('pic/')) { const b = await picBytes(p.slice(4)); return b ? send(b, MIME[path.extname(pics[p.slice(4)].name || '').toLowerCase()] || 'image/png') : send('', 'text/plain', 404); }
  if (p.startsWith('picked/')) { const f = picked[+p.slice(7)]; return f ? send(fs.readFileSync(f)) : send('', 'text/plain', 404); }
  if (p === 'photo.png') { const f = path.join(DATA(), 'photo.png'); if (!fs.existsSync(f)) return send('', 'text/plain', 404); const b = fs.readFileSync(f); const t = b.slice(0, 3).toString() === 'GIF' ? 'image/gif' : b.slice(0, 4).toString() === 'RIFF' ? 'image/webp' : b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : 'image/png'; return send(b, t); }   // a GIF profile picture keeps moving
  if (p.startsWith('art/')) { const k = p.slice(4); const f = /^[0-9a-zA-Z_.-]{4,80}$/.test(k) ? path.join(ART(), k + '.me') : ''; if (!f || !fs.existsSync(f)) return send('', 'text/plain', 404); const b = fs.readFileSync(f); return send(b, b.slice(0, 3).toString() === 'GIF' ? 'image/gif' : b[0] === 0x89 ? 'image/png' : b.slice(0, 4).toString() === 'RIFF' ? 'image/webp' : 'image/jpeg'); }
  if (p.startsWith('icon/')) return send('', 'text/plain', 404);
  const f = path.join(UI(), p || 'index.html');
  if (!f.startsWith(UI()) || !fs.existsSync(f)) return send('', 'text/plain', 404);
  return send(fs.readFileSync(f), MIME[path.extname(f).toLowerCase()]);
}
const ICON = path.join(__dirname, 'build', 'icon.png');   // made by the build from app-logo-pic/; missing = no logo uploaded
function makeWindow(hidden) {
  win = new BrowserWindow({ width: 460, height: 900, minWidth: 380, minHeight: 600, backgroundColor: '#000000', title: 'Liquid Stats', show: !hidden, autoHideMenuBar: true,
    ...(fs.existsSync(ICON) ? { icon: ICON } : {}), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: false } });
  win.loadURL('ls://app/index.html');
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });   // the tracker keeps going in the tray
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}
function makeTray() {
  try {
    // your app logo, or (none uploaded yet) the program's own default icon
    tray = new Tray(fs.existsSync(ICON) ? nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }) : nativeImage.createEmpty());
    if (!fs.existsSync(ICON)) app.getFileIcon(process.execPath, { size: 'small' }).then(im => { try { tray.setImage(im); } catch (e) { } }).catch(() => { });
    tray.setToolTip('Liquid Stats: tracking what plays');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Liquid Stats', click: () => { win.show(); win.focus(); } }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
    tray.on('click', () => { win.show(); win.focus(); });
  } catch (e) { L('tray: ' + e); }
}

app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
app.whenReady().then(() => {
  loadS(); store = new Store(path.join(DATA(), 'plays.json'));
  protocol.handle('ls', serve);
  startTracker();
  Sync.start({ S, put, store, L, event, name: os.hostname() });
  if (S.firstRun && !app.getLoginItemSettings().openAtLogin && !S.loginAsked) { app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); put('loginAsked', true); }   // starts with Windows (More › You & look to turn off)
  makeWindow(process.argv.includes('--hidden')); makeTray();
  if (S.autoBackup && Date.now() - (S.lastBackup || 0) > (S.autoBackup === 1 ? 86400000 : 7 * 86400000)) setTimeout(() => backup(false), 60000);
  setInterval(() => { if (win && !win.isVisible()) { pollPics(); if (upd.state === 'none') checkUpdate(false); } }, 10 * 60000);   // hidden in the tray: every 10 minutes
});
app.on('before-quit', () => { quitting = true; try { tracker && tracker.stopAll(mono(), Date.now()); fs.writeFileSync(path.join(DATA(), 'open.json'), '[]'); store && store.flush(); } catch { } if (helper) try { helper.kill(); } catch { } });
app.on('window-all-closed', () => { });
