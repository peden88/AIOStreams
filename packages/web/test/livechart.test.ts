import test from 'node:test';
import assert from 'node:assert/strict';
import { liveChartTime } from '../src/lib/jellyfin/livechart.ts';

const date = '2027-01-15';
const now = Date.parse(date);
const item = { Type: 'Episode' as const, SeasonId: 's', ParentIndexNumber: 2, IndexNumber: 4, PremiereDate: date };
const season = { Id: 's', IndexNumber: 2, ProviderIds: { MyAnimeList: '123', AniList: '456' } };
const release = (hour: number, approximate = false) => ({ releaseState: { nextRelease: {
  date: date + 'T' + hour + ':30:00Z', timeIsApproximate: approximate, numberRange: { minNumber: 4, size: 1 },
} } });
const entry = { malUrl: 'https://myanimelist.net/anime/123/Name', anilistUrl: 'https://anilist.co/anime/456',
  releaseSchedules: { nodes: [release(20), release(16), release(15, true)] } };

test('a missing time gets the earliest confirmed matching LiveChart release', () => {
  assert.equal(liveChartTime(item, season, [entry], now), Date.parse(date + 'T16:30:00Z'));
  assert.equal(liveChartTime(item, { ...season, ProviderIds: { MyAnimeList: '123' } }, [entry], now), Date.parse(date + 'T16:30:00Z'));
});
test('conflicts, placeholders, other episodes and delayed dubs leave the date alone', () => {
  for (const candidate of [
    { ...entry, anilistUrl: 'https://anilist.co/anime/999' },
    { ...entry, releaseSchedules: { nodes: [release(16, true)] } },
    { ...entry, releaseSchedules: { nodes: [{ releaseState: { nextReleasePlaceholder: {} } }] } },
  ]) assert.equal(liveChartTime(item, season, [candidate], now), undefined);
  for (const other of [{ ...item, SeasonId: 'different' }, { ...item, IndexNumber: 5 },
    { ...item, PremiereDate: undefined }, { ...item, PremiereDate: '2027-01-16' }])
    assert.equal(liveChartTime(other, season, [entry], now), undefined);
  assert.equal(liveChartTime(item, season, [entry, entry], now), undefined);
  assert.equal(liveChartTime(item, season, [entry], Date.parse(date + 'T17:00:00Z')), undefined);
});

test('a blocked lookup leaves queued titles date-only with one network request', async t => {
  const { loadLiveChart } = await import('../src/lib/jellyfin/livechart.ts');
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('Forbidden', { status: 403 }));
  const signal = new AbortController().signal;
  assert.deepEqual(await Promise.all([loadLiveChart('First show', signal), loadLiveChart('Second show', signal)]), [[], []]);
  assert.equal(request.mock.callCount(), 1);
});
