import type { BaseItemDto } from './types';

export const PREMIERE_DAYS = 7;
export const MAX_PREMIERES = 12;
export const PREMIERE_PLACEMENTS = ['legacy', 'off', 'continue', 'row'] as const;
export type PremierePlacement = (typeof PREMIERE_PLACEMENTS)[number];
export type ActivePremierePlacement = Exclude<PremierePlacement, 'legacy'>;
export const PREMIERE_WINDOWS = [7, 14, 30, 60] as const;
export type PremiereWindow = (typeof PREMIERE_WINDOWS)[number];
export const PREMIERE_TYPES = ['new', 'returning', 'both'] as const;
export type PremiereType = (typeof PREMIERE_TYPES)[number];
export const PREMIERE_LIMITS = [12, 24, 48] as const;
export type PremiereLimit = (typeof PREMIERE_LIMITS)[number];
export interface PremiereOptions {
  days: PremiereWindow;
  types: PremiereType;
  limit: PremiereLimit;
  upcoming: boolean;
}
export const DEFAULT_PREMIERES: PremiereOptions = {
  days: PREMIERE_DAYS, types: 'new', limit: MAX_PREMIERES, upcoming: false,
};

/** Preserve V4's profile setting until the user explicitly chooses a placement. */
export function premierePlacement(value: PremierePlacement, legacyEnabled: boolean): ActivePremierePlacement {
  return value === 'legacy' ? (legacyEnabled ? 'continue' : 'off') : value;
}

const DAY_MS = 86_400_000;
export const CALENDAR_PAGE = 500;
const MAX_CALENDAR_PAGES = 4;

/** AIO calendar pages are ascending even when the request asks for descending.
 * If necessary, prefer the newest pages of the aired range. */
export function calendarPageOffsets(total: number, newestLast: boolean): number[] {
  const last = Math.max(0, Math.ceil(total / CALENDAR_PAGE) - 1);
  const count = Math.min(MAX_CALENDAR_PAGES - 1, last);
  return Array.from({ length: count }, (_, i) =>
    (newestLast ? last - i : i + 1) * CALENDAR_PAGE);
}

export function futurePremiere(item: BaseItemDto, now: number): boolean {
  return Date.parse(item.PremiereDate ?? '') > now;
}

/** Keep recent premieres first and reserve some space for soonest upcoming
 * ones when enabled. Unused positions are filled by the other group. */
export function capPremieres(items: readonly BaseItemDto[], limit: number, now: number): BaseItemDto[] {
  const aired = items.filter(item => !futurePremiere(item, now));
  const future = items.filter(item => futurePremiere(item, now));
  const reserved = Math.min(future.length, Math.ceil(limit / 3));
  const selected = aired.slice(0, limit - reserved);
  return [...selected, ...future.slice(0, limit - selected.length)];
}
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

// API results and saved snapshots replace their provider dictionary on change.
// Reuse normalised IDs across the pair comparisons in pins and Home shelves.
const normalised = new WeakMap<object, ReadonlyMap<string, string>>();
const anime = new Set(['mal', 'anilist', 'kitsu', 'anidb']);
function providerIds(providers: NonNullable<BaseItemDto['ProviderIds']>) {
  const cached = normalised.get(providers);
  if (cached) return cached;
  const ids = new Map<string, string>();
  for (const [name, value] of Object.entries(providers)) {
    const key = providerNames[name.toLowerCase()];
    const id = typeof value === 'string' ? value.trim().toLowerCase() : undefined;
    if (key && id) ids.set(key, id);
  }
  normalised.set(providers, ids);
  return ids;
}

/** Never match on title text, and reject conflicting explicit provider IDs.
 * For example, two anthology entries may share an IMDb ID but not a MAL ID. */
export function sameProviders(a: BaseItemDto | undefined, b: BaseItemDto | undefined) {
  if (!a?.ProviderIds || !b?.ProviderIds ||
      typeof a.ProviderIds !== 'object' || typeof b.ProviderIds !== 'object') return false;
  const first = providerIds(a.ProviderIds);
  const second = providerIds(b.ProviderIds);
  let match = false;
  let animeMatch = false;
  let matches = 0;
  for (const [key, id] of first) {
    const other = second.get(key);
    if (other === undefined) continue;
    if (other !== id) return false;
    match = true;
    matches++;
    if (anime.has(key)) animeMatch = true;
  }
  // Anime season-specific IDs can share a franchise IMDb ID. Distinct anime
  // namespaces need an additional corroborating ID; a title alone never matches.
  if (match && !animeMatch && matches < 2 && a.Type === 'Series' && b.Type === 'Series' &&
      [...first.keys()].some(key => anime.has(key)) && [...second.keys()].some(key => anime.has(key)))
    return false;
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

/** Only unstarted episode ones with a known date, never specials. Future
 * virtual episodes are valid calendar cards, but aired missing ones are not. */
export function recentPremieres(
  items: readonly BaseItemDto[], now: number, options: PremiereOptions = DEFAULT_PREMIERES
): BaseItemDto[] {
  const from = now - options.days * DAY_MS;
  const to = now + (options.upcoming ? options.days * DAY_MS : 0);
  return items.filter((item) => {
    const at = Date.parse(item.PremiereDate ?? '');
    const season = item.ParentIndexNumber ?? 0;
    const allowed = options.types === 'both' ? season >= 1 : options.types === 'new' ? season === 1 : season > 1;
    return item.Type === 'Episode' && !!item.Id && !!item.SeriesId &&
      allowed && item.IndexNumber === 1 && at >= from && at <= to &&
      (item.LocationType !== 'Virtual' || at > now) && !hasProgress(item);
  }).sort((a, b) => {
    const first = Date.parse(a.PremiereDate!);
    const second = Date.parse(b.PremiereDate!);
    if ((first > now) !== (second > now)) return first > now ? 1 : -1;
    return first > now ? first - second : second - first;
  });
}

function hasProgress(item: BaseItemDto): boolean {
  const u = item.UserData;
  return !!(u?.Played || (u?.PlayCount ?? 0) > 0 ||
    (u?.PlaybackPositionTicks ?? 0) > 0 || (u?.PlayedPercentage ?? 0) > 0 || u?.LastPlayedDate);
}

/** Compare an actual episode, not merely its series (Upcoming can contain
 * a different episode of the same show). */
export function samePremiereEpisode(a: BaseItemDto, b: BaseItemDto, series: SeriesLookup): boolean {
  if (a.Type !== 'Episode' || b.Type !== 'Episode') return false;
  if (a.Id && a.Id === b.Id) return true;
  const aShared = sharedEpisode(a), bShared = sharedEpisode(b);
  if (aShared && (aShared === b.Id || aShared === bShared)) return true;
  if (bShared && bShared === a.Id) return true;
  return a.ParentIndexNumber != null && a.IndexNumber != null &&
    a.ParentIndexNumber === b.ParentIndexNumber && a.IndexNumber === b.IndexNumber &&
    sameContinueTitle(a, b, series);
}

/** Only an exact Next Up episode may drop its show; an alias uses the actual
 * Next Up series ID, never a different unwatched episode or mere title match. */
export function nextUpDropSeriesId(
  item: BaseItemDto, next: readonly BaseItemDto[], series: SeriesLookup
): string | undefined {
  const exact = next.find(candidate => candidate.SeriesId && item.Id && candidate.Id === item.Id);
  return (exact ?? next.find(candidate => candidate.SeriesId &&
    samePremiereEpisode(item, candidate, series)))?.SeriesId ?? undefined;
}

/** Started shows stay in Continue Watching. An unstarted next-up premiere can
 * move into the dedicated row instead, including a returning season. An older
 * unwatched episode in Next Up blocks promotion. */
export function selectPremieres(
  candidates: readonly BaseItemDto[],
  resumed: readonly BaseItemDto[],
  series: SeriesLookup,
  stock: boolean,
  next: readonly BaseItemDto[] = [],
  limit = MAX_PREMIERES,
  now = Date.now(),
): BaseItemDto[] {
  const result: BaseItemDto[] = [];
  for (const item of candidates) {
    const parent = item.SeriesId ? series.get(item.SeriesId) : undefined;
    if (!parent || hasProgress(item) || (!stock && parent.UserData?.Likes === false)) continue;
    const returning = (item.ParentIndexNumber ?? 0) > 1;
    if (!returning && hasProgress(parent)) continue;
    if (!stock && !parent.UserData?.IsFavorite && !(returning && hasProgress(parent))) continue;
    if ([...resumed, ...result].some(other => sameContinueTitle(other, item, series))) continue;
    if (next.some(other => sameContinueTitle(other, item, series) &&
      (!samePremiereEpisode(item, other, series) || hasProgress(other)))) continue;
    result.push(item);
  }
  return capPremieres(result, limit, now);
}

/** Only remove a Next Up entry if that very episode was actually selected for
 * the premiere row, not simply because it was a candidate. */
export function withoutPromotedPremieres(
  next: readonly BaseItemDto[], premieres: readonly BaseItemDto[], series: SeriesLookup
): BaseItemDto[] {
  return next.filter(item => !premieres.some(premiere => samePremiereEpisode(item, premiere, series)));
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

/** Count the contiguous unstarted, aired episodes under the same series and season. */
export function premiereEpisodeCount(first: BaseItemDto, calendar: readonly BaseItemDto[], now: number) {
  if (first.IndexNumber !== 1 || futurePremiere(first, now)) return 0;
  const slots = new Set<number>();
  const watched = new Set<number>();
  for (const item of calendar) {
    if (item.SeriesId !== first.SeriesId || item.ParentIndexNumber !== first.ParentIndexNumber ||
      !item.IndexNumber || item.LocationType === 'Virtual' || !(Date.parse(item.PremiereDate ?? '') <= now)) continue;
    if (hasProgress(item)) watched.add(item.IndexNumber);
    else slots.add(item.IndexNumber);
  }
  let count = 0;
  while (slots.has(count + 1) && !watched.has(count + 1)) count++;
  return count;
}
export function premiereCount(item: BaseItemDto) {
  return (item as BaseItemDto & { aiostreams?: { premiereEpisodeCount?: number } }).aiostreams?.premiereEpisodeCount ?? 0;
}
