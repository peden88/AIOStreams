import assert from 'node:assert/strict';
import test from 'node:test';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';
import { filterCarouselEpisodes, playingSeasonId, episodeStartIndex, episodeCarouselPreview } from '../src/lib/performance/episode-carousel.ts';
import { chapterPreviewWindow, CHAPTER_PREVIEW_LIMIT } from '../src/lib/performance/chapter-carousel.ts';
import { carouselProgrammeInfo, lastDistinctChannel } from '../src/features/player/channel-carousel-policy.ts';

test('unwatched filter retains current, partial and future episodes in their original order', () => {
  const episodes: BaseItemDto[] = [
    { Id: 'watched', UserData: { Played: true } },
    { Id: 'playing', UserData: { Played: true } },
    { Id: 'partial', UserData: { Played: false, PlaybackPositionTicks: 10_000 } },
    { Id: 'rewatch', UserData: { Played: true, PlaybackPositionTicks: 10_000 } },
    { Id: 'future', LocationType: 'Virtual' },
    { Id: 'new' },
  ];
  assert.equal(filterCarouselEpisodes(episodes, 'all', 'playing'), episodes);
  const filtered = filterCarouselEpisodes(episodes, 'unwatched', 'playing');
  assert.deepEqual(filtered.map(e => e.Id), ['playing', 'partial', 'rewatch', 'future', 'new']);
  assert.equal(episodeStartIndex(filtered, 'playing'), 0);
  assert.equal(episodeCarouselPreview(filtered, episodes[1], 'watched')?.episode.Id, 'playing');
  assert.equal(filterCarouselEpisodes(episodes.slice(0, 1), 'unwatched', 'other').length, 0);
});

test('jump to current resolves its season by ID or number and starts at the active card', () => {
  const seasons: BaseItemDto[] = [{ Id: 's1', IndexNumber: 1 }, { Id: 's2', IndexNumber: 2 }];
  assert.equal(playingSeasonId({ SeasonId: 's2', ParentIndexNumber: 1 }, seasons), 's2');
  assert.equal(playingSeasonId({ ParentIndexNumber: 2 }, seasons), 's2');
  assert.equal(playingSeasonId({}, seasons), 's1');
  assert.equal(playingSeasonId({}, []), undefined);
  const items = Array.from({ length: 300 }, (_, i) => ({ Id: String(i) }));
  assert.equal(episodeStartIndex(items, '240'), 240);
});

test('chapter previews are limited around the focused chapter and follow visible drag positions', () => {
  const chapters = Array.from({ length: 200 }, (_, i) => ({ title: '', startMs: 1000 * i }));
  const window = chapterPreviewWindow(chapters, 100);
  assert.equal(window.positions.length, CHAPTER_PREVIEW_LIMIT);
  assert.equal(window.focusMs, 100_000);
  assert.ok(window.positions.includes(100_000));
  assert.ok(window.positions.includes(103_000));
  assert.ok(!window.positions.includes(0));
  const dragged = chapterPreviewWindow(chapters, 100, [150, 154]);
  assert.equal(dragged.focusMs, 152_000);
  assert.ok(dragged.positions.includes(150_000) && dragged.positions.includes(154_000));
  assert.deepEqual(chapterPreviewWindow(chapters, 0).positions, chapters.slice(0, CHAPTER_PREVIEW_LIMIT).map(c => c.startMs));
  assert.deepEqual(chapterPreviewWindow(chapters, 500).positions, chapters.slice(-CHAPTER_PREVIEW_LIMIT).map(c => c.startMs));
  assert.deepEqual(chapterPreviewWindow([], 0), { positions: [], focusMs: 0 });
  assert.deepEqual(chapterPreviewWindow(chapters.slice(0, 2), 1).positions, [0, 1000]);
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 19, minute)).toISOString();
const programme = (id: string, start: number, end: number): BaseItemDto => ({
  Id: id, Type: 'Program', Name: id, StartDate: at(start), EndDate: at(end), Overview: id + ' synopsis',
});
test('Live TV carousel finds current and chronological next, and rounds remaining time up', () => {
  const now = Date.parse(at(15)) + 30_000;
  const current = programme('current', 10, 30);
  const next = programme('next', 30, 45);
  const info = carouselProgrammeInfo([programme('later', 45, 59), next, current, programme('expired', 0, 10)], undefined, now);
  assert.equal(info.current, current);
  assert.equal(info.next, next);
  assert.equal(info.remainingMinutes, 15);
  assert.equal(info.current?.Overview, 'current synopsis');
  assert.equal(carouselProgrammeInfo([current, next], undefined, Date.parse(at(30))).current, next);
});

test('Live TV handles missing/invalid EPG and expires cached programme fallbacks', () => {
  const now = Date.parse(at(15));
  const fallback = programme('fallback', 10, 20);
  assert.equal(carouselProgrammeInfo([], fallback, now).current, fallback);
  assert.equal(carouselProgrammeInfo([], fallback, Date.parse(at(20))).current, undefined);
  const next = programme('next', 30, 45);
  const info = carouselProgrammeInfo([{ StartDate: 'invalid' }, programme('invalid', 31, 31), next], undefined, now);
  assert.equal(info.current, undefined);
  assert.equal(info.next, next);
  assert.equal(info.remainingMinutes, undefined);
  assert.deepEqual(carouselProgrammeInfo([], undefined, now), { current: undefined, next: undefined, remainingMinutes: undefined });
});

test('available filter retains the playing and resumable released episodes but not future or virtual ones', () => {
  const now = Date.parse(at(15));
  const episodes: BaseItemDto[] = [
    { Id: 'watched', UserData: { Played: true } },
    { Id: 'playing', UserData: { Played: true } },
    { Id: 'partial', UserData: { PlaybackPositionTicks: 10 } },
    { Id: 'released', PremiereDate: at(15) },
    { Id: 'future', PremiereDate: at(16) },
    { Id: 'virtual', PremiereDate: at(10), LocationType: 'Virtual' },
    { Name: 'Missing ID' },
  ];
  assert.deepEqual(filterCarouselEpisodes(episodes, 'available', 'playing', now).map(e => e.Id),
    ['playing', 'partial', 'released']);
  assert.deepEqual(filterCarouselEpisodes(episodes, 'available', 'other', Date.parse(at(16))).map(e => e.Id),
    ['partial', 'released', 'future']);
});

test('last channel uses the most recently actually played different channel, even outside the current group', () => {
  assert.equal(lastDistinctChannel(['b', 'a', 'c'], 'b'), 'a');
  assert.equal(lastDistinctChannel(['a', 'c'], 'b'), 'a');
  assert.equal(lastDistinctChannel(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(lastDistinctChannel(['a'], 'a'), undefined);
  assert.equal(lastDistinctChannel([], 'a'), undefined);
});

test('player drawers remove the overlay and content in the closing commit', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');
  const drawer = await source('../../ui/src/drawer/drawer.tsx');
  assert.match(drawer, /dismissImmediately = false/);
  assert.match(drawer, /\{\(!dismissImmediately \|\| open !== false\) && \(\s*<DialogPrimitive\.Portal/);
  assert.match(drawer, /onCloseAutoFocus=\{onCloseAutoFocus\}/);
  const playerSheets = await Promise.all([
    'chapter-carousel.tsx', 'episode-carousel.tsx', 'chapters.tsx', 'episodes.tsx',
    'options.tsx',
  ].map(path => source(`../src/features/player/${path}`)));
  for (const sheet of playerSheets) {
    assert.match(sheet, /<Drawer[\s\S]{0,180}\bdismissImmediately\b/);
  }
  const versions = await source('../src/features/versions/version-picker.tsx');
  assert.match(versions, /<Drawer[\s\S]{0,220}dismissImmediately=\{!!showing\?\.playing\}/);
  assert.doesNotMatch(versions, /<Modal[\s\S]{0,220}dismissImmediately/);
});
