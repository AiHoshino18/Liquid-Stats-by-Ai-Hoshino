// Liquid Stats for Windows: sync with the phone. The PC asks the Wi-Fi "where is Liquid Stats?" (UDP 8766), the phone answers,
// then both swap only what is new over HTTP 8765. Every message is signed with the pairing code shown on the phone (HMAC-SHA256),
// so no one else on the Wi-Fi can read or add plays. Plays have ids, so nothing ever counts twice.
'use strict';
const dgram = require('dgram'), http = require('http'), crypto = require('crypto');
let C = null, busy = false, st = 'off', timer = 0;
const sign = (code, body) => crypto.createHmac('sha256', code).update(body).digest('hex');
function find() {
  return new Promise(res => {
    const s = dgram.createSocket('udp4'); let done = false; const end = v => { if (done) return; done = true; try { s.close(); } catch { } res(v); };
    s.on('message', (m, r) => { const t = m.toString('utf8'); if (t.startsWith('LIQUIDSTATS!')) { try { const h = JSON.parse(t.slice(12)); end({ ip: r.address, port: h.port || 8765, name: h.name }); } catch { end(null); } } });
    s.on('error', () => end(null));
    s.bind(() => { try { s.setBroadcast(true); const q = Buffer.from('LIQUIDSTATS?'); s.send(q, 8766, '255.255.255.255'); if (C.S.phoneIp) s.send(q, 8766, C.S.phoneIp); } catch { end(null); } });
    setTimeout(() => end(null), 2500);
  });
}
function post(ip, port, body, code) {
  return new Promise((res, rej) => {
    const b = Buffer.from(body, 'utf8');
    const rq = http.request({ host: ip, port, path: '/api/sync', method: 'POST', timeout: 20000, headers: { 'content-type': 'application/json', 'content-length': b.length, 'x-ls-sig': sign(code, b) } }, r => {
      const ch = []; r.on('data', d => ch.push(d)); r.on('end', () => { const t = Buffer.concat(ch).toString('utf8'); if (r.statusCode === 401) return rej(new Error('code')); if (r.statusCode !== 200) return rej(new Error('http ' + r.statusCode)); try { res(JSON.parse(t)); } catch (e) { rej(e); } });
    });
    rq.on('timeout', () => rq.destroy(new Error('timeout'))); rq.on('error', rej); rq.end(b);
  });
}
async function run() {
  if (!C || busy || !C.S.syncOn || !C.S.syncCode) { st = !C || !C.S.syncOn ? 'off' : !C.S.syncCode ? 'code' : st; return; }
  busy = true;
  try {
    st = 'finding'; const ph = await find(); if (!ph) { st = 'notfound'; return; }
    C.put('phoneIp', ph.ip);
    for (let round = 0; round < 50; round++) {
      const mine = C.store.since(C.S.sentSeq | 0, null, 3000).filter(r => r.del || r.dev === 'pc' || r.dev === 'import');
      const body = JSON.stringify({ dev: 'pc', name: C.name, since: C.S.phoneSeq | 0, plays: mine.filter(r => !r.del), del: mine.filter(r => r.del).map(r => r.id) });
      const res = await post(ph.ip, ph.port, body, C.S.syncCode);
      const got = C.store.add(res.plays || [], 'phone');
      if (mine.length) C.put('sentSeq', mine[mine.length - 1].seq);
      C.put('phoneSeq', Math.max(C.S.phoneSeq | 0, ...(res.plays || []).map(p => p.seq | 0)));
      C.put('syncLast', Date.now()); C.put('syncDev', res.name || ph.name || 'Phone'); C.put('syncGot', (C.S.syncGot | 0) + got); C.put('syncSent', (C.S.syncSent | 0) + mine.length);
      if (got) C.event('reload', {});
      if (!res.more && mine.length < 3000) break;
    }
    st = 'ok'; C.event('sync', {});
  } catch (e) { st = e.message === 'code' ? 'wrongcode' : 'error'; C.L('sync: ' + e.message); C.event('sync', {}); }
  finally { busy = false; }
}
module.exports = {
  start(ctx) { C = ctx; setInterval(run, 60000); setTimeout(run, 4000); },
  kick(now) { clearTimeout(timer); timer = setTimeout(run, now ? 0 : 5000); },
  state: () => st,
};
