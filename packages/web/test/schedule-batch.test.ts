import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleBatch } from '../src/lib/jellyfin/schedule-batch.ts';

test('only batch misses together and retain the parent and episode identity', async () => {
  const batch = scheduleBatch(async ids => {
    assert.deepEqual(ids, ['a','b','c']);
    return { schedules: [{ id:'a', series:{ Id:'a', Type:'Series' }, episodes:[{ Id:'e' }] },
      { id:'b', series:{ Id:'b', Type:'Series' }, episodes: [] }] };
  });
  const [a,b,c] = await Promise.all(['a','b','c'].map(batch));
  assert.equal(a?.episodes[0].SeriesId, 'a');
  assert.equal(a?.episodes[0].Type, 'Episode');
  assert.equal(b, undefined);
  assert.equal(c, undefined);
});
test('a rolled-back server falls back to Jellyfin', async () => {
  assert.equal(await scheduleBatch(async () => { throw Error('404'); })('a'), undefined);
});
