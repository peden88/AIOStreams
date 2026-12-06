import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { matchingProfile, PRESETS, PERFORMANCE_CHOICES, resourceLimits } from '../src/lib/performance/policy.ts';
import { focusDwell, framePressure, metadataFreshness, predictionIndices, spacerRuns } from '../src/lib/performance/v3.ts';

test('all V2 presets retain their names and Adaptive round-trips with overrides', () => {
  for (const [name, policy] of Object.entries(PRESETS)) {
    assert.equal(matchingProfile(policy), name);
    assert.equal(matchingProfile({...policy, compactRows: false}), 'custom');
    for (const key of Object.keys(PERFORMANCE_CHOICES) as (keyof typeof PERFORMANCE_CHOICES)[]) {
      assert.ok((PERFORMANCE_CHOICES[key] as readonly number[]).includes(policy[key]));
    }
  }
});

test('compaction preserves all logical card indices and geometry', () => {
  for (const count of [0, 1, 20, 40, 60, 400, 1000]) {
    for (const start of [0, 1, 10, 37, 120, 500]) {
      const visible = Array.from({ length: count }, (_, i) => i >= start && i < start + 15);
      const runs = spacerRuns(visible);
      assert.deepEqual(runs.flatMap(r => Array(r.count).fill(r.drawn)), visible);
      assert.ok(runs.length <= 17);
      for (let i = 0, expected = 0; i < runs.length; i++) {
        assert.equal(runs[i].start, expected);
        expected += runs[i].count;
      }
    }
  }
});

test('direction predictions stay bounded, reverse safely and never include focused title', () => {
  assert.deepEqual(predictionIndices(6, 10, 1, 4), [7, 8, 9]);
  assert.deepEqual(predictionIndices(2, 10, -1, 4), [1, 0]);
  assert.deepEqual(predictionIndices(0, 10, -1, 5), []);
  assert.deepEqual(predictionIndices(-1, 10, 1, 5), []);
  assert.deepEqual(predictionIndices(5, 10, 1, 0), []);
});

test('metadata freshness is bounded and next-up never becomes long-lived', async () => {
  assert.equal(metadataFreshness(60, 'title'), 3_600_000);
  assert.equal(metadataFreshness(60, 'seasons'), 1_800_000);
  assert.equal(metadataFreshness(60, 'episodes'), 900_000);
  assert.equal(metadataFreshness(60, 'nextUp'), 30_000);
  assert.equal(metadataFreshness(0, 'title'), 30_000);
  const qc = new QueryClient();
  let calls = 0;
  const key = ['jf', 'server', 'user', 'item', '123'];
  const options = { queryKey: key, queryFn: async () => ++calls, staleTime: metadataFreshness(30, 'title') };
  try {
    assert.equal(await qc.fetchQuery(options), 1);
    assert.equal(await qc.fetchQuery(options), 1);
    await qc.invalidateQueries({queryKey: ['jf','server','user']});
    assert.equal(await qc.fetchQuery(options), 2);
    assert.equal(qc.getQueryData(['jf','server','other','item','123']), undefined);
  } finally { qc.clear(); }
});

test('frame pressure hysteresis leaves manual profiles alone and preserves playback/memory safety', () => {
  assert.deepEqual(framePressure(false, 0, 0.25), { busy: true, good: 0 });
  assert.deepEqual(framePressure(true, 0, 0.02), { busy: true, good: 1 });
  assert.deepEqual(framePressure(true, 1, 0.12), { busy: true, good: 0 });
  assert.deepEqual(framePressure(true, 2, 0.02), { busy: false, good: 0 });
  const normal = resourceLimits(PRESETS.adaptive, 'normal', false, false);
  const busy = resourceLimits(PRESETS.adaptive, 'normal', false, true);
  assert.ok(busy.workers < normal.workers);
  assert.ok(busy.rows < normal.rows);
  assert.ok(busy.concurrency < normal.concurrency);
  assert.equal(busy.predictiveTitles, 0);
  assert.equal(resourceLimits(PRESETS.adaptive, 'pressure', false, true).concurrency, 0);
  assert.equal(resourceLimits(PRESETS.adaptive, 'normal', true, true).concurrency, 0);
  assert.deepEqual(resourceLimits(PRESETS.ultra, 'normal', false, true), resourceLimits(PRESETS.ultra, 'normal', false, false));
});

test('adaptive focus dwell backs off on rapid repeat without changing manual settings', () => {
  assert.equal(focusDwell(150, 60, true), 350);
  assert.equal(focusDwell(150, 200, true), 150);
  assert.equal(focusDwell(400, 60, true), 400);
  assert.equal(focusDwell(150, 60, false), 150);
});
