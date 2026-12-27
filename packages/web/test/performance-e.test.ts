import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { warmVersions, claimVersions } from '../src/lib/performance/version-warmup.ts';

function request() {
  const client = {};
  const key = ['jf', 'server', 'user', 'playback-info', 'episode', null];
  const signals: AbortSignal[] = [];
  const pending: ((value: {}) => void)[] = [];
  let saved = 0;
  const start = () => warmVersions(client, key, signal => {
    signals.push(signal);
    return new Promise(resolve => pending.push(resolve));
  }, () => { saved++; });
  return { client, key, start, signals, pending, saved: () => saved };
}

test('only the last departing preload owner cancels, and a fast return reuses the same POST', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = request();
  const a = h.start(), b = h.start();
  a(); a();
  t.mock.timers.tick(500);
  assert.equal(h.signals[0].aborted, false);
  b();
  t.mock.timers.tick(199);
  const c = h.start();
  assert.equal(h.signals.length, 1);
  c();
  t.mock.timers.tick(200);
  assert.equal(h.signals[0].aborted, true);
  assert.equal(claimVersions(h.client, h.key), undefined);
  const d = h.start();
  h.pending[0]({});
  await Promise.resolve();
  assert.equal(h.saved(), 0);
  assert.equal(h.signals[1].aborted, false);
  h.pending[1]({});
  await Promise.resolve();
  assert.equal(h.saved(), 1);
  d();
});

test('foreground user adopts lookup without cancelling it or writing stale results', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = request();
  h.start()();
  assert.equal(claimVersions({},h.key), undefined);
  assert.equal(claimVersions(h.client,[...h.key, 'download']), undefined);
  const real = claimVersions(h.client, h.key);
  assert.ok(real);
  t.mock.timers.tick(400);
  assert.equal(h.signals[0].aborted, false);
  const result = { MediaSources: [] };
  h.pending[0](result);
  assert.equal(await real, result);
  assert.equal(h.saved(), 0);
  assert.equal(claimVersions(h.client, h.key), undefined);
});

test('failed speculation leaves future playback free to retry', async () => {
  const cache = {};
  warmVersions(cache, ['list'], async () => { throw Error('offline'); }, () => assert.fail());
  await Promise.resolve();
  assert.equal(claimVersions(cache, ['list']), undefined);
});

test('all three controls are local and native cleanup keeps surface handoff', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const panel = read('../src/app/settings/interface.tsx');
  const store = read('../src/lib/settings/index.ts');
  for (const key of ['cancelObsolete','subtitlePriority','releasePlayback']) {
    assert.ok(store.includes(key + ': local(device<boolean>('));
    assert.ok(panel.includes('useSetting(settings.performance.' + key + ')'));
  }
  const native = (module: string, path: string) =>
    read('../../android/' + module + '/src/main/kotlin/io/github/viren070/aiostreams/' + module + '/' + path + '.kt');
  const channel = native('playback', 'PlayerChannel');
  assert.match(channel, /retireMedia\(\)[\s\S]*thumbnailImages.clear\(\)/);
  assert.match(channel, /generation != mediaGeneration\) return@post/);
  assert.match(channel, /retainSurface[\s\S]*postDelayed\(timeout, 15_000\)/);
  assert.match(native('exoplayer', 'ExoEngine'), /loadId != owner \|\| this.url != file/);
  const subs = native('exoplayer','subtitles/Subtitles');
  assert.match(subs, /deferFonts && !needsFonts/);
  assert.match(subs, /chosen && needsFonts\) startFontsIfNeeded/);
});
