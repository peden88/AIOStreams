import type { BaseItemDto } from './types';
import { sameProviders } from './continue-watching.ts';

export const RELEASE_DAY_MS = 86_400_000;
export const MAX_RELEASE_OFFSET = 7;

export interface ReleaseOffset {
  series: BaseItemDto;
  days: number;
}

export interface ReleaseSchedule {
  offset: ReleaseOffset;
  series: BaseItemDto;
  episodes: BaseItemDto[];
}

export function validOffset(days: unknown): days is number {
  return typeof days === 'number' && Number.isInteger(days) && Math.abs(days) <= MAX_RELEASE_OFFSET;
}

export const releaseProfileKey = (base: string, userId: string) =>
  'aiostreams-release-offsets:' + JSON.stringify([base, userId]);

export function readReleaseOffsets(raw: unknown): ReleaseOffset[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is ReleaseOffset =>
    typeof entry?.series?.Id === 'string' && !!entry.series.Id &&
    entry.series.Type === 'Series' && validOffset(entry.days) && entry.days !== 0);
}

export function updateReleaseOffsets(offsets: readonly ReleaseOffset[], series: BaseItemDto, days: number): ReleaseOffset[] {
  if (!series.Id || series.Type !== 'Series' || !validOffset(days)) return [...offsets];
  const next = offsets.filter(o => !sameReleaseSeries(o.series, series));
  if (days) next.push({ series: { Id: series.Id, Type: 'Series', Name: series.Name, ProviderIds: series.ProviderIds }, days });
  return next;
}

export function seriesOf(item: BaseItemDto): string | undefined {
  return (item.Type === 'Series' ? item.Id : item.Type === 'Episode' ? item.SeriesId : undefined) ?? undefined;
}

export function sameReleaseSeries(a: BaseItemDto, b: BaseItemDto): boolean {
  return !!a.Id && a.Id === b.Id || sameProviders(a, b);
}

export function findOffset(offsets: readonly ReleaseOffset[], series: BaseItemDto | string): ReleaseOffset | undefined {
  return offsets.find(o => typeof series === 'string' ? o.series.Id === series : sameReleaseSeries(o.series, series));
}

export function shiftedDate(date: string | null | undefined, days: number): string | undefined {
  const at = Date.parse(date ?? '');
  return Number.isFinite(at) ? new Date(at + days * RELEASE_DAY_MS).toISOString() : undefined;
}

/** Raw query data remains untouched. Never turn a genuinely virtual item into a playable file. */
export function adjustEpisode(item: BaseItemDto, days: number): BaseItemDto {
  if (item.Type !== 'Episode') return item;
  const extra = (item as BaseItemDto & { aiostreams?: { releaseOffsetDays?: number; originalReleaseDate?: string } }).aiostreams;
  if (!days && !extra?.releaseOffsetDays) return item;
  const original = extra?.originalReleaseDate ?? item.PremiereDate;
  const date = shiftedDate(original, days);
  if (!date || !original) return item;
  return { ...item, PremiereDate: date, aiostreams: { ...extra, releaseOffsetDays: days, originalReleaseDate: original } } as BaseItemDto;

}

export function adjustKnownEpisode(item: BaseItemDto, offsets: readonly ReleaseOffset[]): BaseItemDto {
  const id = seriesOf(item);
  return id ? adjustEpisode(item, findOffset(offsets, id)?.days ?? 0) : item;
}

const position = (e: BaseItemDto) => e.UserData?.PlaybackPositionTicks ?? 0;
const playedAt = (e: BaseItemDto) => Date.parse(e.UserData?.LastPlayedDate ?? '') || 0;
const isPlayed = (e: BaseItemDto) => !!e.UserData?.Played;
const resumable = (e: BaseItemDto) => !isPlayed(e) && position(e) > 0;
const numbered = (e: BaseItemDto) => e.Type === 'Episode' && !!e.Id &&
  (e.ParentIndexNumber ?? 0) > 0 && (e.IndexNumber ?? 0) > 0;
const dated = (e: BaseItemDto) => Date.parse(e.PremiereDate ?? '');

export function undatedReturningOpener(item: BaseItemDto) {
  return item.Type === 'Episode' && (item.ParentIndexNumber ?? 0) > 1 &&
    item.IndexNumber === 1 && !isPlayed(item) && !resumable(item) && !Number.isFinite(dated(item));
}

/** A season date can stand in for its first episode's missing air date only. */
export async function withSeasonPremiereDates(
  items: BaseItemDto[], loadSeasons: (seriesId: string) => Promise<readonly BaseItemDto[]>,
): Promise<BaseItemDto[]> {
  const ids = new Set(items.filter(undatedReturningOpener).map(e => e.SeriesId).filter((id): id is string => !!id));
  if (!ids.size) return items;
  const seasons = new Map<string, readonly BaseItemDto[]>();
  const queue = ids.values();
  async function worker() {
    for (const id of queue) seasons.set(id, await loadSeasons(id));
  }
  await Promise.all(Array.from({ length: Math.min(3, ids.size) }, worker));
  return items.map(item => {
    if (!item.SeriesId || !undatedReturningOpener(item)) return item;
    const season = seasons.get(item.SeriesId)?.find(s => s.Type === 'Season' &&
      (item.SeasonId && s.Id ? s.Id === item.SeasonId : s.IndexNumber === item.ParentIndexNumber));
    return season && Number.isFinite(dated(season)) ? { ...item, PremiereDate: season.PremiereDate } : item;
  });
}

/** Mirror the server's furthest-watched anchor, including a newer partial episode.
 * An unstarted series must never be added to the global Next Up shelf. */
export function releasePosition(schedule: ReleaseSchedule) {
  const slots = new Map<string, BaseItemDto>();
  for (const episode of schedule.episodes.filter(numbered)) {
    const key = `${episode.ParentIndexNumber}:${episode.IndexNumber}`;
    const previous = slots.get(key);
    // Duplicate metadata spellings of the very same episode must not re-offer
    // a slot that was already watched.
    const rank = (e: BaseItemDto) => isPlayed(e) ? 3 : resumable(e) ? 2 : e.LocationType !== 'Virtual' ? 1 : 0;
    if (!previous || rank(episode) > rank(previous) ||
        (rank(episode) === rank(previous) && undatedReturningOpener(previous) && Number.isFinite(dated(episode))))
      slots.set(key, episode);
  }
  const episodes = [...slots.values()]
    .sort((a, b) => a.ParentIndexNumber! - b.ParentIndexNumber! || a.IndexNumber! - b.IndexNumber!);
  const last = episodes.findLastIndex(isPlayed);
  const progress = episodes.findLastIndex(resumable);
  const started = last >= 0 || progress >= 0;
  const resume = progress > last ? episodes[progress] : undefined;
  const next = resume ?? episodes.slice(last + 1).find(e => !isPlayed(e));
  const at = schedule.episodes.reduce((max, e) => Math.max(max, playedAt(e)), 0);
  // Keep server-compatible ordering without touching the actual played date.
  const adjusted = next && adjustEpisode(next, schedule.offset.days);
  const item = adjusted && {
    ...adjusted,
    aiostreams: { ...(adjusted as BaseItemDto & { aiostreams?: object }).aiostreams, ...(at ? { showWatchedAt: new Date(at).toISOString() } : {}) },
  };
  return { started, resume: !!resume, item, remaining: next ? episodes.slice(episodes.indexOf(next)) : [] };
}

export function releaseNext(schedule: ReleaseSchedule, now: number, global: boolean): BaseItemDto | undefined {
  if (global && schedule.series.UserData?.Likes === false) return undefined;
  const { started, resume, item } = releasePosition(schedule);
  if (!item || (global && (!started || resume)) || item.LocationType === 'Virtual') return undefined;
  return resume || (Number.isFinite(dated(item)) ? dated(item) <= now : true) ? item : undefined;
}

export function releaseUpcoming(schedule: ReleaseSchedule, now: number): BaseItemDto | undefined {
  if (schedule.series.UserData?.Likes === false) return undefined;
  const { started, resume, item } = releasePosition(schedule);
  return started && !resume && item && dated(item) > now ? item : undefined;
}

/** An offset is a replacement, not an extra card. Match parent IDs (including
 * verified aliases), not titles, and keep unrelated server results. */
export function reconcileReleaseFeed(
  raw: readonly BaseItemDto[], schedules: readonly ReleaseSchedule[], parents: ReadonlyMap<string, BaseItemDto>,
  mode: 'next' | 'upcoming', now: number
): BaseItemDto[] {
  const match = (item: BaseItemDto, s: ReleaseSchedule) => {
    const id = seriesOf(item);
    return !!id && (id === s.series.Id || id === s.offset.series.Id || (parents.has(id) && sameReleaseSeries(s.series, parents.get(id)!)));
  };
  const kept = raw.filter(item => !schedules.some(s => match(item, s)));
  const replacements = schedules.flatMap(s => {
    let item = mode === 'next' ? releaseNext(s, now, true) : releaseUpcoming(s, now);
    // A server may know watch history under another provider spelling that
    // the episode list does not link. Preserve that real anchor when possible.
    if (!item && !releasePosition(s).started && s.series.UserData?.Likes !== false) {
      const known = raw.find(e => match(e, s) && !isPlayed(e));
      const shifted = known && adjustEpisode(known, s.offset.days);
      if (shifted && (mode === 'upcoming' ? dated(shifted) > now : shifted.LocationType !== 'Virtual' && !(dated(shifted) > now)))
        item = shifted;
    }
    return item ? [item] : [];
  });
  return [...kept, ...replacements].filter(item => mode !== 'next' || !undatedReturningOpener(item)).filter((item, i, all) => all.findIndex(e => e.Id === item.Id) === i);
}

/** Calendar results can be outside the original API date window. Add only the
 * adjusted episodes of the explicit titles, then clip to the requested window. */
export function reconcileReleaseCalendar(
  raw: readonly BaseItemDto[], schedules: readonly ReleaseSchedule[], parents: ReadonlyMap<string, BaseItemDto>,
  from: number, to: number
): BaseItemDto[] {
  const kept = raw.filter(item => !schedules.some(s => {
    const id = seriesOf(item);
    return id === s.series.Id || id === s.offset.series.Id || (id && parents.has(id) && sameReleaseSeries(s.series, parents.get(id)!));
  }));
  return [...kept, ...schedules.flatMap(s => s.episodes.map(e => adjustEpisode(e, s.offset.days)))]
    .filter((e, i, all) => dated(e) >= from && dated(e) <= to && all.findIndex(a => a.Id === e.Id) === i)
    .sort((a, b) => dated(a) - dated(b));
}
