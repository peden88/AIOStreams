import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bufferedAhead, preparation, stallWatch } from '../src/lib/performance/playback-policy.ts';
import { previewCache } from '../src/lib/performance/preview-cache.ts';
import { playbackTrace, playbackSample, clearPlaybackSample } from '../src/lib/performance/playback-sample.ts';

const head = (ahead: number) => ({
  positionMs: 1000, buffered: [{ startMs: 0, endMs: 1000 + ahead }],
});

test('dead buffer retries at 15 s and a seek gets its own grace period', () => {
  const h = head(0);
  h.buffered.push({ startMs: 1100, endMs: 99000 });
  assert.equal(bufferedAhead(h), 0);
  const stalled = stallWatch(0, h, false);
  const seeking = stallWatch(0, h, true);
  h.buffered[1].endMs += 4000;
  assert.equal(stalled(14999), false);
  assert.equal(stalled(15000), true);
  assert.equal(seeking(15000), false);
  assert.equal(seeking(25000), true);
});

test('continuous growth extends recovery but can never exceed 45 s', () => {
  const h = head(0);
  const expired = stallWatch(0, h, false);
  for (let t = 1000; t < 45000; t += 1000) {
    h.buffered[0].endMs += 500;
    assert.equal(expired(t), false);
  }
  assert.equal(expired(45000), true);
  const again = stallWatch(0, h, false);
  h.buffered[0].endMs += 500;
  assert.equal(again(10000), false);
  h.buffered[0].endMs -= 500;
  assert.equal(again(20000), false);
  h.buffered[0].endMs += 500;
  assert.equal(again(25000), true);
});

test('next stream uses play time, hysteresis, memory and the fully buffered tail', () => {
  assert.equal(preparation(head(1000), 60000, 1, 'open', false), 'none');
  assert.equal(preparation(head(6000), 60000, 1, 'none', false), 'list');
  assert.equal(preparation(head(16000), 60000, 1, 'list', false), 'open');
  assert.equal(preparation(head(16000), 60000, 2, 'list', false), 'list');
  assert.equal(preparation(head(9000), 60000, 1, 'open', false), 'open');
  assert.equal(preparation(head(20000), 60000, 1, 'open', true), 'list');
  assert.equal(preparation(head(2000), 3000, 1, 'none', false), 'open');
  assert.equal(preparation({ positionMs: 0, buffered: [] }, 60000, 1, 'none', false), 'list');
});

test('previews share work, close the oldest sheet and shrink on pressure', async t => {
  let low = false;
  const closed: number[] = [];
  let fetched = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(String(++fetched)));
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true,
    value: async (blob: Blob, opts: ImageBitmapOptions) => {
      const id = Number(await blob.text());
      return { width: opts.resizeWidth, height: opts.resizeHeight, close: () => closed.push(id) };
    } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'createImageBitmap', previous);
    else Reflect.deleteProperty(globalThis, 'createImageBitmap');
  });
  const cache = previewCache(String, 1600, 900, () => low);
  const first = cache.read(0);
  assert.equal(cache.read(0), first);
  await first;
  await cache.read(1);
  await cache.read(0);
  await cache.read(2);
  assert.deepEqual(closed, [2]);
  low = true;
  const small = await cache.read(3);
  assert.equal(small.width, 800);
  assert.deepEqual(closed, [2,1,3]);
  cache.stop();
  cache.stop();
  assert.deepEqual(closed, [2,1,3,4]);
  await assert.rejects(cache.read(0));
});

test('stopping during preview decode disposes the late bitmap exactly once', async t => {
  let finish!: (value: unknown) => void;
  let started!: () => void;
  const decoding = new Promise<void>(resolve => { started = resolve; });
  let closed = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response('sheet'));
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true,
    value: () => new Promise(resolve => { finish = resolve; started(); }) });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'createImageBitmap', previous);
    else Reflect.deleteProperty(globalThis, 'createImageBitmap');
  });
  const cache = previewCache(String, 3200, 1800, () => false);
  const read = cache.read(0);
  await decoding;
  cache.stop();
  finish({ width: 3200, height: 1800, close: () => closed++ });
  await assert.rejects(read);
  assert.equal(closed, 1);
});

test('latest playback timings count each stall once and ignore later restarts', () => {
  const trace = playbackTrace(1000, true);
  trace.publish();
  trace.mark('load', 1100);
  trace.mark('frame', 2000);
  trace.mark('frame', 3500);
  trace.waiting(true, 5000);
  trace.waiting(true, 5500);
  trace.waiting(false, 6000);
  trace.heap(100);
  trace.heap(90);
  assert.deepEqual(playbackSample(), { load: 100, frame: 1000, transition: 1000,
    stalls: 1, stalledMs: 1000, peakHeap: 100 });
  clearPlaybackSample();
  assert.equal(playbackSample(), undefined);
});

test('each Build D option is independently device-local and exposed in the panel', () => {
  const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const panel = read('app/settings/interface.tsx');
  const store = read('lib/settings/index.ts');
  for (const key of ['progressRecovery', 'adaptiveNext', 'boundTrickplay', 'playbackMetrics']) {
    assert.ok(store.includes(key + ': local(device<boolean>('));
    assert.ok(panel.includes('useSetting(settings.performance.' + key + ')'));
  }
});
