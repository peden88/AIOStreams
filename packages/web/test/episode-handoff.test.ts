import test from 'node:test';
import { preparation } from '../src/lib/performance/playback-policy.ts';
import assert from 'node:assert/strict';
import { prepareEpisode, incomingEpisode } from '../src/lib/performance/episode-handoff.ts';

function fixture(ready: Promise<string> | null = Promise.resolve('http://localhost/file')) {
  const session = {};
  const source = { Id: 'v2' };
  let closed = 0, cancelled = 0, corrupt: (() => void) | undefined;
  const requests: string[] = [];
  const stream = ready && {
    ready,
    stats: () => () => {},
    close() { closed++; },
    onCorrupt(listener: () => void) {
      corrupt = listener;
      return () => { corrupt = undefined; };
    },
  };
  const slot = prepareEpisode(session, 'e2', source, stream, 'https://test.invalid/file',
    { key: 'test' }, (token, url, headers) => {
      assert.equal(headers?.key, 'test');
      requests.push(url);
      return () => { cancelled++; };
    });
  return { session, source, stream, requests, slot, counts: () => [closed, cancelled],
    corrupt: () => corrupt?.(), incoming: () => incomingEpisode(session, 'e2', source) };
}

test('only the exact selected source in the same session can claim a ready stream once', async () => {
  const h = fixture();
  await Promise.resolve();
  assert.equal(h.incoming(), undefined);
  assert.equal(h.slot.transfer('e2', 'v2'), true);
  h.slot.release();
  assert.equal(incomingEpisode({}, 'e2', h.source), undefined);
  assert.equal(incomingEpisode(h.session, 'e3', h.source), undefined);
  assert.equal(incomingEpisode(h.session, 'e2', { ...h.source }), undefined);
  const entry = h.incoming()!;
  const owned = entry.claim()!;
  assert.equal(owned.url, 'http://localhost/file');
  assert.equal(owned.stream, h.stream);
  assert.equal(h.incoming(), undefined);
  assert.equal(entry.claim(), undefined);
  h.slot.discard();
  h.corrupt();
  assert.deepEqual(h.counts(), [0, 0]);
  owned.stream!.close();
  assert.deepEqual(h.counts(), [1, 0]);
});

test('a direct link hands off the same token without allocating an engine stream', async () => {
  const h = fixture(null);
  await Promise.resolve();
  assert.deepEqual(h.requests, ['https://test.invalid/file']);
  assert.ok(h.slot.transfer('e2', 'v2'));
  const next = h.incoming()!.claim()!;
  assert.ok(next.token);
  assert.equal(next.stream, undefined);
  assert.equal(next.url, h.requests[0]);
});

test('dismissal, version changes and corruption release exactly once', async () => {
  for (const reason of ['cancel', 'episode', 'version', 'corrupt']) {
    const h = fixture();
    await Promise.resolve();
    if (reason === 'episode') assert.equal(h.slot.transfer('e3', 'v2'), false);
    if (reason === 'version') assert.equal(h.slot.transfer('e2', 'new'), false);
    if (reason === 'corrupt') {
      assert.ok(h.slot.transfer('e2', 'v2'));
      h.corrupt();
    }
    h.slot.release();
    h.slot.release();
    assert.equal(h.incoming(), undefined);
    assert.deepEqual(h.counts(), [1, 1]);
  }
});

test('pending and failed streams cannot delay or replace a normal start', async () => {
  const delayed = Promise.withResolvers<string>();
  const h = fixture(delayed.promise);
  assert.equal(h.slot.transfer('e2', 'v2'), false);
  delayed.resolve('http://localhost/late');
  const failed = fixture(Promise.reject(new Error('offline')));
  await new Promise(resolve => setImmediate(resolve));
  for (const f of [h, failed]) {
    assert.equal(f.incoming(), undefined);
    assert.deepEqual(f.requests, []);
    assert.deepEqual(f.counts(), [1, 0]);
  }
});

test('abandoned and superseded navigations expire without touching later streams', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = fixture(), b = fixture(), c = fixture();
  await Promise.resolve();
  a.slot.transfer('e2', 'v2');
  b.slot.transfer('e2', 'v2');
  assert.deepEqual(a.counts(), [1, 1]);
  assert.deepEqual(b.counts(), [0, 0]);
  t.mock.timers.tick(8000);
  assert.deepEqual(b.counts(), [1, 1]);
  assert.equal(b.incoming(), undefined);
  t.mock.timers.tick(52000);
  assert.deepEqual(c.counts(), [1, 1]);
});

const head = (ahead: number) => ({
  positionMs: 1000, buffered: [{ startMs: 0, endMs: 1000 + ahead }],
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
