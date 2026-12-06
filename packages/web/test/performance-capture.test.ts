import assert from 'node:assert/strict';
import test from 'node:test';
import { summary, measureRequest } from '../src/lib/performance/capture.ts';

test('capture percentiles handle empty and unsorted samples', () => {
  assert.deepEqual(summary([]), { count: 0, p50Ms: null, p95Ms: null });
  assert.deepEqual(summary([50, 10, 20, 30, 40]), { count: 5, p50Ms: 30, p95Ms: 50 });
});
test('inactive capture preserves result and rejection of request', async () => {
  assert.equal(await measureRequest('title', async () => 42), 42);
  await assert.rejects(measureRequest('episodes', async () => { throw Error('offline'); }), /offline/);
});
