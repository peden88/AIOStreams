import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { heroDelay, heroSources } from '../src/lib/performance/hero-policy.ts';

test('hero responds quickly to taps and waits during a burst', () => {
  const moves = [0, 100, 160, 240, 1000];
  assert.deepEqual(moves.map((t, i) => heroDelay(t, moves[i - 1] ?? -Infinity, 300)),
    [140, 300, 300, 300, 140]);
});

test('one visible hero and only the newest candidate survive', () => {
  assert.deepEqual(heroSources(undefined, 'a'), ['a']);
  assert.deepEqual(heroSources('a', 'b'), ['a', 'b']);
  assert.deepEqual(heroSources('a', 'c'), ['a', 'c']);
  assert.deepEqual(heroSources('a', 'a'), ['a']);
  assert.deepEqual(heroSources('c', 'c'), ['c']);
});

test('each TV rendering switch is local, independent and linked to its setting', () => {
  const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const panel = read('app/settings/interface.tsx');
  const settings = read('lib/settings/index.ts');
  const provider = read('lib/performance/tv-visuals.tsx');
  assert.match(provider, /host.name === 'android-app' && !!host.tv && tvLayout\(\)/);
  for (const key of ['staticBackground', 'staticPosters', 'skipMenuBlur',
    'reduceTransitions', 'leanBackdrops', 'adaptiveHero']) {
    assert.ok(settings.includes(key + ': local(device<boolean>('));
    assert.ok(panel.includes('useSetting(settings.performance.' + key + ')'));
    assert.ok(provider.includes('useSetting(options.' + key + ')'));
  }
});

test('foreground loading uses the same small ring and leaves countdown text above the green fill', () => {
  const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const indicator = read('components/loading-indicator.tsx');
  assert.ok(indicator.includes('h-7 w-7'));
  assert.ok(indicator.includes('pointer-events-none'));
  assert.ok(indicator.includes('max(56px'));
  assert.ok(indicator.includes('max(72px'));
  assert.ok(indicator.includes('showSpinner={false}'));
  assert.ok(read('features/player/cover.tsx').includes('<LoadingRing'));
  assert.ok(read('features/player/controls.tsx').includes('<FloatingLoadingSpinner name="player-buffering-spinner"'));
  assert.ok(!read('features/player/controls.tsx').includes('<LoadingSpinner'));
  assert.ok(read('features/player/next-episode.tsx').includes('<FloatingLoadingSpinner name="episode-lookup-spinner"'));
  assert.ok(read('app.tsx').includes('<AppLoadingOverlay'));
  assert.ok(read('features/player/vertical-player.css').includes('background: #4ade80;'));
});
