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

// V4.2: the picker is deliberately backward-compatible with the V4 flag.
import {
  calendarPageOffsets, capPremieres, DEFAULT_PREMIERES, premierePlacement,
  PREMIERE_LIMITS, PREMIERE_TYPES, PREMIERE_WINDOWS, samePremiereEpisode,
  withoutPromotedPremieres, nextUpDropSeriesId,
} from '../src/lib/jellyfin/continue-watching.ts';

test('legacy profiles preserve premiere placement until explicitly overridden', () => {
  assert.equal(premierePlacement('legacy', true), 'continue');
  assert.equal(premierePlacement('legacy', false), 'off');
  assert.equal(premierePlacement('row', false), 'row');
  assert.equal(premierePlacement('off', true), 'off');
  assert.deepEqual(PREMIERE_WINDOWS, [7, 14, 30, 60]);
  assert.deepEqual(PREMIERE_TYPES, ['new', 'returning', 'both']);
  assert.deepEqual(PREMIERE_LIMITS, [12, 24, 48]);
});

test('configurable windows cover recent series, returning seasons and future virtual episodes', () => {
  const first = episode('first','first-show', { PremiereDate: date(-14) });
  const recent = episode('recent','recent-show', { PremiereDate: date(-1) });
  const returning = episode('returning','returning-show', { ParentIndexNumber: 3, PremiereDate: date(-3) });
  const future = episode('future','future-show', { PremiereDate: date(1), LocationType: 'Virtual' });
  const later = episode('later','later-show', { PremiereDate: date(14) });
  const samples = [first, recent, returning, future, later,
    episode('old','old-show',{ PremiereDate: date(-15) }),
    episode('too-far','far-show',{ PremiereDate: date(15) }),
    episode('missing','missing-show',{ LocationType: 'Virtual' }),
    episode('special','special-show',{ ParentIndexNumber: 0 }),
    episode('later-episode','extra-show',{ IndexNumber: 2 }),
    episode('watched-future','watched-show',{ PremiereDate: date(2), UserData: { Played: true } })];
  assert.deepEqual(recentPremieres(samples, NOW), [recent]);
  assert.deepEqual(recentPremieres(samples, NOW, {...DEFAULT_PREMIERES, days:14, types:'returning'}), [returning]);
  assert.deepEqual(recentPremieres(samples, NOW, {...DEFAULT_PREMIERES, days:14, types:'both', upcoming:true}), [recent, returning, first, future, later]);
});

test('long calendar ranges use at most four pages and prefer newest AIO aired pages', () => {
  assert.deepEqual(calendarPageOffsets(0, false), []);
  assert.deepEqual(calendarPageOffsets(500, true), []);
  assert.deepEqual(calendarPageOffsets(500, false), []);
  assert.deepEqual(calendarPageOffsets(501, false), [500]);
  assert.deepEqual(calendarPageOffsets(1201, true), [1000, 500]);
  assert.deepEqual(calendarPageOffsets(2600, true), [2500, 2000, 1500]);
  assert.deepEqual(calendarPageOffsets(2600, false), [500, 1000, 1500]);
});

test('returning-season premieres may be promoted from Next Up but never interrupt a started or behind show', () => {
  const returning = episode('returning','show',{ ParentIndexNumber: 2 });
  const same = episode('returning-alt','alias',{ ParentIndexNumber: 2 });
  const prior = episode('prior','show',{ ParentIndexNumber: 1, IndexNumber: 8 });
  const parent = series('show',{ ProviderIds:{Imdb:'tt987'}, UserData:{IsFavorite:false,PlayedPercentage:90} });
  const alias = series('alias',{ ProviderIds:{Imdb:'tt987'}, UserData:{IsFavorite:true,PlayedPercentage:90} });
  const parents = lookup(parent,alias);
  assert.equal(samePremiereEpisode(returning,same,parents),true);
  assert.equal(samePremiereEpisode(returning,prior,parents),false);
  assert.deepEqual(selectPremieres([returning],[],parents,false,[same],12,NOW),[returning]);
  assert.deepEqual(withoutPromotedPremieres([same,prior],[returning],parents),[prior]);
  assert.deepEqual(selectPremieres([returning],[],parents,false,[prior],12,NOW),[]);
  assert.deepEqual(selectPremieres([returning],[{...prior,UserData:{PlaybackPositionTicks:10}}],parents,false,[same],12,NOW),[]);
  assert.deepEqual(selectPremieres([returning],[],parents,false,[{...same,UserData:{PlaybackPositionTicks:10}}],12,NOW),[]);
  assert.deepEqual(selectPremieres([{...returning,UserData:{Played:true}}],[],parents,false,[],12,NOW),[]);
  assert.deepEqual(withoutPromotedPremieres([same],[],parents),[same]);
});

test('upcoming premieres have bounded reserved positions and unused space is filled', () => {
  const aired = Array.from({length:20},(_,i)=>episode('aired-'+i,'a-'+i,{PremiereDate:date(-1-i/100)}));
  const future = Array.from({length:20},(_,i)=>episode('future-'+i,'f-'+i,{PremiereDate:date(1+i/100)}));
  assert.deepEqual(capPremieres([...aired,...future],12,NOW),[...aired.slice(0,8),...future.slice(0,4)]);
  assert.deepEqual(capPremieres([...aired,...future.slice(0,1)],12,NOW),[...aired.slice(0,11),future[0]]);
  assert.deepEqual(capPremieres([...aired.slice(0,1),...future],12,NOW),[aired[0],...future.slice(0,11)]);
  assert.deepEqual(capPremieres(aired,12,NOW),aired.slice(0,12));
});

test('Drop Show is offered only for an actual Next Up episode, with canonical series identity for aliases', () => {
  const raw = episode('next-up','original',{ ParentIndexNumber: 2 });
  const alias = episode('premiere-alias','alias',{ ParentIndexNumber: 2 });
  const prior = episode('resume','alias',{ ParentIndexNumber: 1, IndexNumber: 8 });
  const parents = lookup(series('original',{ ProviderIds:{Imdb:'tt912'} }),
    series('alias',{ ProviderIds:{Imdb:'tt912'} }));
  assert.equal(nextUpDropSeriesId(raw, [raw], parents), 'original');
  assert.equal(nextUpDropSeriesId(alias, [raw], parents), 'original');
  assert.equal(nextUpDropSeriesId(alias, [raw, alias], parents), 'alias');
  assert.equal(nextUpDropSeriesId(prior, [raw], parents), undefined);
  assert.equal(nextUpDropSeriesId(alias, [], parents), undefined);
});

test('dropped AIO shows cannot reappear as premieres after leaving Next Up', () => {
  const returning = episode('returning', 'show', { ParentIndexNumber: 2 });
  const dropped = series('show', { UserData: { Likes: false, IsFavorite: true, PlayedPercentage: 90 } });
  const followed = series('show', { UserData: { IsFavorite: true, PlayedPercentage: 90 } });
  assert.deepEqual(selectPremieres([returning], [], lookup(dropped), false, [], 12, NOW), []);
  assert.deepEqual(selectPremieres([returning], [], lookup(followed), false, [], 12, NOW), [returning]);
  // A stock Jellyfin dislike is not the AIOStreams drop operation.
  assert.deepEqual(selectPremieres([returning], [], lookup(dropped), true, [], 12, NOW), [returning]);
});
