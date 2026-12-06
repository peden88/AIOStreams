import assert from 'node:assert/strict';
import test from 'node:test';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';
import {
  CONTINUE_ACTIONS, continueKey, deduplicateContinueItems, MAX_PREMIERES,
  recentPremieres, retainedRows, sameContinueTitle, selectPremieres,
} from '../src/lib/jellyfin/continue-watching.ts';

const NOW = Date.parse('2026-11-28T19:00:00Z');
const date = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
const episode = (Id: string, SeriesId: string, extra: Partial<BaseItemDto> = {}): BaseItemDto => ({
  Id, Type: 'Episode', SeriesId, ParentIndexNumber: 1, IndexNumber: 1,
  PremiereDate: date(-1), ...extra,
});
const series = (Id: string, extra: Partial<BaseItemDto> = {}): BaseItemDto => ({
  Id, Type: 'Series', UserData: { IsFavorite: true }, ...extra,
});
const movie = (Id: string, ProviderIds: Record<string, string>): BaseItemDto => ({ Id, Type: 'Movie', ProviderIds });
const lookup = (...items: BaseItemDto[]) => new Map(items.map(item => [item.Id!, item]));

test('same series key survives episode changes and moves to the front', () => {
  const first = episode('first', 'a');
  const second = episode('second', 'a', { IndexNumber: 2 });
  const other = episode('other', 'b');
  const key = continueKey(first);
  assert.equal(continueKey(second), key);
  assert.equal([other, first].findIndex(item => continueKey(item) === key), 1);
  assert.equal([second, other].findIndex(item => continueKey(item) === key), 0);
  assert.notEqual(continueKey(movie('a', {})), key);
});

test('resumable cards beat next-up aliases, with explicit parent identifiers', () => {
  const a = episode('imdb-episode', 'imdb-show', { UserData: { PlaybackPositionTicks: 50000 } });
  const b = episode('tmdb-episode', 'tmdb-show', { IndexNumber: 2 });
  const parents = lookup(series('imdb-show', { ProviderIds: { Imdb: 'tt123', Tmdb: '876' } }),
    series('tmdb-show', { ProviderIds: { TheMovieDb: '876' } }));
  assert.deepEqual(deduplicateContinueItems([a, b, a], parents), [a]);
  assert.equal(sameContinueTitle(a, b, new Map()), false);
});

test('movie aliases use explicit identifiers, never names or conflicting IDs', () => {
  const a = { ...movie('imdb', { Imdb: 'TT123', TMDB: '10' }), Name: 'Title' };
  const b = movie('tmdb', { tmdb: '10' });
  const c = movie('conflict', { IMDb: 'tt123', Tmdb: '20' });
  const d = { ...movie('same-name', {}), Name: 'Title' };
  assert.deepEqual(deduplicateContinueItems([a, b, c, d], new Map()), [a, c, d]);
  assert.equal(sameContinueTitle(a, episode('same-name', 'x', { ProviderIds: { Imdb: 'tt123' } }), new Map()), false);
});

test('explicit shared episode ID and same-number episode aliases are recognised', () => {
  const a = episode('a', 'parent-a', { ProviderIds: { Tvdb: '42' } });
  const b = episode('b', 'parent-b', { ProviderIds: { TheTvdb: '42' } });
  assert.equal(sameContinueTitle(a, b, new Map()), true);
  assert.equal(sameContinueTitle(a, { ...b, IndexNumber: 2 }, new Map()), false);
  assert.equal(sameContinueTitle(a, { ...b, aiostreams: { sharedId: 'a' } } as BaseItemDto, new Map()), true);
  assert.equal(sameContinueTitle(a, b, lookup(series('parent-a', { ProviderIds: { Mal: '1' } }), series('parent-b', { ProviderIds: { Mal: '2' } }))), false);
});

test('premiere filter admits only newly aired unstarted first episodes', () => {
  const valid = episode('valid', 'p');
  const newest = episode('newest', 'q', { PremiereDate: date(-0.5) });
  const items = [valid, newest, episode('future', 'p', { PremiereDate: date(1) }),
    episode('old', 'p', { PremiereDate: date(-8) }), episode('unknown', 'p', { PremiereDate: undefined }),
    episode('season2', 'p', { ParentIndexNumber: 2 }), episode('special', 'p', { ParentIndexNumber: 0 }),
    episode('episode2', 'p', { IndexNumber: 2 }), episode('virtual', 'p', { LocationType: 'Virtual' }),
    episode('watched', 'p', { UserData: { Played: true } }),
    episode('started', 'p', { UserData: { PlaybackPositionTicks: 1 } })];
  assert.deepEqual(recentPremieres(items, NOW), [newest, valid]);
});

test('premieres exclude already watched/unfollowed/AIO duplicates and are capped', () => {
  const existing = episode('current', 'current-show');
  const extras = [episode('alias', 'alias-show'), episode('unfollowed', 'not-followed'),
    episode('progress', 'started'), episode('missing', 'missing-parent')];
  const candidates = Array.from({ length: 15 }, (_, i) => episode('ep-' + i, 'series-' + i));
  const parents = lookup(series('current-show', { ProviderIds: { Imdb: 'tt42' } }),
    series('alias-show', { ProviderIds: { Imdb: 'tt42' } }), series('not-followed', { UserData: { IsFavorite: false } }),
    series('started', { UserData: { IsFavorite: true, PlayedPercentage: 25 } }), ...candidates.map(e => series(e.SeriesId!)));
  assert.deepEqual(selectPremieres([...extras, ...candidates], [existing], parents, false), candidates.slice(0, MAX_PREMIERES));
  assert.deepEqual(selectPremieres(extras, [existing], parents, true), [extras[1]]);
});

test('settled cards stay visible until all refresh queries finish, without leaking accounts', () => {
  const previous = { scope: 'profile-a', rows: ['a', 'b'] };
  assert.equal(retainedRows(previous, 'profile-a', [], true), previous.rows);
  assert.deepEqual(retainedRows(previous, 'profile-a', ['b'], true), ['a', 'b']);
  assert.deepEqual(retainedRows(previous, 'profile-a', ['b'], false), ['b']);
  assert.deepEqual(retainedRows(previous, 'profile-a', [], false), []);
  assert.deepEqual(retainedRows(previous, 'profile-b', [], true), []);
});

test('all four card action preferences are available, including original automatic behaviour', () => {
  assert.deepEqual(CONTINUE_ACTIONS, ['auto', 'resume', 'versions', 'details']);
});
