import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAirtimes, matchedAirtime } from '../src/lib/jellyfin/anime-airtimes.ts';

const episode = { Type: 'Episode' as const, SeasonId: 's2', ParentIndexNumber: 2, IndexNumber: 3, PremiereDate: '2027-01-15' };
const season = { Id: 's2', IndexNumber: 2, ProviderIds: { AniList: '123' } };
const at = Date.parse('2027-01-15T15:30:00Z');
const airing = { mediaId: 123, episode: 3, airingAt: at / 1000 };

test('a dated upcoming episode gets its exact season-entry airtime', () => {
  assert.equal(matchedAirtime(episode, season, [airing], at - 1000), at);
});
test('ambiguous numbering, missing dates and stale broadcasts retain the server date', () => {
  for (const item of [{ ...episode, SeasonId: 'other' }, { ...episode, IndexNumber: 15 },
    { ...episode, PremiereDate: undefined }, { ...episode, PremiereDate: '2027-01-22' }])
    assert.equal(matchedAirtime(item, season, [airing], at - 1000), undefined);
  assert.equal(matchedAirtime(episode, season, [{ ...airing, mediaId: 456 }], at - 1000), undefined);
  assert.equal(matchedAirtime(episode, season, [airing], at), undefined);
});
test('a batched schedule reads subsequent pages and returns a usable broadcast time', async t => {
  const pages: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    assert.deepEqual(variables.ids, [123, 456]);
    pages.push(variables.page);
    return Response.json({ data: { Page: { pageInfo: { hasNextPage: variables.page === 1 },
      airingSchedules: variables.page === 1 ? [] : [airing] } } });
  });
  const rows = await loadAirtimes([123, 456], [3], 0, at / 1000 + 1, new AbortController().signal);
  assert.equal(matchedAirtime(episode, season, rows, at - 1), at);
  assert.deepEqual(pages, [1, 2]);
});
