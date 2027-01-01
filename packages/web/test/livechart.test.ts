import test from 'node:test';
import assert from 'node:assert/strict';
import { liveChartTime, parseLiveChart, liveChartUrl, loadLiveChart } from '../src/lib/jellyfin/livechart.ts';
const date = '2027-01-15';
const now = Date.parse(date);
const item = { Type: 'Episode' as const, SeasonId: 's', ParentIndexNumber: 2, IndexNumber: 4, PremiereDate: date };
const season = { Id: 's', IndexNumber: 2, ProviderIds: { MyAnimeList: '123', AniList: '456' } };
const time = Date.parse(date + 'T16:30:00Z');
const event = { anilistId: 456, malId: 123, mappedEpisode: 4, airingAt: time / 1000, releaseKind: 'broadcast' };
const body = { schemaVersion: 2, source: 'livechart', stale: false, fetchedAt: now / 1000, expiresAt: now / 1000 + 86400, events: [event] };
test('exact season and episode, including MAL-only mapping', () => {
  assert.equal(liveChartTime(item, season, parseLiveChart(body, now), now), time);
  assert.equal(liveChartTime(item, season, parseLiveChart({...body, events: [{...event, anilistId: null}]}, now), now), time);
});
test('conflicts, placeholders, duplicate events, wrong episodes and stale feeds are rejected', () => {
  for (const events of [[{...event, anilistId: 999}], [{...event, mappedEpisode: 5}], [event,event]]) {
    assert.equal(liveChartTime(item, season, parseLiveChart({...body, events}, now), now), undefined);
  }
  assert.equal(liveChartTime({...item, PremiereDate: undefined}, season, parseLiveChart(body, now), now), undefined);
  assert.equal(liveChartTime(item, season, parseLiveChart(body, now), time), undefined);
  assert.equal(parseLiveChart({...body, stale: true}, now), undefined);
  assert.equal(parseLiveChart(body, now + 86400000), undefined);
  assert.equal(liveChartUrl('http://example.com'), undefined);
  assert.equal(liveChartUrl(undefined), 'https://livechart.peden88.stream/schedule.json');
  assert.equal(liveChartUrl('  '), 'https://livechart.peden88.stream/schedule.json');
});
test('concurrent lookups share one network request', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('Forbidden', {status: 403}));
  const url = 'https://example.com/schedule.json';
  await Promise.all([loadLiveChart(url), loadLiveChart(url)]);
  assert.equal(request.mock.callCount(), 1);
});
