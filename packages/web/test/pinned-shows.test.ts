import assert from 'node:assert/strict';
import test from 'node:test';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';
import { pinnedIdentity, isPinnedShow, pinnedProfileKey, readPinnedShows, updatePinnedShows, enrichPinnedShows, pinnedStatus, pinnedReturnTarget, movePinnedShowFirst, supportsPinnedShows, episodeReleaseStatus, sortPinnedShows } from '../src/lib/jellyfin/pinned-shows.ts';
import type { ReleaseSchedule } from '../src/lib/jellyfin/release-offsets.ts';

const series: BaseItemDto = { Id: 'goblin', Type: 'Series', Name: 'Goblin', ProviderIds: { Mal: '123' } };
const alias: BaseItemDto = { ...series, Id: 'alias', ProviderIds: { MyAnimeList: '123' } };
const other: BaseItemDto = { ...series, Id: 'other', ProviderIds: { Mal: '456' } };
const date = (day: number, hour = 0) => new Date(2026, 11, day, hour).toISOString();
const at = (day: number, hour = 0) => Date.parse(date(day, hour));
const ep = (n: number, day: number, extra: Partial<BaseItemDto> = {}): BaseItemDto => ({
  Id: `e${n}`, Type: 'Episode', SeriesId: series.Id, SeriesName: series.Name,
  ParentIndexNumber: 1, IndexNumber: n, PremiereDate: date(day), LocationType: 'FileSystem', ...extra,
});
const played = { UserData: { Played: true } };
const schedule = (episodes: BaseItemDto[], show = series): ReleaseSchedule => ({ series: show, offset: { series: show, days: 0 }, episodes });

test('pins are restricted to packaged AIOStreams hosts and partitioned by server and profile', () => {
  for (const host of ['android-app', 'desktop']) assert.ok(supportsPinnedShows(host));
  for (const host of ['browser', 'android', 'jellyfin-app', 'jellyfin-desktop', 'tizen', 'webos']) assert.ok(!supportsPinnedShows(host));
  assert.notEqual(pinnedProfileKey('one', 'a'), pinnedProfileKey('one', 'b'));
  assert.notEqual(pinnedProfileKey('one', 'a'), pinnedProfileKey('two', 'a'));
});

test('pin an episode as its series, dedupe verified aliases, preserve order and unpin independently', () => {
  assert.equal(pinnedIdentity(ep(1, 1))?.Id, series.Id);
  assert.equal(pinnedIdentity({ Id: 'm', Type: 'Movie' }), undefined);
  const pins = updatePinnedShows(updatePinnedShows([], series, true), other, true);
  assert.equal(updatePinnedShows(pins, alias, true), pins);
  assert.ok(isPinnedShow(ep(2, 2), pins));
  assert.deepEqual(pins.map(p => p.Id), ['goblin', 'other']);
  assert.deepEqual(updatePinnedShows(pins, alias, false).map(p => p.Id), ['other']);
  assert.deepEqual(pins.map(p => p.Id), ['goblin', 'other']);
  assert.deepEqual(readPinnedShows([null, 5, { Type: 'Series' }, series, alias, other]).map(p => p.Id), ['goblin', 'other']);
  assert.deepEqual(readPinnedShows(null), []);
});

test('late provider metadata enriches fallback pins and removes only verified duplicates', () => {
  const fallback = pinnedIdentity(ep(1, 1))!;
  const pins = [fallback, pinnedIdentity(alias)!, pinnedIdentity(other)!];
  const enriched = enrichPinnedShows(pins, [schedule([], series), schedule([], alias)]);
  assert.deepEqual(enriched.map(p => p.Id), ['goblin', 'other']);
  assert.ok(isPinnedShow(alias, enriched));
  assert.equal(enrichPinnedShows(enriched, [schedule([], series)]), enriched);
});

test('a countdown switches to ready at adjusted release, then advances after watch state changes', () => {
  const e10 = ep(10, 14, played), e11 = ep(11, 21), e12 = ep(12, 28);
  const raw = schedule([e10, e11, e12]);
  const offsets = [{ series: alias, days: -7 }];
  const future = pinnedStatus(raw, offsets, at(11));
  assert.equal(future.kind, 'countdown');
  assert.equal(future.kind === 'countdown' && future.days, 3);
  assert.equal(future.episode?.Id, e11.Id);
  assert.equal(pinnedStatus(raw, offsets, at(14) - 1).kind, 'countdown');
  assert.equal(pinnedStatus(raw, offsets, at(14)).kind, 'ready');
  assert.equal(pinnedStatus(raw, offsets, at(17)).kind, 'ready');
  const next = pinnedStatus(schedule([e10, { ...e11, ...played }, e12]), offsets, at(14));
  assert.equal(next.kind, 'countdown');
  assert.equal(next.kind === 'countdown' && next.days, 7);
  assert.equal(next.episode?.Id, e12.Id);
  assert.equal(e11.PremiereDate, date(21));
});

test('positive offsets, same-day countdown and virtual episodes never promise a stream early', () => {
  const delayed = schedule([ep(1, 8, { PremiereDate: date(8, 18) })]);
  assert.equal(pinnedStatus(delayed, [{ series, days: 1 }], at(8, 20)).kind, 'countdown');
  const today = pinnedStatus(delayed, [], at(8, 10));
  assert.equal(today.kind, 'countdown');
  assert.equal(today.kind === 'countdown' && today.days, 0);
  assert.equal(pinnedStatus(delayed, [], at(8, 18)).kind, 'ready');
  const virtual = schedule([ep(1, 8, { LocationType: 'Virtual' })]);
  assert.equal(pinnedStatus(virtual, [], at(7)).kind, 'countdown');
  assert.equal(pinnedStatus(virtual, [], at(8)).kind, 'waiting');
  assert.equal(pinnedStatus(schedule([ep(1, 8)]), [], at(8)).kind, 'ready');
});

test('unstarted, resumed, new season, fully watched, unknown and missing episode schedules', () => {
  assert.equal(pinnedStatus(schedule([ep(1, 7)]), [], at(8)).kind, 'ready');
  assert.equal(pinnedStatus(schedule([ep(1, 9, { UserData: { PlaybackPositionTicks: 100 } })]), [], at(8)).kind, 'ready');
  assert.equal(pinnedStatus(schedule([ep(1, 7, played), ep(2, 8, played)]), [], at(8)).kind, 'caught-up');
  const season2 = ep(1, 14, { Id: 's2e1', ParentIndexNumber: 2 });
  assert.equal(pinnedStatus(schedule([ep(1, 7, played), season2]), [], at(8)).episode?.Id, 's2e1');
  assert.equal(pinnedStatus(undefined, [], at(8)).kind, 'unknown');
  assert.equal(pinnedStatus(schedule([ep(1, 8, { PremiereDate: undefined, LocationType: 'Virtual' })]), [], at(8)).kind, 'unknown');
  const announced = schedule([], { ...series, PremiereDate: date(10) });
  assert.equal(pinnedStatus(announced, [], at(8)).kind, 'countdown');
  assert.equal(pinnedStatus(announced, [], at(10)).kind, 'unknown');
});


test('countdown badges on feed episodes preserve the already adjusted date, and do not mark virtual items ready', () => {
  const episode = ep(1, 10, { PremiereDate: date(10, 18) });
  const upcoming = episodeReleaseStatus(episode, at(8));
  assert.equal(upcoming.kind, 'countdown');
  if (upcoming.kind === 'countdown') {
    assert.equal(upcoming.days, 2);
    assert.equal(upcoming.at, at(10, 18));
  }
  const today = episodeReleaseStatus(episode, at(10, 17));
  assert.equal(today.kind === 'countdown' && today.days, 0);
  assert.equal(episodeReleaseStatus(episode, at(10, 18)).kind, 'ready');
  assert.equal(episodeReleaseStatus({ ...episode, LocationType: 'Virtual' }, at(10, 18)).kind, 'waiting');
  assert.equal(episodeReleaseStatus({ ...episode, PremiereDate: null, LocationType: 'Virtual' }, at(10, 18)).kind, 'unknown');
});

test('pinned sorting groups available and dated titles, preserves ties, and never changes pin order', () => {
  const now = at(8);
  const cards = [
    { id: 'later', status: episodeReleaseStatus(ep(1, 14), now) },
    { id: 'unknown', status: pinnedStatus(undefined, [], now) },
    { id: 'ready-a', status: episodeReleaseStatus(ep(1, 7), now) },
    { id: 'waiting', status: episodeReleaseStatus(ep(1, 7, { LocationType: 'Virtual' }), now) },
    { id: 'today-late', status: episodeReleaseStatus(ep(1, 8, { PremiereDate: date(8, 20) }), now) },
    { id: 'ready-b', status: episodeReleaseStatus(ep(1, 7), now) },
    { id: 'today-early', status: episodeReleaseStatus(ep(1, 8, { PremiereDate: date(8, 12) }), now) },
    { id: 'announced', status: pinnedStatus(schedule([], { ...series, PremiereDate: date(9) }), [], now) },
    { id: 'tie', status: episodeReleaseStatus(ep(1, 14), now) },
  ];
  const ids = (list: typeof cards) => list.map(card => card.id);
  const original = ids(cards);
  assert.equal(sortPinnedShows(cards, 'pin'), cards);
  assert.deepEqual(ids(sortPinnedShows(cards, 'ready')), ['ready-a', 'ready-b', 'today-early', 'today-late', 'announced', 'later', 'tie', 'waiting', 'unknown']);
  assert.deepEqual(ids(sortPinnedShows(cards, 'release')), ['today-early', 'today-late', 'announced', 'later', 'tie', 'ready-a', 'ready-b', 'waiting', 'unknown']);
  assert.deepEqual(ids(cards), original);
  assert.equal(cards.filter(card => card.status.kind === 'ready').length, 2);
});

test('pinned return keeps a show with a playable next episode and resets a caught-up show', () => {
  const now = at(8);
  const completed = ep(1, 7, played);
  assert.equal(pinnedReturnTarget(schedule([completed, ep(2, 8)]), completed.Id!, [], now), 'same');
  assert.equal(pinnedReturnTarget(schedule([completed, ep(2, 10)]), completed.Id!, [], now), 'first');
  assert.equal(pinnedReturnTarget(schedule([completed, ep(2, 8, { LocationType: 'Virtual' })]), completed.Id!, [], now), 'first');
  assert.equal(pinnedReturnTarget(schedule([completed]), completed.Id!, [], now), 'first');
  assert.equal(pinnedReturnTarget(schedule([completed, ep(2, 10)]), completed.Id!, [{ series, days: -2 }], now), 'same');
  assert.equal(pinnedReturnTarget(schedule([completed, ep(2, 8)]), completed.Id!, [{ series, days: 1 }], now), 'first');
});

test('pinned return waits for exact watched confirmation, not a stale or unrelated episode', () => {
  const now = at(8);
  assert.equal(pinnedReturnTarget(undefined, 'e1', [], now), undefined);
  assert.equal(pinnedReturnTarget(schedule([ep(1, 7), ep(2, 10)]), 'e1', [], now), undefined);
  assert.equal(pinnedReturnTarget(schedule([ep(1, 7, { UserData: { PlaybackPositionTicks: 1 } })]), 'e1', [], now), undefined);
  assert.equal(pinnedReturnTarget(schedule([ep(2, 7, played)]), 'e1', [], now), undefined);
});

test('pin priority moves just the chosen show and can match verified aliases', () => {
  const pins = [other, series];
  assert.deepEqual(movePinnedShowFirst(pins, alias), [series, other]);
  assert.equal(movePinnedShowFirst(pins, other), pins);
  assert.equal(movePinnedShowFirst(pins, { Id: 'unknown', Type: 'Series' }), pins);
  assert.deepEqual(pins, [other, series]);
});

test('pinned badges count contiguous ready episodes without duplicate or future slots', () => {
  const first = ep(1, 5, played);
  const second = ep(2, 6, { UserData: { PlaybackPositionTicks: 10 } });
  const third = ep(3, 7);
  const future = ep(4, 10);
  const later = ep(5, 6);
  const raw = schedule([first, second, third, { ...third, Id: 'alias3' }, future, later]);
  const status = pinnedStatus(raw, [], at(8));
  assert.equal(status.kind, 'ready');
  if (status.kind === 'ready') {
    assert.equal(status.readyCount, 2);
    assert.equal(status.resume, true);
    assert.equal(status.episode.Id, second.Id);
  }
  const shifted = pinnedStatus(raw, [{ series, days: -2 }], at(8));
  assert.equal(shifted.kind === 'ready' && shifted.readyCount, 4);
  const virtual = pinnedStatus(schedule([first, second, { ...third, LocationType: 'Virtual' }, later]), [], at(8));
  assert.equal(virtual.kind === 'ready' && virtual.readyCount, 1);
  assert.equal(pinnedStatus(schedule([first]), [], at(8)).kind, 'caught-up');
  assert.equal(pinnedStatus(schedule([]), [], at(8)).kind, 'unknown');
});

test('an undated returning-season opener is not a next episode or a ready badge', () => {
  const finale = ep(8, 7, played);
  const opener = ep(1, 1, { Id: 's2e1', ParentIndexNumber: 2, PremiereDate: null });
  assert.deepEqual(pinnedStatus(schedule([finale, opener]), [], at(8)), { kind: 'caught-up' });
  const behind = pinnedStatus(schedule([{ ...finale, UserData: {} }, opener]), [], at(8));
  assert.equal(behind.kind === 'ready' && behind.readyCount, 1);
  const resumed = { ...opener, UserData: { PlaybackPositionTicks: 42 } };
  assert.equal(pinnedStatus(schedule([finale, resumed]), [], at(8)).episode?.Id, opener.Id);
});
