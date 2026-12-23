// v10.1: the cover inside a music file (artist pictures on the PC): MP3 (ID3v2.3 / 2.4 APIC), FLAC (PICTURE), M4A (covr), and files without one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { coverOf } = createRequire(import.meta.url)('../desktop/lib/cover.cjs');

const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('fake jpeg body ....')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.from('png body')]);
const syncsafe = n => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
const be32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

function id3(ver, pic, desc = 'Cover', enc = 0) {
  const d = enc === 1 ? Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(desc, 'utf16le'), Buffer.from([0, 0])]) : Buffer.concat([Buffer.from(desc, 'latin1'), Buffer.from([0])]);
  const body = Buffer.concat([Buffer.from([enc]), Buffer.from('image/jpeg\0', 'latin1'), Buffer.from([3]), d, pic]);
  const tit2 = Buffer.concat([Buffer.from('TIT2'), ver === 4 ? syncsafe(6) : be32(6), Buffer.from([0, 0]), Buffer.from([0]), Buffer.from('Song\0')]);
  const apic = Buffer.concat([Buffer.from('APIC'), ver === 4 ? syncsafe(body.length) : be32(body.length), Buffer.from([0, 0]), body]);
  const frames = Buffer.concat([tit2, apic, Buffer.alloc(32)]);
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([ver, 0, 0]), syncsafe(frames.length), frames, Buffer.from([0xFF, 0xFB, 0x90, 0x00]), Buffer.alloc(100)]);
}
test('MP3: the APIC picture of ID3v2.3 and v2.4 (latin-1 and UTF-16 descriptions)', () => {
  assert.deepEqual(coverOf(id3(3, JPG)), JPG);
  assert.deepEqual(coverOf(id3(4, PNG)), PNG);
  assert.deepEqual(coverOf(id3(3, JPG, 'Front', 1)), JPG);
});
test('FLAC: the PICTURE block', () => {
  const pb = Buffer.concat([be32(3), be32(10), Buffer.from('image/jpeg'), be32(0), be32(500), be32(500), be32(24), be32(0), be32(JPG.length), JPG]);
  const info = Buffer.concat([Buffer.from([0x00, 0, 0, 34]), Buffer.alloc(34)]);
  const pic = Buffer.concat([Buffer.from([0x86]), Buffer.from([(pb.length >> 16) & 255, (pb.length >> 8) & 255, pb.length & 255]), pb]);
  assert.deepEqual(coverOf(Buffer.concat([Buffer.from('fLaC'), info, pic, Buffer.alloc(50)])), JPG);
});
test('M4A: moov › udta › meta › ilst › covr › data', () => {
  const box = (t, ...kids) => { const body = Buffer.concat(kids); return Buffer.concat([be32(body.length + 8), Buffer.from(t), body]); };
  const data = box('data', be32(13), be32(0), PNG);
  const file = Buffer.concat([box('ftyp', Buffer.from('M4A '), be32(0)), box('moov', box('mvhd', Buffer.alloc(20)), box('udta', box('meta', be32(0), box('hdlr', Buffer.alloc(20)), box('ilst', box('covr', data)))))]);
  assert.deepEqual(coverOf(file), PNG);
});
test('a file without a cover gives null (the app then says so)', () => {
  assert.equal(coverOf(Buffer.concat([Buffer.from([0xFF, 0xFB, 0x90, 0x00]), Buffer.alloc(200)])), null);
  assert.equal(coverOf(Buffer.from('fLaC')), null);
  assert.equal(coverOf(Buffer.alloc(0)), null);
});
