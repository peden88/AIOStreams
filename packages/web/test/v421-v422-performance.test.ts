import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { BackgroundQueue } from '../src/lib/performance/queue.ts';
import { PRESETS, resourceLimits } from '../src/lib/performance/policy.ts';

test('cancelled speculative owners release pending work immediately, even while paused', async () => {
  const q = new BackgroundQueue(() => 0);
  const owner = new AbortController();
  let ran = false;
  const p = q.enqueue('obsolete', 1, owner.signal, async () => { ran = true; });
  owner.abort();
  await p;
  assert.equal(q.stats().pending, 0);
  assert.equal(q.stats().discarded, 1);
  assert.equal(ran, false);
});

test('shared speculation survives an obsolete owner and respects the remaining priority', async () => {
  let limit = 0;
  const q = new BackgroundQueue(() => limit);
  const first = new AbortController();
  const second = new AbortController();
  const order: string[] = [];
  const a = q.enqueue('same', 0, first.signal, async () => { order.push('obsolete'); });
  const b = q.enqueue('same', 5, second.signal, async () => { order.push('shared'); });
  assert.equal(a, b);
  const c = q.enqueue('visible', 2, second.signal, async () => { order.push('visible'); });
  first.abort();
  limit = 1; q.refresh();
  await Promise.all([a,b,c]);
  assert.deepEqual(order, ['visible','shared']);
});

test('playback suspends speculative rows, artwork and requests; pressure limits retained pages', () => {
  const paused = resourceLimits(PRESETS.ultra, 'normal', true);
  assert.equal(paused.rows, 0);
  assert.equal(paused.artwork, 0);
  assert.equal(paused.concurrency, 0);
  assert.equal(paused.retainedPages, 4);
  assert.equal(resourceLimits(PRESETS.ultra, 'pressure', false).retainedPages, 1);
  assert.equal(resourceLimits(PRESETS.ultra, 'elevated', false).retainedPages, 2);
});

const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
test('search passes abort signals and never exposes placeholder results as current matches', () => {
  const queries = read('lib/jellyfin/queries.ts').split('export function useSearch(')[1].split('/** What the item pages show')[0];
  assert.equal((queries.match(/queryFn: \(\{ signal \}\)/g) ?? []).length, 2);
  assert.equal((queries.match(/\}, signal\)/g) ?? []).length, 2);
  const search = read('app/search/page.tsx');
  assert.match(search, /requestTerm = query === typed \? query : ''/);
  assert.match(search, /mixed\.isPlaceholderData \? \[\]/);
  assert.match(search, /!suggestions\.isPlaceholderData/);
});

test('upstream watched reporting is gated by successful continuation and retains availability checks', () => {
  const next = read('features/player/next-episode.tsx');
  assert.match(next, /if \(key === 'next' && past.current\) finish\(\)/);
  assert.match(next, /if \(decision.kind === 'play'\) \{\s*leave\(\)/);
  assert.match(next, /if \(!continuationShowsPicker\(decision, automatic, key !== 'next'\)\)/);
  assert.match(read('app/player/page.tsx'), /const finish = useReporting/);
});
