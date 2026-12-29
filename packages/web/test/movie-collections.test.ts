import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectionPrefix,
  collectionTitle,
  continueFilm,
  isCollection,
  isPotterFilm,
  movieList,
  potterIds,
} from '../src/features/movie-collections/model.ts';

const movies = ['671', '672', '673', '674', '675', '767', '12444', '12445'].map(
  (Tmdb, i) => ({
    Id: 'film' + i,
    Type: 'Movie' as const,
    ProviderIds: { Tmdb },
  })
);
test('eight theatrical films in release order, ignoring extras, duplicate results and rank', async () => {
  const ids = await potterIds(async () => [
    { Type: 'Movie', Id: 'extra', ProviderIds: { Tmdb: '259316' } },
    { Type: 'Movie', Id: 'film0', ProviderIds: { Imdb: 'tt0241527' } },
    ...movies.slice(1).reverse(),
    movies[5],
  ]);
  assert.deepEqual(
    ids,
    movies.map((m) => m.Id)
  );
  assert.equal(
    isPotterFilm({ Type: 'Series', Id: 'tv', ProviderIds: { Tmdb: '671' } }),
    false
  );
});

test('retry a missing film specifically and never create a partial collection', async () => {
  const partial = movies.slice(0, 7);
  assert.equal(await potterIds(async () => partial), null);
  const ids = await potterIds(async (term) =>
    term.includes('Part 2') ? [movies[7]] : partial
  );
  assert.equal(ids?.length, 8);
  assert.equal(
    await potterIds(async () => [
      ...partial,
      { ...movies[7], Id: movies[0].Id },
    ]),
    null
  );
});

test('explicit collection designation and movie-only validation', () => {
  assert.equal(isCollection('Collection'), false);
  assert.equal(
    collectionTitle(collectionPrefix + 'Harry Potter'),
    'Harry Potter'
  );
  assert.ok(movieList(movies));
  assert.ok(!movieList([]));
  assert.ok(!movieList([...movies, { Id: 'other', Type: 'Episode' }]));
});

test('resume, advance in edited order, finish and rewatch', () => {
  const watched = { ...movies[0], UserData: { Played: true } };
  const paused = { ...movies[1], UserData: { PlaybackPositionTicks: 1000 } };
  const list = [movies[2], watched, paused];
  assert.equal(continueFilm(list), paused);
  assert.equal(continueFilm(list, watched.Id), paused);
  assert.equal(continueFilm(list, paused.Id), paused);
  assert.equal(continueFilm([watched], watched.Id), undefined);
  assert.equal(
    continueFilm(
      [watched, watched].map((m, i) => ({ ...m, Id: String(i) })),
      '0'
    )?.Id,
    '1'
  );
});
