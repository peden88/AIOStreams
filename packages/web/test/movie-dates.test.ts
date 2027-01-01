import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  alertKey,
  classify,
  mergeDates,
  movieId,
  offsetsFrom,
  selectDate,
  type Film,
  type Policy,
} from '../src/lib/jellyfin/movie-dates.ts';

const film: Film = {
  Type: 'Movie',
  Id: 'a',
  PremiereDate: '2026-11-03',
  ProviderIds: { Tmdb: '77' },
};
const policy: Policy = {
  region: 'world',
  preferred: 'digital',
  discs: true,
  tv: false,
  hide: true,
  offsets: {},
};
const rows = [
  'US:3:2026-11-03',
  'US:4:2027-01-05',
  'GB:4:2027-01-15',
  'FR:5:2026-12-31',
  'US:6:2026-12-01',
];
const all = classify(rows, 'world');
const table = new Map([['77', all]]);
const at = (d: string) => new Date(d + 'T00:00:00').getTime();

test('worldwide, UK, cinema, disc and TV retain distinct dates and types', () => {
  assert.equal(selectDate(all, policy, '77')?.kind, 'physical');
  assert.equal(
    selectDate(all, { ...policy, discs: false }, '77')?.day,
    '2027-01-05'
  );
  assert.equal(selectDate(all, { ...policy, tv: true }, '77')?.kind, 'tv');
  assert.equal(
    selectDate(all, { ...policy, preferred: 'cinema' }, '77')?.day,
    film.PremiereDate
  );
  assert.deepEqual(classify(rows, 'GB'), { digital: '2027-01-15' });
  assert.deepEqual(
    classify(['US:4:2027-02-29', 'US:1:2027-01-01', 'GB:3:unknown'], 'world'),
    {}
  );
});

test('movie metadata only, with IMDb fallback and no title guessing', () => {
  assert.equal(movieId({ ...film, Type: 'Episode' }), undefined);
  assert.equal(
    movieId({ ...film, ProviderIds: { Tmdb: '../12', Imdb: 'tt0000012' } }),
    'tt0000012'
  );
  assert.equal(movieId({ ...film, ProviderIds: null }), undefined);
});

test('offsets cross year and month boundaries without timezone drift', () => {
  const offsets = offsetsFrom('{"77":1,"x":3,"34":8,"56":0,"tt18":-7}');
  assert.deepEqual(offsets, { '77': 1, tt18: -7 });
  assert.deepEqual(offsetsFrom('bad'), {});
  assert.equal(
    selectDate(all, { ...policy, offsets }, '77')?.at,
    at('2027-01-01')
  );
});

test('move a favourite to its new day, remove old slot, keep episodes and deduplicate aliases', () => {
  const ep: Film = { Type: 'Episode', Id: 'ep', PremiereDate: '2026-11-03' };
  assert.deepEqual(
    mergeDates(
      [film, ep],
      [],
      table,
      policy,
      at('2026-11-01'),
      at('2026-11-30')
    ),
    [ep]
  );
  const result = mergeDates(
    [],
    [film, { ...film, Id: 'alias' }],
    table,
    policy,
    at('2026-12-31'),
    at('2026-12-31')
  );
  assert.equal(result.length, 1);
  assert.equal(alertKey(result[0]), '77/2026-12-31');
  assert.equal(film.PremiereDate, '2026-11-03');
  assert.equal(
    mergeDates([], [film], table, policy, at('2026-12-31') + 1, Infinity)
      .length,
    0
  );
});

test('unknown release can be hidden, provider failure always preserves server dates', () => {
  const empty = new Map([['77', {}]]);
  assert.deepEqual(mergeDates([film], [], empty, policy, 0, Infinity), []);
  assert.deepEqual(
    mergeDates([film], [], empty, { ...policy, hide: false }, 0, Infinity),
    [film]
  );
  assert.deepEqual(mergeDates([film], [], new Map(), policy, 0, Infinity), [
    film,
  ]);
});

test('no credentials in synced codecs and no version requests in the movie date path', () => {
  const read = (path: string) =>
    readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  assert.doesNotMatch(
    read('lib/settings/index.ts') + read('lib/settings/app-sync.ts'),
    /tmdb(Key|Token|Credential)/i
  );
  assert.match(read('lib/settings/app-sync.ts'), /movieDates.*personalisation/);
  const dates = read('lib/jellyfin/use-movie-dates.ts');
  assert.doesNotMatch(dates, /PlaybackInfo|\/resolve|\/stream\/|fetch\(/);
  assert.match(dates, /smartRequestGate\(2\)/);
  assert.match(dates, /IsFavorite/);
});
