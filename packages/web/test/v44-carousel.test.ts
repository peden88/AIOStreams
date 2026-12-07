import assert from 'node:assert/strict';
import test from 'node:test';
import { channelStep, carouselIndices } from '../src/features/player/channel-carousel-policy.ts';

test('channel steps wrap safely without tuning', () => {
  assert.equal(channelStep(0, -1, 10), 9);
  assert.equal(channelStep(9, 1, 10), 0);
  assert.equal(channelStep(1, -12, 10), 9);
  assert.equal(channelStep(0, 1, 0), -1);
});
test('channel carousel keeps a bounded circular window without duplicate channels', () => {
  assert.deepEqual(carouselIndices(0, 10), [8, 9, 0, 1, 2]);
  assert.deepEqual(carouselIndices(1, 2), [0, 1]);
  assert.deepEqual(carouselIndices(-1, 100), []);
  assert.deepEqual(carouselIndices(0, 10, 1), [0]);
});

import { collectEpisodePages } from '../src/lib/jellyfin/episode-pages.ts';
import { hiddenProfileKey, isHiddenTitle, updateHiddenTitles } from '../src/lib/jellyfin/hidden-titles.ts';
import { premiereEpisodeCount, sameProviders } from '../src/lib/jellyfin/continue-watching.ts';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';

test('episode paging advances by raw length when an overlap contains duplicates', async () => {
  const calls: number[] = [];
  const result = await collectEpisodePages(async (start) => {
    calls.push(start);
    return { Items: (start === 0 ? ['1', '2'] : start === 2 ? ['2', '3'] : ['4']).map(Id => ({ Id })), TotalRecordCount: 5 };
  }, undefined, 2);
  assert.deepEqual(calls, [0, 2, 4]);
  assert.deepEqual(result.Items?.map(i => i.Id), ['1', '2', '3', '4']);
});
test('episode paging stops if a server ignores a subsequent page index', async () => {
  let calls = 0;
  const result = await collectEpisodePages(async () => {
    calls++;
    return { Items: [{ Id: '1' }], TotalRecordCount: 5000 };
  }, undefined, 1);
  assert.equal(calls, 2);
  assert.equal(result.Items?.length, 1);
});
test('hidden titles are scoped to profile, match aliases and can be restored', () => {
  const a: BaseItemDto = { Id: 'a', Type: 'Series', ProviderIds: { Imdb: 'tt1' } };
  const b: BaseItemDto = { Id: 'b', Type: 'Series', ProviderIds: { imdb: 'tt1' } };
  const hidden = updateHiddenTitles([], a, true);
  assert.equal(isHiddenTitle(b, hidden), true);
  assert.equal(isHiddenTitle({ Id: 'ep', Type: 'Episode', SeriesId: 'a' }, hidden), true);
  assert.equal(isHiddenTitle({ Id: 'b', Type: 'Movie' }, hidden), false);
  assert.deepEqual(updateHiddenTitles(hidden, b, false), []);
  assert.notEqual(hiddenProfileKey('server', 'one'), hiddenProfileKey('server', 'two'));
});
test('shared franchise IMDb alone cannot conflate disjoint anime-season identities', () => {
  const a: BaseItemDto = { Id: 'a', Type: 'Series', ProviderIds: { Imdb: 'tt1', Mal: '10' } };
  const b: BaseItemDto = { Id: 'b', Type: 'Series', ProviderIds: { Imdb: 'tt1', AniList: '20' } };
  assert.equal(sameProviders(a, b), false);
  assert.equal(sameProviders(a, { ...b, ProviderIds: { Imdb: 'tt1', Mal: '10' } }), true);
});
test('multi-episode premieres count contiguous available and unstarted episodes only', () => {
  const now = Date.parse('2026-12-07');
  const e = (n: number, extra: Partial<BaseItemDto> = {}): BaseItemDto =>
    ({ Id: String(n), Type: 'Episode', SeriesId: 'a', IndexNumber: n, ParentIndexNumber: 1, PremiereDate: '2026-12-05', ...extra });
  assert.equal(premiereEpisodeCount(e(1), [e(1), e(2), e(2), e(4)], now), 2);
  assert.equal(premiereEpisodeCount(e(1), [e(1), e(2, { PremiereDate: '2026-12-08' }), e(3)], now), 1);
  assert.equal(premiereEpisodeCount(e(1), [e(1), e(2), e(2, { UserData: { Played: true } })], now), 1);
});

import { afterCatalogMotion, noteCatalogMotion, paceArtwork } from '../src/lib/performance/compositor.ts';

test('background row removal waits for animation, but is bounded and cancellable', async () => {
  noteCatalogMotion(100);
  let ran = false;
  const cancelled = afterCatalogMotion(() => assert.fail('cancelled work ran'), 10);
  cancelled();
  await new Promise<void>(resolve => {
    afterCatalogMotion(() => { ran = true; resolve(); }, 5);
    assert.equal(ran, false);
  });
  assert.equal(ran, true);
});

test('artwork commits are paced per frame; focused art is immediate and queued work cancels', () => {
  const previousRAF = globalThis.requestAnimationFrame;
  const previousCancel = globalThis.cancelAnimationFrame;
  const frames = new Map<number, FrameRequestCallback>();
  let serial = 0;
  globalThis.requestAnimationFrame = cb => { frames.set(++serial, cb); return serial; };
  globalThis.cancelAnimationFrame = id => { frames.delete(id); };
  const tick = () => {
    const batch = [...frames.values()];
    frames.clear();
    batch.forEach(cb => cb(0));
  };
  try {
    const painted: string[] = [];
    paceArtwork(() => painted.push('a'), () => false, 2);
    paceArtwork(() => painted.push('b'), () => false, 2);
    const cancel = paceArtwork(() => painted.push('cancelled'), () => false, 2);
    paceArtwork(() => painted.push('c'), () => false, 2);
    paceArtwork(() => painted.push('focused'), () => true, 2);
    cancel();
    assert.deepEqual(painted, ['focused']);
    tick();
    assert.deepEqual(painted, ['focused', 'a', 'b']);
    tick();
    assert.deepEqual(painted, ['focused', 'a', 'b', 'c']);
    assert.equal(frames.size, 0);
  } finally {
    globalThis.requestAnimationFrame = previousRAF;
    globalThis.cancelAnimationFrame = previousCancel;
  }
});
