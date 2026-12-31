import assert from 'node:assert/strict';
import test from 'node:test';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';
import {
  withSeasonPremiereDates, adjustEpisode, adjustKnownEpisode, findOffset, releaseNext, releaseUpcoming, releasePosition,
  reconcileReleaseFeed, reconcileReleaseCalendar, shiftedDate, validOffset, releaseProfileKey, updateReleaseOffsets, readReleaseOffsets,
  type ReleaseSchedule,
} from '../src/lib/jellyfin/release-offsets.ts';

const series: BaseItemDto = { Id: 'goblin', Type: 'Series', ProviderIds: { Imdb: 'tt123', Mal: '1234' } };
const alias: BaseItemDto = { Id: 'alias', Type: 'Series', ProviderIds: { MyAnimeList: '1234' } };
const conflicting: BaseItemDto = { Id: 'wrong', Type: 'Series', ProviderIds: { Imdb: 'tt123', MAL: '5432' } };
const ep = (n: number, date: string, more: Partial<BaseItemDto> = {}): BaseItemDto => ({
  Id: 'e' + n, Type: 'Episode', SeriesId: series.Id, ParentIndexNumber: 1, IndexNumber: n,
  PremiereDate: date, LocationType: 'FileSystem', ...more,
});
const dec = (d: number) => new Date(Date.UTC(2026, 11, d)).toISOString();
const now = (d: number) => Date.parse(dec(d));
const e10 = ep(10, dec(14), { UserData: { Played: true, LastPlayedDate: dec(7) } });
const e11 = ep(11, dec(21)), e12 = ep(12, dec(28));
const schedule = (days: number, episodes = [e10, e11, e12], show = series): ReleaseSchedule => ({
  offset: { series: show, days }, series: show, episodes,
});
const parents = new Map([series, alias, conflicting].map(s => [s.Id!, s]));

test('early release: after watching E10, E11 appears precisely seven days early, never E10', () => {
  assert.equal(releaseNext(schedule(-7), now(7), true), undefined);
  assert.equal(releaseUpcoming(schedule(-7), now(7))?.Id, 'e11');
  assert.equal(releaseUpcoming(schedule(-7), now(7))?.PremiereDate, dec(14));
  assert.equal(releaseNext(schedule(-7), now(14) - 1, true), undefined);
  assert.equal(releaseNext(schedule(-7), now(14), true)?.Id, 'e11');
  assert.equal(releaseUpcoming(schedule(-7), now(14)), undefined);
  assert.equal(e11.PremiereDate, dec(21));
  const watched11 = { ...e11, UserData: { Played: true, LastPlayedDate: dec(14) } };
  assert.equal(releaseNext(schedule(-7, [e10, watched11, e12]), now(14), true), undefined);
  assert.equal(releaseNext(schedule(-7, [e10, watched11, e12]), now(21), true)?.Id, 'e12');
});

test('positive offset suppresses server Next Up until the adjusted date', () => {
  const raw = [e11, ep(9, dec(1), { Id: 'unrelated', SeriesId: 'other' })];
  assert.deepEqual(reconcileReleaseFeed(raw, [schedule(7)], parents, 'next', now(21)).map(e => e.Id), ['unrelated']);
  assert.deepEqual(reconcileReleaseFeed(raw, [schedule(7)], parents, 'next', now(28)).map(e => e.Id), ['unrelated', 'e11']);
  assert.equal(releaseUpcoming(schedule(7), now(21))?.PremiereDate, dec(28));
});

test('offset persists per series, range validation and date shifting are deterministic and idempotent', () => {
  for (const d of [-7, -1, 0, 1, 7]) assert.ok(validOffset(d));
  for (const d of [-8, 8, 0.5, '7', null, NaN]) assert.ok(!validOffset(d));
  assert.equal(shiftedDate('invalid', -7), undefined);
  const adjusted = adjustEpisode(e11, -7);
  assert.equal(adjusted.PremiereDate, dec(14));
  assert.equal(adjustEpisode(adjusted, -7).PremiereDate, dec(14));
  assert.equal(adjustEpisode(adjusted, 7).PremiereDate, dec(28));
  assert.equal(adjustEpisode(adjusted, 0).PremiereDate, dec(21));
  assert.equal(adjustEpisode({ ...e11, PremiereDate: undefined }, -7).PremiereDate, undefined);
  assert.equal(adjustKnownEpisode(e11, [schedule(-7).offset]).PremiereDate, dec(14));
  assert.equal(adjustKnownEpisode({ ...e11, SeriesId: 'other' }, [schedule(-7).offset]).PremiereDate, dec(21));
});

test('metadata aliases replace instead of duplicate, conflicting IDs stay separate', () => {
  const aliasEpisode = { ...e11, Id: 'alias-e11', SeriesId: alias.Id };
  const other = { ...e11, Id: 'wrong-e11', SeriesId: conflicting.Id };
  assert.equal(findOffset([schedule(-7).offset], alias)?.days, -7);
  assert.equal(findOffset([schedule(-7).offset], conflicting), undefined);
  assert.deepEqual(reconcileReleaseFeed([aliasEpisode, other], [schedule(-7)], parents, 'next', now(14)).map(e => e.Id), ['wrong-e11', 'e11']);
});

test('a partially watched episode is resumable, even if the offset delays it', () => {
  const partial = { ...e11, UserData: { Played: false, PlaybackPositionTicks: 100 } };
  const s = schedule(7, [e10, partial, e12]);
  assert.equal(releaseNext(s, now(21), true), undefined);
  assert.equal(releaseNext(s, now(21), false)?.Id, 'e11');
  assert.equal(releaseUpcoming(s, now(21)), undefined);
});

test('unstarted, completed, dropped and virtual episodes do not become phantom Next Up entries', () => {
  const first = ep(1, dec(7));
  assert.equal(releaseNext(schedule(-7, [first]), now(7), true), undefined);
  assert.equal(releaseNext(schedule(-7, [first]), now(7), false)?.Id, 'e1');
  assert.equal(releaseNext(schedule(-7, [e10]), now(14), true), undefined);
  assert.equal(releaseNext(schedule(-7, [e10, e11], { ...series, UserData: { Likes: false } }), now(14), true), undefined);
  const virtual = { ...e11, LocationType: 'Virtual' as const };
  assert.equal(releaseNext(schedule(-7, [e10, virtual]), now(14), true), undefined);
  assert.equal(adjustEpisode(virtual, -7).LocationType, 'Virtual');
});

test('duplicate episode metadata cannot reoffer a watched episode or special', () => {
  const duplicate = { ...e10, Id: 'e10-duplicate', UserData: { Played: false } };
  const special = ep(99, dec(7), { ParentIndexNumber: 0 });
  assert.equal(releasePosition(schedule(-7, [duplicate, special, e11, e10])).item?.Id, 'e11');
});

test('calendar inserts shifted episodes outside the original window and removes original aliases', () => {
  const aliasEpisode = { ...e11, Id: 'alias-e11', SeriesId: alias.Id };
  const other = { ...e11, Id: 'wrong-e11', SeriesId: conflicting.Id, PremiereDate: dec(14) };
  const items = reconcileReleaseCalendar([aliasEpisode, other], [schedule(-7)], parents, now(13), now(15));
  assert.deepEqual(items.map(e => e.Id).sort(), ['e11', 'wrong-e11']);
  assert.equal(items.find(e => e.Id === 'e11')?.PremiereDate, dec(14));
});

test('a server anchor from an unlinked metadata spelling is preserved when eligible', () => {
  const raw = [{ ...e11, Id: 'alias-e11', SeriesId: alias.Id }];
  const s = schedule(-7, [{ ...e10, UserData: { Played: false } }, e11]);
  assert.equal(reconcileReleaseFeed(raw, [s], parents, 'next', now(14))[0]?.Id, 'alias-e11');
});

test('profile storage is isolated, validates saved settings and resetting an alias removes only its series', () => {
  assert.notEqual(releaseProfileKey('server-a', 'user'), releaseProfileKey('server-b', 'user'));
  assert.notEqual(releaseProfileKey('server-a', 'user'), releaseProfileKey('server-a', 'another-user'));
  const saved = updateReleaseOffsets(updateReleaseOffsets([], series, -7), conflicting, 2);
  assert.equal(saved.length, 2);
  const restored = readReleaseOffsets(JSON.parse(JSON.stringify(saved)));
  assert.equal(findOffset(restored, alias)?.days, -7);
  const reset = updateReleaseOffsets(restored, alias, 0);
  assert.equal(reset.length, 1);
  assert.equal(reset[0].series.Id, conflicting.Id);
  assert.deepEqual(readReleaseOffsets([null, { days: 8, series }, { days: 0, series }, { days: -7, series: { Id: 7, Type: 'Series' } }]), []);
});

test('Next Up accepts a returning opener dated by its own season and hides an undated placeholder', async () => {
  const opener = ep(1, 'TBA', { Id: 's2e1', ParentIndexNumber: 2, SeasonId: 's2' });
  const other = ep(2, '', { Id: 'regular', SeriesId: 'other' });
  const raw = [opener, other];
  for (const schedules of [[], [schedule(1, [e10, opener])], [schedule(1, [])]]) {
    assert.deepEqual(reconcileReleaseFeed(raw, schedules, parents, 'next', now(9)), [other]);
  }
  const dated = await withSeasonPremiereDates(raw, async id => {
    assert.equal(id, series.Id);
    return [
      { Id: 's1', Type: 'Season', IndexNumber: 1, PremiereDate: dec(1) },
      { Id: 's2', Type: 'Season', IndexNumber: 2, PremiereDate: dec(8) },
    ];
  });
  assert.equal(dated[0].PremiereDate, dec(8));
  assert.equal(dated[1], other);
  assert.equal(opener.PremiereDate, 'TBA');
  const adjusted = schedule(1, [e10, dated[0]]);
  assert.equal(releaseUpcoming(adjusted, now(8))?.PremiereDate, dec(9));
  assert.equal(releaseNext(adjusted, now(9))?.Id, opener.Id);
  assert.equal(releaseNext(schedule(0, [e10, opener, dated[0]]), now(9))?.PremiereDate, dec(8));
});
