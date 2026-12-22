// Liquid Stats PC tracker: the phone's Tracker.java, line by line in JavaScript, so a play counts the same on Windows as on Android.
// Real listening time only (pauses, buffering and mute do not count), loops and replays told apart, a loop cap, frozen positions and
// wrong lengths caught, the same song in two players counted once. Fed by the Windows media sessions (lib/smtc.ps1).
'use strict';
const FULL = 0, PARTIAL = 1, SKIP = 2;
const F_LOOP = 1, F_CAPPED = 2, F_RECOVERED = 4, F_IMPORTED = 8, F_PC = 16, F_INFERRED = 32;
const ST_PLAYING = 1, ST_PAUSED = 2, ST_STOPPED = 3, ST_WAITING = 4;
const SLACK = 3000;

/** like Rules.key: accents off, lower case, single spaces */
const key = s => String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const same = (t1, a1, t2, a2) => key(t1) === key(t2) && key(a1) === key(a2);
const nz = s => (s == null ? '' : String(s).trim());

class Tracker {
  /** sink(play) gets every finished play; ids(wall) makes a play id */
  constructor(sink, ids) {
    this.sink = sink; this.ids = ids;
    this.keepMs = 5000; this.countMs = 30000; this.countRule = 0; this.loopCap = 10; this.pauseEndMs = 30 * 60000;
    this.sessions = new Map(); this.pending = []; this.pendingUntil = 0; this.muted = false;
  }
  sess(k, pkg) {
    let s = this.sessions.get(k);
    if (!s) { s = { key: k, pkg: pkg || '', title: '', artist: '', album: '', albumArtist: '', mediaId: '', dur: 0, hasMeta: false, playing: false, speed: 1, pos: -1, posAt: 0, cur: null, acc: 0, loops: 0, pausedAt: -1, durBad: false, posBad: false, frozen: 0 }; this.sessions.set(k, s); }
    if (pkg) s.pkg = pkg; return s;
  }
  static est(s, now) { if (s.pos < 0 || s.posBad) return -1; return s.playing ? s.pos + Math.floor((now - s.posAt) * s.speed) : s.pos; }

  meta(k, pkg, song, title, artist, album, albumArtist, dur, mediaId, now, wall) {
    const s = this.sess(k, pkg);
    this.credit(s, now, wall);
    title = nz(title); artist = nz(artist); album = nz(album); albumArtist = nz(albumArtist); mediaId = nz(mediaId);
    if (!song || !title) { this.close(s, now, wall); s.hasMeta = false; s.title = s.artist = s.album = s.albumArtist = s.mediaId = ''; s.dur = 0; return; }
    if (s.hasMeta && same(title, artist, s.title, s.artist)) {
      if (album) s.album = album; if (albumArtist) s.albumArtist = albumArtist; if (mediaId) s.mediaId = mediaId;
      if (dur > 0 && dur !== s.dur) { s.dur = dur; s.durBad = false; }
      if (s.cur) { s.cur.album = s.album; s.cur.albumArtist = s.albumArtist; s.cur.mediaId = s.mediaId; s.cur.dur = s.dur; }
      return;
    }
    const young = s.cur && s.cur.ms < 2000 && now - s.cur.startNow < 4000;
    if (!young) this.close(s, now, wall);
    Object.assign(s, { title, artist, album, albumArtist, mediaId, dur, hasMeta: true, loops: 0, durBad: false, pos: -1 });
    if (young) { Object.assign(s.cur, { title, artist, album, albumArtist, mediaId, dur, covered: s.cur.ms, flags: 0 }); return; }
    if (s.playing) this.open(s, now, wall);
  }

  state(k, pkg, st, pos, posAt, speed, now, wall) {
    const s = this.sess(k, pkg);
    if (posAt <= 0 || posAt > now) posAt = now;
    if (!(speed > 0)) speed = 1;
    const wasPlaying = s.playing, playingNow = st === ST_PLAYING;
    this.credit(s, now, wall);
    if (s.cur && !s.posBad && s.pos >= 0 && pos >= 0) {
      const exp = Tracker.est(s, now), got = pos + (playingNow ? Math.floor((now - posAt) * speed) : 0), diff = got - exp;
      if (diff < -SLACK) {
        const atStart = got <= 5000, nearEnd = s.dur > 0 && exp >= s.dur - 6000;
        const heard = s.dur > 0 ? s.cur.covered >= s.dur / 2 : s.cur.ms >= 120000;
        if (atStart && nearEnd) this.loopTo(s, now, wall, true, false);
        else if (atStart && heard) this.loopTo(s, now, wall, false, false);
        else if (wasPlaying && playingNow && pos === s.pos && posAt > s.posAt + 1500) {
          s.cur.seeks++; Tracker.here(s);
          if (++s.frozen >= 2) { s.posBad = true; s.cur.seeks = Math.max(0, s.cur.seeks - s.frozen); }
        } else { s.cur.seeks++; Tracker.here(s); }
      } else if (diff > SLACK) { s.cur.seeks++; Tracker.here(s); }
      else s.frozen = 0;
    }
    if (s.dur > 0 && pos > s.dur + 2000) s.durBad = true;
    s.pos = pos; s.posAt = posAt; s.speed = speed;
    if (playingNow && !wasPlaying) {
      if (s.pausedAt >= 0 && s.cur) Tracker.here(s);
      s.pausedAt = -1; s.playing = true; s.acc = now;
      if (!s.cur && s.hasMeta) this.open(s, now, wall);
    } else if (!playingNow) {
      if (wasPlaying) { s.playing = false; if (st === ST_PAUSED && s.cur) { s.cur.pauses++; Tracker.here(s); } s.pausedAt = now; }
      if (st === ST_STOPPED) { this.close(s, now, wall); s.pausedAt = -1; }
    }
  }

  gone(k, now, wall) { const s = this.sessions.get(k); if (!s) return; this.credit(s, now, wall); this.close(s, now, wall); this.sessions.delete(k); }
  mute(m, now, wall) { if (m === this.muted) return; for (const s of this.sessions.values()) this.credit(s, now, wall); this.muted = m; }
  tick(now, wall) {
    for (const s of [...this.sessions.values()]) {
      this.credit(s, now, wall);
      if (!s.playing && s.cur && s.pausedAt >= 0 && now - s.pausedAt >= this.pauseEndMs) this.close(s, s.pausedAt, wall - (now - s.pausedAt));
    }
    if (this.pending.length && now >= this.pendingUntil) this.flushPending();
  }
  stopAll(now, wall) { for (const s of [...this.sessions.values()]) { this.credit(s, now, wall); this.close(s, now, wall); } this.sessions.clear(); this.flushPending(); }

  credit(s, now, wall) {
    if (!s.cur || !s.playing) { s.acc = now; return; }
    for (let guard = 0; guard < 500 && s.dur > 0 && !s.durBad && !s.posBad && s.pos >= 0; guard++) {   // repeat-one the player did not mention
      const e = Tracker.est(s, now); if (e < s.dur + 2500) break;
      const wrapAt = Math.max(s.acc, s.posAt + Math.floor((s.dur - s.pos) / s.speed));
      if (wrapAt > now) break;
      this.add(s, wrapAt);
      this.loopTo(s, wrapAt, wall - (now - wrapAt), true, true);
      s.pos = 0; s.posAt = wrapAt;
      if (!s.cur) break;
    }
    this.add(s, now);
  }
  add(s, t) {
    const dt = t - s.acc;
    if (dt > 0 && s.cur && !this.muted) { s.cur.ms += dt; s.cur.covered += s.posBad ? dt : Math.floor(dt * s.speed); if (s.dur > 0 && s.cur.covered > s.dur) s.cur.covered = s.dur; }
    if (t > s.acc) s.acc = t;
  }
  open(s, now, wall) {
    for (const o of this.sessions.values()) if (o !== s && o.cur && o.playing && same(o.title, o.artist, s.title, s.artist)) return;
    const i = this.pending.findIndex(p => p.pkg === s.pkg && same(p.title, p.artist, s.title, s.artist));
    if (i >= 0) { const p = this.pending.splice(i, 1)[0]; p.startNow = now - 10000; p.flags &= ~F_RECOVERED; s.cur = p; s.acc = now; return; }
    s.cur = { id: this.ids(wall), pkg: s.pkg, title: s.title, artist: s.artist, album: s.album, albumArtist: s.albumArtist, mediaId: s.mediaId, dur: s.dur,
      start: wall, startNow: now, end: 0, ms: 0, covered: 0, pauses: 0, seeks: 0, pct: 0, kind: SKIP, flags: F_PC, counted: false };
    s.acc = now;
  }
  static here(s) { s.loops = 0; if (s.cur) s.cur.flags &= ~F_CAPPED; }
  loopTo(s, t, wall, auto, inferred) {
    this.add(s, t); this.close(s, t, wall);
    s.loops = auto ? s.loops + 1 : 0;
    this.open(s, t, wall); if (!s.cur) return;
    s.cur.flags |= F_LOOP | (inferred ? F_INFERRED : 0);
    const cap = this.loopCap <= 0 ? 0 : (s.dur > 0 && s.dur < 60000 ? Math.min(this.loopCap, 3) : this.loopCap);
    if (auto && cap > 0 && s.loops > cap) s.cur.flags |= F_CAPPED;
  }
  close(s, now, wall) {
    const p = s.cur; if (!p) return;
    if (s.playing) this.add(s, now);
    s.cur = null;
    p.end = Math.max(p.start, wall); if (p.dur <= 0) p.dur = s.dur;
    this.emit(p);
  }
  emit(p) { this.finish(p); if (p.ms >= this.keepMs) this.sink(p); }
  finish(p) {
    if (p.dur > 0) { if (p.covered > p.dur) p.covered = p.dur; p.pct = Math.min(100, Math.round(p.covered * 100 / p.dur)); }
    if (p.dur > 0) p.kind = p.pct >= 80 ? FULL : p.pct >= 30 ? PARTIAL : SKIP;
    else p.kind = p.ms >= 240000 ? FULL : p.ms >= 30000 ? PARTIAL : SKIP;
    const need = p.dur > 0 ? Math.min(this.countMs, p.dur / 2) : this.countMs;
    const rule = this.countRule === 1 ? (p.dur > 0 ? p.pct >= 50 || p.ms >= 240000 : p.ms >= 240000) : p.kind !== SKIP;
    p.counted = rule && (p.flags & F_CAPPED) === 0 && p.ms >= need;
  }
  /** open plays, saved every few seconds so a crash or shutdown loses nothing */
  snapshot(now, wall) {
    const out = [];
    for (const s of this.sessions.values()) { this.credit(s, now, wall); if (s.cur) out.push({ ...s.cur, cw: wall }); }
    for (const p of this.pending) out.push({ ...p, cw: p.end });
    return out;
  }
  restore(list, now) {
    for (const x of list || []) {
      if (!x || !x.id || !(x.start > 0) || !x.title) continue;
      this.pending.push({ ...x, end: x.cw || x.start + x.ms, flags: (x.flags | 0) | F_RECOVERED });
    }
    this.pendingUntil = now + 15000;
  }
  flushPending() { const l = this.pending; this.pending = []; for (const p of l) this.emit(p); }
  nowList(now) {
    const out = [];
    for (const s of this.sessions.values()) if (s.hasMeta) out.push({ pkg: s.pkg, t: s.title, a: s.artist, al: s.album, playing: s.playing, pos: Math.max(-1, Tracker.est(s, now)), dur: s.dur, ms: s.cur ? s.cur.ms : 0, tracked: !!s.cur, muted: this.muted, loops: s.loops });
    return out;
  }
}
/** a finished play as a history row (the phone's format) */
const row = (p, src) => ({ id: p.id, s: p.start, e: p.end, ms: p.ms, dur: p.dur, cov: p.covered, pct: p.pct, t: p.title, a: p.artist, al: p.album, aa: p.albumArtist, src: src || p.pkg, pz: p.pauses, sk: p.seeks, k: p.kind, q: p.counted ? 1 : 0, fl: p.flags });

module.exports = { Tracker, row, key, same, FULL, PARTIAL, SKIP, F_LOOP, F_CAPPED, F_RECOVERED, F_IMPORTED, F_PC, F_INFERRED, ST_PLAYING, ST_PAUSED, ST_STOPPED, ST_WAITING };
