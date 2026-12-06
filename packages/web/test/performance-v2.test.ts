import assert from 'node:assert/strict';
import test from 'node:test';
import { PRESETS, PERFORMANCE_CHOICES, memoryLevel, resourceLimits, shouldPageAhead } from '../src/lib/performance/policy.ts';
import { BackgroundQueue } from '../src/lib/performance/queue.ts';

test('Ultra values are all valid device settings', () => {
  for (const key of Object.keys(PERFORMANCE_CHOICES) as (keyof typeof PERFORMANCE_CHOICES)[]) {
    assert.ok((PERFORMANCE_CHOICES[key] as readonly number[]).includes(PRESETS.ultra[key]));
  }
  assert.equal(resourceLimits(PRESETS.ultra, 'normal', false).pending, 192);
  assert.equal(resourceLimits(PRESETS.ultra, 'normal', false).urlLimit, 1200);
});
test('memory pressure and playback reduce speculation without changing selected profile', () => {
  const ultra = PRESETS.ultra;
  const total = 4 * 1024 ** 3;
  const sample = { total, available: 1024 ** 3, threshold: 128 * 1024 ** 2, low: false };
  assert.equal(memoryLevel(sample), 'normal');
  assert.equal(memoryLevel({ ...sample, available: 400 * 1024 ** 2 }), 'elevated');
  assert.equal(memoryLevel({ ...sample, low: true }), 'pressure');
  assert.equal(resourceLimits(ultra, 'pressure', false).concurrency, 0);
  assert.equal(resourceLimits(ultra, 'pressure', false).cacheMb, 24);
  assert.equal(resourceLimits(ultra, 'pressure', false).forceVirtualize, true);
  assert.equal(resourceLimits(ultra, 'normal', false).forceVirtualize, false);
  assert.equal(resourceLimits(ultra, 'elevated', false).concurrency, 2);
  assert.equal(resourceLimits(ultra, 'normal', true).concurrency, 0);
  assert.equal(resourceLimits(ultra, 'unknown', false).cacheMb, 48);
  assert.equal(ultra.cacheMb, 96);
});
test('horizontal prefetch requires a focused title near the end', () => {
  assert.equal(shouldPageAhead(-1, 20, 10), false);
  assert.equal(shouldPageAhead(1, 20, 10), false);
  assert.equal(shouldPageAhead(10, 20, 10), true);
  assert.equal(shouldPageAhead(18, 20, 4), false);
});
test('queue pauses and resumes without reserving every slot for artwork', async () => {
  let limit = 0;
  const q = new BackgroundQueue(() => limit);
  const signal = new AbortController().signal;
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const a = q.enqueue('art:1', 5, signal, async () => { order.push('art1'); await gate; });
  const b = q.enqueue('art:2', 5, signal, async () => { order.push('art2'); await gate; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(q.stats().running, 0);
  limit = 2; q.refresh();
  await new Promise(resolve => setImmediate(resolve));
  const c = q.enqueue('title', 0, signal, async () => { order.push('title'); });
  await c;
  assert.deepEqual(order, ['art1', 'title']);
  release(); await Promise.all([a, b]);
  assert.equal(q.stats().running, 0);
});
