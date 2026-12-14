import assert from 'node:assert/strict';
import test from 'node:test';
import { standbyOrder, tvCacheLimit } from '../src/lib/performance/vod-policy.ts';

test('TV cache is bounded and rejects foreign device budgets', () => {
  for (const x of [-1, NaN, 1e10, 0]) assert.equal(tvCacheLimit(x), 0);
  assert.equal(tvCacheLimit(500e6), 500e6);
});
test('standby prioritises a lighter fallback without mutating the picker', () => {
  const list = [{Bitrate: 90}, {Bitrate: null}, {Bitrate: 60}, {Bitrate: 50}];
  assert.deepEqual(standbyOrder({Bitrate:100}, list).map(x=>x.Bitrate), [60,90,null,50]);
  assert.equal(standbyOrder({Bitrate:null}, list), list);
  assert.equal(list[0].Bitrate,90);
});
