/* Liquid Stats preview mode: only used when the page is opened outside the phone (a browser, the website, the setup guides).
   A made-up listening history (invented artists and songs, a year and a bit, with full plays, skips, loops and pauses) so every page has something to show.
   On the phone this file is never loaded: window.LN (the real app) is there instead. */
(function () {
  'use strict';
  let seed = 20240504; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ARTISTS = [
    ['Starlight Stage', 'J-Pop', ['Idol', 'Twinkle Encore', 'Mirror of Lies', 'Sign Me Up, Sweetheart', 'Backstage Smile', 'Halo of Spotlight', 'One More Curtain Call'], ['Shining Sign', 'Encore!']],
    ['Velvet Comet', 'Synthpop', ['Neon Tidal', 'Afterglow Avenue', 'Paper Planets', 'Midnight Arcade', 'Glass Hearts'], ['Afterglow Avenue']],
    ['Mira Sol', 'Pop', ['Golden Hour Again', 'Postcards', 'Lemonade Sky', 'Little Earthquakes of Joy', 'Slow Dancing in the Kitchen'], ['Postcards']],
    ['The Paper Lanterns', 'Indie', ['Bonfire Weather', 'Lighthouse Keeper', 'Wildflower Road', 'Polaroid Summer'], ['Bonfire Weather']],
    ['Kaito Rivers', 'City Pop', ['Tokyo Rain Drive', 'Plastic Moon', 'Sunset Highway', 'Coffee at 2 AM'], ['Plastic Moon']],
    ['Nova Bloom', 'Electronic', ['Bloom (Extended Mix)', 'Orbit', 'Satellites', 'Pulse', 'Daybreak'], ['Orbit']],
    ['Aria Nightingale', 'R&B', ['Velvet Room', 'Honey Static', 'Late Text', 'Silk'], ['Velvet Room']],
    ['Echo Harbor', 'Rock', ['Breakwater', 'Static Sea', 'Northern Lights Burn', 'Anchor'], ['Breakwater']],
    ['Lumi & The Moths', 'Dream Pop', ['Moth to a Flame', 'Glowworm', 'Cotton Candy Clouds'], ['Moth to a Flame']],
    ['DJ Sakura Byte', 'Dance', ['Petal Drop', 'Hanami Rave', 'Pixel Kiss (feat. Mira Sol)'], ['Hanami Rave']],
    ['Orchid Quartet', 'Classical', ['Nocturne for Rain', 'Spring Waltz', 'Moonlit Sonata No. 2'], ['Night Pieces']],
    ['Riverstone', 'Folk', ['Hollow Pines', 'River Song', 'The Long Way Home'], ['Hollow Pines']],
    ['Yuki Hana', 'J-Pop', ['Snow Letter', 'First Love Ticket', 'Ribbon', 'Winter Stage'], ['Snow Letter']],
    ['Crimson Arcade', 'Rock', ['Game Over (Not Yet)', 'Continue?', 'High Score Heart'], ['Continue?']],
    ['Selene Vale', 'Ambient', ['Tides', 'Quiet Atlas', 'Weightless'], ['Quiet Atlas']],
    ['Marco Blue', 'Jazz', ['Blue Hour', 'Smoke & Mirrors', 'Brushes'], ['Blue Hour']],
    ['Hikari Collective', 'Anime', ['Light Up the Sky', 'Shooting Star Promise', 'Brave Wings'], ['Brave Wings']],
    ['Tempest Kid', 'Hip-Hop', ['Thunder Talk', 'No Umbrella', 'Forecast'], ['Forecast']],
  ];
  const APPS = ['com.spotify.music', 'com.google.android.apps.youtube.music', 'com.liquid.flacplayer', 'com.apple.android.music'];
  const S = []; const sid = new Map(); const si = s => { if (!sid.has(s)) { sid.set(s, S.length); S.push(s); } return sid.get(s); };
  const songs = [];
  ARTISTS.forEach(([a, g, list, albums], ai) => list.forEach((t, i) => songs.push({ t, a, al: albums[i % albums.length], g, dur: 150000 + Math.floor(rnd() * 150000), w: Math.pow(1 / (1 + ai * 0.55), 1.2) * Math.pow(1 / (1 + i * 0.35), 1.1), art: 'mk' + ai + '-' + (i % albums.length) })));
  songs[0].w *= 3.2; songs[1].w *= 1.4;   // "Idol" is the favourite
  const tot = songs.reduce((s, x) => s + x.w, 0);
  const pickSong = () => { let r = rnd() * tot; for (const s of songs) { r -= s.w; if (r <= 0) return s; } return songs[0]; };
  const P = []; const now = Date.now(); const days = 420; let n = 0;
  for (let d = days; d >= 0; d--) {
    const day = new Date(now - d * 864e5); day.setHours(0, 0, 0, 0);
    if (rnd() < 0.06) continue;   // a few days without music
    const sessions = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < sessions; k++) {
      const hour = pick([7, 8, 9, 12, 13, 17, 18, 19, 20, 21, 22, 23, 0]);
      let t = day.getTime() + hour * 3600e3 + Math.floor(rnd() * 50) * 60e3;
      if (d === 0 && t > now - 600e3) continue;
      const app = rnd() < 0.55 ? APPS[0] : rnd() < 0.6 ? APPS[1] : rnd() < 0.7 ? APPS[2] : APPS[3];
      const len = 4 + Math.floor(rnd() * 14);
      let last = null;
      for (let j = 0; j < len; j++) {
        const s = last && rnd() < 0.12 ? last : pickSong(); const loop = s === last;
        const r = rnd(), pct = r < 0.72 ? 100 : r < 0.86 ? 40 + Math.floor(rnd() * 39) : 5 + Math.floor(rnd() * 20);
        const ms = Math.round(s.dur * pct / 100); if (ms < 5000) continue;
        const k2 = pct >= 80 ? 0 : pct >= 30 ? 1 : 2, q = k2 !== 2 && ms >= 30000 ? 1 : 0, pz = rnd() < 0.15 ? 1 : 0;
        if (t + ms > now) break;
        P.push(['m' + (n++), t, t + ms + pz * 20000, ms, s.dur, pct, si(s.t), si(s.a), si(s.al), si(s.a), si(app), pz, rnd() < 0.08 ? 1 : 0, k2, q, loop ? 1 : 0, si('phone'), si(s.art), 0]);
        t += ms + pz * 20000 + 1500; last = s;
      }
    }
  }
  // a few plays from the PC app, and a bit of imported history from before
  for (let i = 0; i < 30; i++) { const s = pickSong(), t = now - (40 + i) * 864e5 + 15 * 3600e3; P.push(['pc' + i, t, t + s.dur, s.dur, s.dur, 100, si(s.t), si(s.a), si(s.al), si(s.a), si('pc'), 0, 0, 0, 1, 16, si('Desk PC'), si(s.art), 0]); }
  for (let i = 0; i < 200; i++) { const s = pickSong(), t = now - (days + 30 + i) * 864e5 + 20 * 3600e3; P.push(['i' + i, t, t + s.dur, s.dur, s.dur, 100, si(s.t), si(s.a), si(s.al), si(''), si('spotify'), 0, 0, 0, 1, 8, si('import'), si(''), 0]); }
  P.sort((a, b) => a[1] - b[1]);
  window.LNMockDump = { P, S, seq: P.length };
  const META = {}; songs.forEach(s => { META['s:' + s.a.toLowerCase() + '|' + s.t.toLowerCase()] = { genre: s.g, release: '2025-0' + (1 + Math.floor(rnd() * 9)) + '-14', bpm: 80 + Math.floor(rnd() * 80) }; });
  ARTISTS.forEach(([a, g]) => { META['a:' + a.toLowerCase()] = { genre: g, fans: Math.floor(rnd() * 900000) }; });
  window.LNMockMeta = META;
  // covers: soft abstract gradients made from the key (no real artwork)
  const hues = k => { let h = 7; for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return [h % 360, (h >> 9) % 360, (h >> 17) % 100]; };
  window.LNMockArt = k => { const [a, b, c] = hues(k);
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${a},85%,62%)"/><stop offset="1" stop-color="hsl(${b},80%,38%)"/></linearGradient><radialGradient id="r" cx=".${20 + c % 60}" cy=".3" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="${30 + c % 40}" cy="${55 + c % 25}" r="${18 + c % 20}" fill="hsl(${(a + 180) % 360},90%,70%)" opacity=".45"/><rect width="100" height="100" fill="url(#r)"/></svg>`); };

  const DEF = { track: true, trackUnknown: false, allow: '', block: 'com.google.android.youtube,com.android.chrome', podcasts: false, tidy: true, countRule: 0, minPlay: 30, keepSec: 5, loopCap: 10, muteStop: true, batteryStop: false, keepAlive: false,
    name: 'Ai', accent: 0, gami: true, weekStart: 1, sortBy: 'plays', period: 'week', hour24: false, reduceMotion: false, online: false, wifiOnly: false, previews: false,
    aliases: '{}', hidden: '[]', mergeVersions: true, mergeLive: false, splitArtists: true, syncOn: false, syncCode: '482913', syncPort: 8765, autoBackup: 0, lastBackup: now - 2 * 864e5,
    setupDone: true, seenPopup: 0, seenSplash: 0, lastUpdateCheck: 0, photo: false, firstRun: now - days * 864e5 };
  const q = new URLSearchParams(location.search), done = (q.get('done') || 'access,listener,battery').split(',');
  if (q.get('setup')) DEF.setupDone = false;
  const ST = { access: done.includes('access'), listener: done.includes('listener'), running: true, version: '10.0', build: 1000, repo: 'ai-hoshino/Liquid-Stats-by-Ai-Hoshino', maker: 'OnePlus', model: 'Preview', sdk: 35, notif: true, battery: done.includes('battery'),
    install: true, restricted: q.get('rs') || 'allowed', photo: false, base: '', count: P.length, backups: true, autostart: true, dev: 'phone', pics: {} };
  const INSTALLED = [['com.spotify.music', 'Spotify', 1, 0], ['com.google.android.apps.youtube.music', 'YouTube Music', 1, 0], ['com.liquid.flacplayer', 'Liquid Dark', 1, 0], ['com.apple.android.music', 'Apple Music', 1, 0],
    ['com.google.android.youtube', 'YouTube', 0, 1], ['com.android.chrome', 'Chrome', 0, 1], ['com.whatsapp', 'WhatsApp', 0, 1], ['com.soundcloud.android', 'SoundCloud', 1, 0], ['org.videolan.vlc', 'VLC', 0, 0]];
  const dec = p => { const b = DEF.block.split(','), a = DEF.allow.split(','); if (b.includes(p)) return 1; if (a.includes(p)) return 0; const i = INSTALLED.find(x => x[0] === p); if (i && i[3]) return 1; if (i && i[2]) return 0; return DEF.trackUnknown ? 0 : 2; };
  window.LNMock = {
    get: () => JSON.stringify(DEF),
    put: (k, v) => { DEF[k] = JSON.parse(v); },
    status: () => JSON.stringify(ST),
    action: (a, arg) => {
      const ev = (n, d) => setTimeout(() => window.lnEvent && window.lnEvent(n, d), 60);
      switch (a) {
        case 'tracker': return JSON.stringify({ on: q.get('trk') !== 'off', access: q.get('trk') !== 'off', listener: true, players: [{ pkg: 'com.spotify.music', name: 'Spotify', playing: false, tracked: true }, { pkg: 'com.google.android.apps.youtube.music', name: 'YouTube Music', playing: false, tracked: true }] });
        case 'now': if (q.get('now') === 'none') return '[]'; return JSON.stringify([{ pkg: 'com.spotify.music', t: 'Idol', a: 'Starlight Stage', al: 'Shining Sign', playing: true, pos: (Date.now() / 1000 % 200) * 1000, dur: 213000, ms: 61000, tracked: true, muted: false, loops: 1 }]);
        case 'apps': ev('apps', { seen: [{ p: 'com.spotify.music', n: 'Spotify', plays: 5000 }, { p: 'org.videolan.vlc', n: 'VLC', plays: 0 }, { p: 'com.google.android.youtube', n: 'YouTube', plays: 0 }], installed: INSTALLED.map(([p, n, m, v]) => ({ p, n, music: !!m, video: !!v, d: dec(p) })), decided: {}, unknown: DEF.trackUnknown }); return '';
        case 'setApp': { const o = JSON.parse(arg); const rm = (k, p) => DEF[k] = DEF[k].split(',').filter(x => x && x !== p).join(','); rm('allow', o.p); rm('block', o.p); if (o.mode === 'track') DEF.allow += ',' + o.p; if (o.mode === 'block') DEF.block += ',' + o.p; return String(dec(o.p)); }
        case 'syncInfo': case 'syncNewCode': return JSON.stringify({ on: DEF.syncOn, running: DEF.syncOn, ip: '192.168.1.24', port: 8765, code: DEF.syncCode, last: now - 3600e3, dev: 'Desk PC', got: 30, sent: 120 });
        case 'pickFiles': case 'pickPhoto': ev('toast', 'Preview: no files here'); return '';
        case 'log': return 'Preview mode';
        default: return '';
      }
    },
  };
})();
