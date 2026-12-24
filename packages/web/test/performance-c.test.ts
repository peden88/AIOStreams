import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artworkPressure, artworkBudget } from '../src/lib/performance/policy.ts';
import { holdArtwork, keepDrawn, setDrawnBudget, drawnUsage } from '../src/lib/artwork/drawn.ts';
import { suspendHomeWork, homePaused } from '../src/lib/performance/home-idle.ts';
import { BackgroundQueue } from '../src/lib/performance/queue.ts';

test('a 4 GiB TV shrinks immediately and recovers in steps after pressure', () => {
  const mib = 1024 ** 2;
  const read = artworkPressure();
  const free = (n: number, low = false) => read({
    available: n*mib, total: 4096*mib, threshold: 150*mib, low,
  });
  assert.equal(free(900), 'normal');
  assert.equal(free(450), 'elevated');
  assert.equal(free(2000, true), 'pressure');
  assert.equal(free(900), 'pressure');
  assert.equal(free(-1), 'pressure');
  assert.equal(free(900), 'pressure');
  assert.equal(free(900), 'elevated');
  assert.equal(free(900), 'elevated');
  assert.equal(free(900), 'normal');
  assert.ok(artworkBudget('normal', true).urls < artworkBudget('normal', false).urls);
  assert.ok(artworkBudget('pressure', true).bytes < artworkBudget('elevated', true).bytes);
});

test('trim evicts old copies but preserves an image in use by two cards', () => {
  const revoked: string[] = [];
  const maker = { postMessage: (msg: {revoke:string}) => revoked.push(msg.revoke) } as unknown as Worker;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', {configurable:true, value:{href:'https://test.invalid/'}});
  try {
    for (const src of ['first', 'second', 'last']) keepDrawn('/' + src,
      {src, bytes: 4_000_000, maker, width: 100, height: 100});
    const a = holdArtwork('first'), b = holdArtwork('first');
    setDrawnBudget(6_000_000);
    assert.deepEqual(revoked, ['second']);
    assert.equal(drawnUsage().bytes, 4_000_000);
    a();
    assert.deepEqual(revoked, ['second']);
    b();
    assert.deepEqual(revoked, ['second','first']);
  } finally {
    setDrawnBudget(24_000_000);
    if (previous) Object.defineProperty(globalThis, 'location', previous);
    else Reflect.deleteProperty(globalThis, 'location');
  }
});

test('queued speculative work resumes once and discarded work never starts', async () => {
  const queue = new BackgroundQueue(() => homePaused() ? 0 : 1);
  const a = new AbortController(), b = new AbortController();
  const ran: string[] = [];
  suspendHomeWork(true);
  try {
    const jobs = [queue.enqueue('one', 1, a.signal, async () => ran.push('one')),
      queue.enqueue('two', 2, b.signal, async () => ran.push('two'))];
    await Promise.resolve();
    assert.deepEqual(ran, []);
    a.abort();
    suspendHomeWork(false);
    queue.refresh();
    await Promise.all(jobs);
    assert.deepEqual(ran, ['two']);
  } finally { suspendHomeWork(false); }
});

test('menu preparation only reads existing playback results and uses metadata queries', () => {
  const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const menu = read('features/player/prepare-menus.tsx');
  assert.match(menu, /query.getQueryData\(options\(id\).queryKey\)/);
  assert.doesNotMatch(menu, /query.fetchQuery|requestPlaybackInfo|query.prefetchQuery\(options/);
  const panel = read('app/settings/interface.tsx');
  const store = read('lib/settings/index.ts');
  for (const key of ['adaptiveArtwork', 'prepareMenus', 'playbackPriority']) {
    assert.ok(store.includes(key + ': local(device<boolean>('));
    assert.ok(panel.includes('useSetting(settings.performance.' + key + ')'));
  }
});
