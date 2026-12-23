'use strict';
// The cover built into a music file (for an artist picture on the PC): MP3 (ID3v2 APIC / PIC), FLAC (PICTURE block), M4A / MP4 (covr), OGG / Opus (METADATA_BLOCK_PICTURE).
// Pure: takes the file's bytes, returns a Buffer with the picture (JPEG / PNG / GIF) or null. Tested in tests/cover.test.mjs.

const isPic = b => b && b.length > 8 && ((b[0] === 0xFF && b[1] === 0xD8) || (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) || (b.slice(0, 4).toString('latin1') === 'RIFF'));
const synch = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);

function id3(b) {
  if (b.length < 10 || b.slice(0, 3).toString('latin1') !== 'ID3') return null;
  const ver = b[3], size = synch(b, 6) + 10; let o = 10;
  if (b[5] & 0x40) o += ver === 4 ? synch(b, 10) : b.readUInt32BE(10) + 4;   // extended header
  while (o + 10 < Math.min(size, b.length)) {
    if (ver === 2) {   // ID3v2.2: 3-letter ids, PIC
      const id = b.slice(o, o + 3).toString('latin1'), len = (b[o + 3] << 16) | (b[o + 4] << 8) | b[o + 5]; if (!len || !/^[A-Z0-9]{3}$/.test(id)) break;
      if (id === 'PIC') { const f = b.slice(o + 6, o + 6 + len); let p = 5; const enc = f[0]; p = skipText(f, p, enc); const pic = f.slice(p); if (isPic(pic)) return pic; }
      o += 6 + len; continue;
    }
    const id = b.slice(o, o + 4).toString('latin1'), len = ver === 4 ? synch(b, o + 4) : b.readUInt32BE(o + 4); if (!len || !/^[A-Z0-9]{4}$/.test(id)) break;
    if (id === 'APIC') {
      const f = b.slice(o + 10, o + 10 + len), enc = f[0]; let p = 1;
      while (p < f.length && f[p] !== 0) p++; p++;   // MIME type
      p++;                                           // picture type
      p = skipText(f, p, enc);                       // description
      const pic = f.slice(p); if (isPic(pic)) return pic;
    }
    o += 10 + len;
  }
  return null;
}
function skipText(f, p, enc) {
  if (enc === 1 || enc === 2) { while (p + 1 < f.length && !(f[p] === 0 && f[p + 1] === 0)) p += 2; return p + 2; }
  while (p < f.length && f[p] !== 0) p++; return p + 1;
}
/** a FLAC / Vorbis PICTURE block */
function pictureBlock(d) {
  let p = 4; const ml = d.readUInt32BE(p); p += 4 + ml; const dl = d.readUInt32BE(p); p += 4 + dl + 16; const n = d.readUInt32BE(p); p += 4;
  const pic = d.slice(p, p + n); return isPic(pic) ? pic : null;
}
function flac(b) {
  if (b.slice(0, 4).toString('latin1') !== 'fLaC') return null;
  let o = 4;
  while (o + 4 <= b.length) {
    const h = b[o], type = h & 0x7f, len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    if (type === 6) { try { const p = pictureBlock(b.slice(o + 4, o + 4 + len)); if (p) return p; } catch { } }
    o += 4 + len; if (h & 0x80) break;
  }
  return null;
}
function mp4(b) {
  const find = (s, e, path) => {
    for (let o = s; o + 8 <= e;) {
      let len = b.readUInt32BE(o); const t = b.slice(o + 4, o + 8).toString('latin1'); let hdr = 8;
      if (len === 1) { len = Number(b.readBigUInt64BE(o + 8)); hdr = 16; } else if (len === 0) len = e - o;
      if (len < 8 || o + len > e) return null;
      if (t === path[0]) {
        if (path.length === 1) return [o + hdr, o + len];
        const inner = t === 'meta' ? 4 : 0;
        const r = find(o + hdr + inner, o + len, path.slice(1)); if (r) return r;
      }
      o += len;
    }
    return null;
  };
  if (b.length < 12 || b.slice(4, 8).toString('latin1') !== 'ftyp') return null;
  const r = find(0, b.length, ['moov', 'udta', 'meta', 'ilst', 'covr', 'data']);
  if (!r) return null;
  const pic = b.slice(r[0] + 8, r[1]); return isPic(pic) ? pic : null;
}
function ogg(b) {
  if (b.slice(0, 4).toString('latin1') !== 'OggS') return null;
  const s = b.slice(0, Math.min(b.length, 8 << 20)).toString('latin1'), k = s.indexOf('METADATA_BLOCK_PICTURE=');
  if (k < 0) return null;
  let e = k + 23; while (e < s.length && /[A-Za-z0-9+/=]/.test(s[e])) e++;
  try { return pictureBlock(Buffer.from(s.slice(k + 23, e), 'base64')); } catch { return null; }
}
/** the picture inside a music file, or null */
function coverOf(buf) {
  for (const f of [id3, flac, mp4, ogg]) { try { const p = f(buf); if (p) return p; } catch { } }
  return null;
}
module.exports = { coverOf, isPic };
