// Liquid Stats for Windows: the history (every play, the phone's columns) in one JSON file, written a moment after each change.
'use strict';
const fs = require('fs');
const COLS = ['id', 's', 'e', 'ms', 'dur', 'pct', 't', 'a', 'al', 'aa', 'src', 'pz', 'sk', 'k', 'q', 'fl', 'dev', 'art', 'del'];
class Store {
  constructor(file) {
    this.file = file; this.rows = new Map(); this.seq = 0;
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); this.seq = j.seq || 0; for (const r of j.rows || []) this.rows.set(r.id, r); } catch { }
  }
  later() { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 800); }
  flush() { clearTimeout(this.t); try { const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ seq: this.seq, rows: [...this.rows.values()] })); fs.renameSync(tmp, this.file); } catch { } }
  /** new plays (from this PC, the phone or an import); the same id is never added twice. @return how many were new */
  add(list, dev) {
    let n = 0;
    for (const r of list || []) {
      if (!r || !r.id) continue;
      const old = this.rows.get(r.id);
      if (r.del) { if (old && !old.del) { old.del = 1; old.seq = ++this.seq; n++; } else if (!old) this.rows.set(r.id, { id: r.id, del: 1, seq: ++this.seq }); continue; }
      if (old || !r.t || !(r.s > 0)) continue;
      const x = {}; for (const c of COLS) if (r[c] !== undefined) x[c] = r[c];
      x.cov = r.cov | 0; x.dev = r.dev || dev || ''; x.seq = ++this.seq; this.rows.set(r.id, x); n++;
    }
    if (n) this.later(); return n;
  }
  edit(o) { const r = this.rows.get(o.id); if (!r) return; for (const k of ['t', 'a', 'al']) if (o[k]) r[k] = o[k]; r.seq = ++this.seq; this.later(); }
  del(ids) { for (const id of ids || []) { const r = this.rows.get(id); if (r && !r.del) { r.del = 1; r.seq = ++this.seq; } } this.later(); }
  clear() { for (const r of this.rows.values()) if (!r.del) { r.del = 1; r.seq = ++this.seq; } this.later(); }
  count() { let n = 0; for (const r of this.rows.values()) if (!r.del) n++; return n; }
  all() { return [...this.rows.values()].filter(r => !r.del); }
  /** the screens' format (db/dump on the phone): rows of numbers, the words once in S */
  dump() {
    const S = [], ix = new Map(), w = v => { v = v || ''; let i = ix.get(v); if (i === undefined) { i = S.length; S.push(v); ix.set(v, i); } return i; };
    const P = []; for (const r of this.rows.values()) if (!r.del) P.push([r.id, r.s, r.e, r.ms, r.dur, r.pct, w(r.t), w(r.a), w(r.al), w(r.aa), w(r.src), r.pz | 0, r.sk | 0, r.k | 0, r.q | 0, r.fl | 0, w(r.dev), w(r.art), 0]);
    return { P, S, seq: this.seq };
  }
  /** what changed after seq, except this device's own plays (they are already there) */
  since(seq, exceptDev, max) {
    const out = []; for (const r of [...this.rows.values()].sort((a, b) => a.seq - b.seq)) { if (r.seq <= seq) continue; if (!r.del && exceptDev && r.dev === exceptDev) continue; out.push(r.del ? { id: r.id, del: 1, seq: r.seq } : r); if (out.length >= max) break; }
    return out;
  }
}
module.exports = { Store };
