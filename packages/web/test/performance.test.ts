import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import {
  adjacentIds,
  matchingProfile,
  PRESETS,
  rowMargins,
  rowWindow,
} from '../src/lib/performance/policy.ts';
import { BackgroundQueue } from '../src/lib/performance/queue.ts';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test('presets round-trip and any override becomes Custom', () => {
  for (const key of ['quality', 'balanced', 'performance', 'ultra'] as const) {
    assert.equal(matchingProfile(PRESETS[key]), key);
    const changed = { ...PRESETS[key], artwork: 0 };
    assert.equal(matchingProfile(changed), 'custom');
    assert.equal(matchingProfile(PRESETS[key]), key);
  }
});

test('directional lookahead reverses and grows with its setting', () => {
  assert.equal(rowMargins(4, 1), '400px 0px 1440px 0px');
  assert.equal(rowMargins(4, -1), '1440px 0px 400px 0px');
  assert.equal(rowMargins(0, 1), '400px 0px 400px 0px');
});

test('adjacent seasons are ordered by proximity, skip specials, obey boundaries', () => {
  const seasons = [0, 1, 2, 3, 4, 5].map((IndexNumber) => ({
    Id: String(IndexNumber),
    IndexNumber,
  }));
  assert.deepEqual(adjacentIds(seasons, '3', 2), ['4', '2', '5', '1']);
  assert.deepEqual(adjacentIds(seasons, '1', 2), ['2', '3']);
  assert.deepEqual(adjacentIds(seasons, '5', 1), ['4']);
  assert.deepEqual(adjacentIds(seasons, '3', 0), []);
  assert.deepEqual(adjacentIds(seasons, 'missing', 2), []);
});

test('queue bounds in-flight tasks, gives nearby titles priority, and deduplicates', async () => {
  const queue = new BackgroundQueue(() => 2);
  const signal = new AbortController().signal;
  const gate = deferred();
  const started: string[] = [];
  const make = (key: string, priority: number) =>
    queue.enqueue(key, priority, signal, async () => {
      started.push(key);
      await gate.promise;
    });
  const low = make('image', 5);
  const rows = make('row', 2);
  const high = make('title', 0);
  assert.strictEqual(make('title', 0), high);
  await tick();
  assert.deepEqual(started, ['title', 'row']);
  assert.strictEqual(make('row', 2), rows);
  gate.resolve();
  await Promise.all([low, rows, high]);
  assert.deepEqual(started, ['title', 'row', 'image']);
});

test('dropping speculative work does not start stale tasks or deadlock the queue', async () => {
  const queue = new BackgroundQueue(() => 1, 2);
  const gate = deferred();
  const alive = new AbortController();
  const stale = new AbortController();
  const completed: string[] = [];
  const first = queue.enqueue('first', 0, alive.signal, () => gate.promise);
  await tick();
  const ignored = queue.enqueue('old', 0, stale.signal, async () => {
    throw new Error('must not run');
  });
  stale.abort();
  const a = queue.enqueue('a', 3, alive.signal, async () => {
    completed.push('a');
  });
  const b = queue.enqueue('b', 2, alive.signal, async () => {
    completed.push('b');
  });
  const c = queue.enqueue('c', 1, alive.signal, async () => {
    completed.push('c');
  });
  gate.resolve();
  await Promise.all([first, ignored, a, b, c]);
  assert.deepEqual(completed, ['c', 'b']);
});

test('failed work releases its slot and a changed limit is respected', async () => {
  let limit = 1;
  const queue = new BackgroundQueue(() => limit);
  const signal = new AbortController().signal;
  const gate = deferred();
  const a = queue.enqueue('a', 0, signal, () => gate.promise);
  await tick();
  let ran = false;
  const b = queue.enqueue('b', 1, signal, async () => {
    throw new Error('offline');
  });
  const c = queue.enqueue('c', 2, signal, async () => {
    ran = true;
  });
  await tick();
  assert.equal(ran, false);
  limit = 2;
  gate.resolve();
  await Promise.all([a, b, c]);
  assert.equal(ran, true);
});

test('vertical row window preserves a focused row and only parks measured rows', () => {
  assert.deepEqual(rowWindow(true, false, false, true, true, 300), {
    draw: true,
    parked: false,
  });
  assert.deepEqual(rowWindow(true, true, false, false, true, 300), {
    draw: true,
    parked: false,
  });
  assert.deepEqual(rowWindow(true, false, true, false, true, 300), {
    draw: true,
    parked: false,
  });
  assert.deepEqual(rowWindow(true, false, false, false, true, 300), {
    draw: false,
    parked: true,
  });
  assert.deepEqual(rowWindow(true, false, false, false, true, 0), {
    draw: false,
    parked: false,
  });
  assert.deepEqual(rowWindow(false, false, false, false, true, 300), {
    draw: true,
    parked: false,
  });
});

// Exercise the same shared cache pattern the row/metadata hooks use.
test('foreground query joins an already-running speculation instead of requesting twice', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  const queue = new BackgroundQueue(() => 1);
  const signal = new AbortController().signal;
  const gate = deferred();
  let requests = 0;
  const options = {
    queryKey: ['jf', 'server', 'user', 'seasons', 'series'],
    queryFn: async () => {
      requests++;
      await gate.promise;
      return ['season1', 'season2'];
    },
  };
  const speculative = queue.enqueue(
    JSON.stringify(options.queryKey),
    0,
    signal,
    () => client.prefetchQuery(options)
  );
  await tick();
  const visible = client.fetchQuery(options);
  gate.resolve();
  assert.deepEqual(await visible, ['season1', 'season2']);
  await speculative;
  assert.equal(requests, 1);
  assert.deepEqual(await client.fetchQuery(options), ['season1', 'season2']);
  assert.equal(requests, 1);
  client.clear();
});

test('foreground metadata does not wait for a saturated speculative queue', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const queue = new BackgroundQueue(() => 1);
  const signal = new AbortController().signal;
  const gate = deferred();
  const speculation = queue.enqueue('artwork', 5, signal, () => gate.promise);
  await tick();
  assert.equal(
    await client.fetchQuery({
      queryKey: ['jf', 'server', 'user', 'item', 'title'],
      queryFn: async () => 'visible title',
    }),
    'visible title'
  );
  gate.resolve();
  await speculation;
  client.clear();
});
