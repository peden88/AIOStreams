import type { BaseItemDto } from './types';

export const PREMIERE_DAYS = 7;
export const MAX_PREMIERES = 12;
export const CONTINUE_ACTIONS = ['auto', 'resume', 'versions', 'details'] as const;
export type ContinueAction = (typeof CONTINUE_ACTIONS)[number];

/** An episode's card represents its show, including when the next episode replaces it. */
export function continueKey(item: BaseItemDto): string {
  return item.Type === 'Episode' && item.SeriesId
    ? `series:${item.SeriesId}`
    : `${item.Type ?? 'item'}:${item.Id ?? ''}`;
}

const providerNames: Record<string, string> = {
  imdb: 'imdb', tmdb: 'tmdb', themoviedb: 'tmdb', tvdb: 'tvdb', thetvdb: 'tvdb',
  kitsu: 'kitsu', mal: 'mal', myanimelist: 'mal', anilist: 'anilist',
  anidb: 'anidb', simkl: 'simkl', trakt: 'trakt',
};

function providerIds(item: BaseItemDto | undefined): Map<string, string> {
  const ids = new Map<string, string>();
  for (const [name, value] of Object.entries(item?.ProviderIds ?? {})) {
    const key = providerNames[name.toLowerCase()];
    const id = value?.trim().toLowerCase();
    if (key && id) ids.set(key, id);
  }
  return ids;
}

/** Never match on title text, and reject conflicting explicit provider IDs.
 * For example, two anthology entries may share an IMDb ID but not a MAL ID. */
function sameProviders(a: BaseItemDto | undefined, b: BaseItemDto | undefined) {
  const first = providerIds(a);
  const second = providerIds(b);
  let match = false;
  for (const [key, id] of first) {
    const other = second.get(key);
    if (other === undefined) continue;
    if (other !== id) return false;
    match = true;
  }
  return match;
}

export type SeriesLookup = ReadonlyMap<string, BaseItemDto>;

const sharedEpisode = (item: BaseItemDto) =>
  (item as BaseItemDto & { aiostreams?: { sharedId?: string } }).aiostreams?.sharedId;

export function sameContinueTitle(
  a: BaseItemDto,
  b: BaseItemDto,
  series: SeriesLookup
): boolean {
  if (a.Type !== b.Type) return false;
  if (a.Id && a.Id === b.Id) return true;
  if (a.Type === 'Movie') return sameProviders(a, b);
  if (a.Type !== 'Episode') return false;
  if (a.SeriesId && a.SeriesId === b.SeriesId) return true;
  const aShared = sharedEpisode(a);
  const bShared = sharedEpisode(b);
  if (aShared && (aShared === b.Id || aShared === bShared)) return true;
  if (bShared && bShared === a.Id) return true;
  const aSeries = a.SeriesId ? series.get(a.SeriesId) : undefined;
  const bSeries = b.SeriesId ? series.get(b.SeriesId) : undefined;
  // Conflicting series-level IDs also veto a weaker episode-level match.
  if (aSeries && bSeries) return sameProviders(aSeries, bSeries);
  return a.ParentIndexNumber != null && a.IndexNumber != null &&
    a.ParentIndexNumber === b.ParentIndexNumber && a.IndexNumber === b.IndexNumber &&
    sameProviders(a, b);
}

/** The caller supplies resume points before next episodes; the first match wins. */
export function deduplicateContinueItems(
  items: readonly BaseItemDto[],
  series: SeriesLookup
): BaseItemDto[] {
  const result: BaseItemDto[] = [];
  for (const item of items) {
    if (item.Id && !result.some((kept) => sameContinueTitle(kept, item, series)))
      result.push(item);
  }
  return result;
}

/** Only aired, unwatched first episodes with a known date, never specials. */
export function recentPremieres(items: readonly BaseItemDto[], now: number): BaseItemDto[] {
  const from = now - PREMIERE_DAYS * 24 * 60 * 60 * 1000;
  return items.filter((item) => {
    const at = Date.parse(item.PremiereDate ?? '');
    return item.Type === 'Episode' && !!item.Id && !!item.SeriesId &&
      item.ParentIndexNumber === 1 && item.IndexNumber === 1 &&
      item.LocationType !== 'Virtual' && at >= from && at <= now &&
      !hasProgress(item);
  }).sort((a, b) => Date.parse(b.PremiereDate!) - Date.parse(a.PremiereDate!));
}

function hasProgress(item: BaseItemDto): boolean {
  const u = item.UserData;
  return !!(u?.Played || (u?.PlayCount ?? 0) > 0 ||
    (u?.PlaybackPositionTicks ?? 0) > 0 || (u?.PlayedPercentage ?? 0) > 0 || u?.LastPlayedDate);
}

/** Do not add a premiere before the parent is known to be unwatched. AIO's
 * calendar follows watchlisted and recently watched shows; stock Jellyfin
 * supplies the user's library. Existing resume/next-up cards beat premieres. */
export function selectPremieres(
  candidates: readonly BaseItemDto[],
  existing: readonly BaseItemDto[],
  series: SeriesLookup,
  stock: boolean
): BaseItemDto[] {
  const result: BaseItemDto[] = [];
  for (const item of candidates) {
    const parent = item.SeriesId ? series.get(item.SeriesId) : undefined;
    if (!parent || hasProgress(parent) || (!stock && !parent.UserData?.IsFavorite)) continue;
    if ([...existing, ...result].some((other) => sameContinueTitle(other, item, series))) continue;
    result.push(item);
    if (result.length >= MAX_PREMIERES) break;
  }
  return result;
}

/** A snapshot is scoped to its account and the options that define its rows.
 * Hold a coherent result during a refresh, not an empty intermediate response. */
export function retainedRows<T>(
  previous: { scope: string; rows: T[] } | undefined,
  scope: string,
  rows: T[],
  pending: boolean
): T[] {
  return pending && previous?.scope === scope && previous.rows.length
    ? previous.rows : rows;
}
