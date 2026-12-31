import type { BaseItemDto } from './types';
import { undatedReturningOpener, adjustEpisode, findOffset, releasePosition, sameReleaseSeries, shiftedDate, RELEASE_DAY_MS, type ReleaseOffset, type ReleaseSchedule } from './release-offsets.ts';

/** Only our packaged apps, not a server-hosted web page or a Jellyfin client. */
export const supportsPinnedShows = (host: string) => host === 'android-app' || host === 'desktop';

export const pinnedProfileKey = (base: string, user: string) =>
  'aiostreams-pinned-shows:' + JSON.stringify([base, user]);

/** Keep a small series snapshot, never episode or server watch state. */
export function pinnedIdentity(item: BaseItemDto): BaseItemDto | undefined {
  if (item.Type === 'Episode' && item.SeriesId)
    return { Id: item.SeriesId, Type: 'Series', Name: item.SeriesName,
      ImageTags: { Primary: item.SeriesPrimaryImageTag ?? null } };
  if (item.Type !== 'Series' || !item.Id) return undefined;
  return { Id: item.Id, Type: 'Series', Name: item.Name, ProviderIds: item.ProviderIds,
    ImageTags: item.ImageTags, BackdropImageTags: item.BackdropImageTags, ProductionYear: item.ProductionYear };
}

export function isPinnedShow(item: BaseItemDto, pins: readonly BaseItemDto[]): boolean {
  const series = pinnedIdentity(item);
  return !!series && pins.some(pin => sameReleaseSeries(pin, series));
}

export function readPinnedShows(raw: unknown): BaseItemDto[] {
  if (!Array.isArray(raw)) return [];
  const pins: BaseItemDto[] = [];
  for (const entry of raw) {
    if (entry?.Type !== 'Series' || typeof entry.Id !== 'string' || !entry.Id) continue;
    const dictionary = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'string' || v === null))
      : undefined;
    const series = pinnedIdentity({ Id: entry.Id, Type: 'Series',
      Name: typeof entry.Name === 'string' ? entry.Name : undefined,
      ProviderIds: dictionary(entry.ProviderIds), ImageTags: dictionary(entry.ImageTags),
      BackdropImageTags: Array.isArray(entry.BackdropImageTags) ? entry.BackdropImageTags.filter((v: unknown) => typeof v === 'string') : undefined,
      ProductionYear: typeof entry.ProductionYear === 'number' ? entry.ProductionYear : undefined,
    });
    if (series && !isPinnedShow(series, pins)) pins.push(series);
  }
  return pins;
}

/** A second pin is a no-op, and unpinning never edits another shelf. */
export function updatePinnedShows(pins: BaseItemDto[], item: BaseItemDto, pinned: boolean): BaseItemDto[] {
  const series = pinnedIdentity(item);
  if (!series) return pins;
  const matches = isPinnedShow(series, pins);
  if (matches === pinned) return pins;
  return pinned ? [...pins, series] : pins.filter(pin => !sameReleaseSeries(pin, series));
}

/** Move a pin without changing the others or touching server favourites. */
export function movePinnedShowFirst(pins: BaseItemDto[], item: BaseItemDto): BaseItemDto[] {
  const identity = pinnedIdentity(item);
  const index = identity ? pins.findIndex(pin => sameReleaseSeries(pin, identity)) : -1;
  return index > 0 ? [pins[index], ...pins.slice(0, index), ...pins.slice(index + 1)] : pins;
}

/** Enrich fallback episode-parent snapshots when metadata arrives. Keep the
 * original ID and order, even when two aliases subsequently prove identical. */
export function enrichPinnedShows(pins: BaseItemDto[], schedules: readonly ReleaseSchedule[]): BaseItemDto[] {
  const result: BaseItemDto[] = [];
  for (const pin of pins) {
    const fresh = schedules.find(s => s.offset.series.Id === pin.Id)?.series;
    const snapshot = fresh && pinnedIdentity(fresh);
    const series = snapshot ? { ...pin, ...snapshot, Id: pin.Id,
      ProviderIds: snapshot.ProviderIds ?? pin.ProviderIds,
      ImageTags: snapshot.ImageTags ?? pin.ImageTags,
      BackdropImageTags: snapshot.BackdropImageTags ?? pin.BackdropImageTags,
      Name: snapshot.Name ?? pin.Name,
      ProductionYear: snapshot.ProductionYear ?? pin.ProductionYear,
    } : pin;
    if (!isPinnedShow(series, result)) result.push(series);
  }
  return JSON.stringify(result) === JSON.stringify(pins) ? pins : result;
}

export type PinnedStatus =
  | { kind: 'countdown'; days: number; at: number; episode?: BaseItemDto }
  | { kind: 'ready'; episode: BaseItemDto; readyCount?: number; resume?: boolean }
  | { kind: 'waiting' | 'unknown' | 'caught-up'; episode?: BaseItemDto };

/** Calendar days, not rounded 24-hour periods: correct across DST and midnight. */
function localDay(at: number) {
  const date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / RELEASE_DAY_MS;
}

function countdown(at: number, now: number, episode?: BaseItemDto): PinnedStatus {
  return { kind: 'countdown', days: Math.max(0, localDay(at) - localDay(now)), at, episode };
}

/** The feed already contains offset-adjusted dates. Never apply an offset twice
 * or turn a virtual episode into a playable card merely because its date passed. */
export function episodeReleaseStatus(item: BaseItemDto, now: number, resume = false): PinnedStatus {
  const at = Date.parse(item.PremiereDate ?? '');
  if (!resume && undatedReturningOpener(item)) return { kind: 'caught-up' };
  if (!resume && at > now) return countdown(at, now, item);
  if (item.LocationType === 'Virtual')
    return { kind: Number.isFinite(at) ? 'waiting' : 'unknown', episode: item };
  return { kind: 'ready', episode: item };
}

export function pinnedStatus(schedule: ReleaseSchedule | undefined, offsets: readonly ReleaseOffset[], now: number): PinnedStatus {
  if (!schedule) return { kind: 'unknown' };
  const days = (findOffset(offsets, schedule.series) ?? findOffset(offsets, schedule.offset.series))?.days ?? 0;
  const { item, resume, started, remaining } = releasePosition({ ...schedule, offset: { ...schedule.offset, days } });
  // Some upcoming series have an announced premiere but no episode list yet.
  // Never infer a playable episode from the show's premiere alone.
  if (!item) {
    const at = Date.parse(shiftedDate(schedule.series.PremiereDate, days) ?? '');
    return !started && !schedule.episodes.length && at > now
      ? countdown(at, now)
      : { kind: started ? 'caught-up' : 'unknown' };
  }
  const status = episodeReleaseStatus(item, now, resume);
  if (status.kind !== 'ready') return status;
  // Count contiguous available episodes from the same deduplicated watch anchor.
  // Stop at the next future/virtual episode rather than implying it can be skipped.
  let readyCount = 1;
  for (const next of remaining.slice(1)) {
    if (episodeReleaseStatus(adjustEpisode(next, days), now).kind !== 'ready') break;
    readyCount++;
  }
  return { ...status, readyCount, resume };
}

/** Reset only after the actual played episode is confirmed watched and the
 * same release policy that drives the card says there is nothing ready. */
export function pinnedReturnTarget(schedule: ReleaseSchedule | undefined, episodeId: string,
  offsets: readonly ReleaseOffset[], now: number): 'same' | 'first' | undefined {
  if (!schedule?.episodes.some(episode => episode.Id === episodeId && episode.UserData?.Played === true))
    return undefined;
  return pinnedStatus(schedule, offsets, now).kind === 'ready' ? 'same' : 'first';
}

export const PINNED_SORTS = ['pin', 'ready', 'release'] as const;
export type PinnedSort = (typeof PINNED_SORTS)[number];

export function sortPinnedShows<T extends { status: PinnedStatus }>(cards: T[], sort: PinnedSort): T[] {
  if (sort === 'pin') return cards;
  const rank = (status: PinnedStatus) => {
    if (status.kind === 'ready') return sort === 'ready' ? 0 : 1;
    if (status.kind === 'countdown') return sort === 'release' ? 0 : 1;
    return status.kind === 'waiting' ? 2 : 3;
  };
  // A stable sort preserves the pin order for ties and undated titles.
  return [...cards].sort((a, b) => rank(a.status) - rank(b.status) ||
    (a.status.kind === 'countdown' && b.status.kind === 'countdown' ? a.status.at - b.status.at : 0));
}
