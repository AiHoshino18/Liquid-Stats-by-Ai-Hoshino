// The PC history reads back in the screens exactly like the phone's (db/dump), and sync never adds a play twice.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module'; import os from 'node:os'; import path from 'node:path';
const { Store } = createRequire(import.meta.url)('../desktop/lib/store.cjs');
test('dump → fromDump, no doubles, deletes travel', async () => {
  const { fromDump } = await import('../app/src/main/assets/ui/data.js');
  const st = new Store(path.join(os.tmpdir(), 'ls-test-' + process.pid + '.json'));
  const r = { id: 'pc-1', s: 1e12, e: 1e12 + 200000, ms: 200000, dur: 200000, cov: 200000, pct: 100, t: 'Idol', a: 'YOASOBI', al: 'Idol', aa: '', src: 'Spotify.exe', pz: 0, sk: 0, k: 0, q: 1, fl: 16 };
  assert.equal(st.add([r], 'pc'), 1); assert.equal(st.add([r], 'phone'), 0);
  const back = fromDump(st.dump()).plays; assert.equal(back.length, 1); assert.equal(back[0].t, 'Idol'); assert.equal(back[0].src, 'Spotify.exe'); assert.equal(back[0].dev, 'pc');
  assert.equal(st.since(0, 'pc', 10).length, 0); assert.equal(st.since(0, 'phone', 10).length, 1);
  st.del(['pc-1']); assert.equal(st.count(), 0); assert.ok(st.since(1, 'pc', 10)[0].del);
});
