import { snapshotKey, validRow } from '@/lib/performance/snapshot-policy';
import { homeEpoch, persistSnapshot } from '@/lib/cache';
import { episodeWindow, prepareSeason, titleTarget } from './title-ready';
import { loadEpisodePages } from './episode-pages';
import { useHiddenTitles } from './use-hidden-titles';
import { isHiddenTitle } from './hidden-titles';
import { t } from '@lingui/core/macro';
import React from 'react';
import {
  keepPreviousData,
  infiniteQueryOptions,
  type QueryCache,
  type QueryClient,
  type InfiniteData,
  queryOptions,
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { JellyfinClient } from './client';
import { useSession } from './session';
import { useReleaseOffsets, releaseKey, loadReleaseSchedules, releaseParents, offsetForSeries } from './use-release-offsets';
import { adjustEpisode, adjustKnownEpisode, reconcileReleaseFeed, reconcileReleaseCalendar, releaseNext } from './release-offsets';
import { useFeature, useServerInfo } from './server-info';
import { settings, useSetting } from '@/lib/settings';
import { background, tvPerformance } from '@/lib/performance';
import { adjacentIds } from '@/lib/performance/policy';
import { focusDwell, metadataFreshness, predictionIndices } from '@/lib/performance/v3';
import { getLimits, useLimits } from '@/lib/performance/resources';
import { backdropUrl, logoUrl, landscapeUrl } from '@/lib/artwork/urls';
import { preloadImage } from '@/lib/cache/images';
import { measureRequest } from '@/lib/performance/capture';
import { usePageShown } from '@/lib/page-shown';
import { episodeMarks, lacksDetails, pickable, upToIndex } from '@/lib/format';
import type {
  BaseItemDto,
  BaseItemDtoQueryResult,
  SearchHintResult,
} from './types';

export const PAGE = 60;
/** Within most catalogs' own page, so the first answer waits on one upstream page. */
const FIRST_PAGE = 20;

/** Jellyfin's sort for what was added last. */
export const NEWEST = 'DateCreated,SortName';

/** Every key starts here, so a user switch or sign-out drops them all. */
export function useKey() {
  const { client, user } = useSession();
  return React.useMemo(
    () => ['jf', client.base, user.Id] as const,
    [client.base, user.Id]
  );
}

/** Libraries of movies and shows; music, books, photos and the like are left out. */
const SHOWN_LIBRARIES = new Set(['movies', 'tvshows', 'boxsets', 'mixed']);

function shownLibraries(
  result: BaseItemDtoQueryResult
): BaseItemDtoQueryResult {
  return {
    ...result,
    Items: result.Items?.filter(
      (v) => !v.CollectionType || SHOWN_LIBRARIES.has(v.CollectionType)
    ),
  };
}

function useViewsOptions() {
  const { client, user } = useSession();
  return queryOptions({
    queryKey: [...useKey(), 'views'],
    meta: { cache: 'home' },
    queryFn: () =>
      client.get<BaseItemDtoQueryResult>('/UserViews', { userId: user.Id }),
    staleTime: 5 * 60_000,
  });
}

export function useViews() {
  return useQuery({ ...useViewsOptions(), select: shownLibraries });
}

const liveTvView = (result: BaseItemDtoQueryResult) =>
  result.Items?.find((v) => v.CollectionType === 'livetv') ?? null;

/** The server's Live TV, which only servers with channels list. */
export function useLiveTvView() {
  return useQuery({ ...useViewsOptions(), select: liveTvView });
}

/** What a library holds by its type; one without a type holds both. */
export function libraryTypes(view: BaseItemDto): string {
  /* eslint-disable lingui/no-unlocalized-strings -- Jellyfin's item types */
  switch (view.CollectionType) {
    case 'movies':
      return 'Movie';
    case 'tvshows':
      return 'Series';
    case 'boxsets':
      return 'BoxSet';
    default:
      return 'Movie,Series';
  }
  /* eslint-enable lingui/no-unlocalized-strings */
}

export function useResume() {
  const { client, user } = useSession();
  const { offsets } = useReleaseOffsets();
  const [hideLive] = useSetting(settings.interface.continueHideLive);
  return useQuery({
    queryKey: [...useKey(), 'resume'],
    meta: { cache: 'home' },
    select: result => hideLive || offsets.length ? { ...result, Items: result.Items
      ?.filter(i => !hideLive || i.Type !== 'TvChannel' && i.Type !== 'LiveTvProgram')
      .map(e => adjustKnownEpisode(e, offsets)) } : result,
    queryFn: () =>
      client.get<BaseItemDtoQueryResult>('/UserItems/Resume', {
        userId: user.Id,
        Limit: 24,
        MediaTypes: 'Video',
        Fields: 'ProviderIds',
      }),
  });
}

export function useNextUp() {
  const { client, user } = useSession();
  const { offsets } = useReleaseOffsets();
  const shown = usePageShown();
  const query = useQueryClient();
  return useQuery({
    queryKey: [...useKey(), 'next-up', ...releaseKey(offsets)],
    meta: { cache: 'home' },
    refetchInterval: shown && offsets.length ? 60_000 : false,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const [result, schedules] = await Promise.all([client.get<BaseItemDtoQueryResult>('/Shows/NextUp', {
        userId: user.Id, Limit: 24, EnableResumable: false, Fields: 'ProviderIds',
      }, signal), loadReleaseSchedules(query, client, user.Id!, offsets)]);
      if (!schedules.length) return result;
      const parents = await releaseParents(client, user.Id!, result.Items ?? [], schedules, signal);
      const items = reconcileReleaseFeed(result.Items ?? [], schedules, parents, 'next', Date.now())
        .sort((a, b) => upNextAt(b) - upNextAt(a));
      return { ...result, Items: items.slice(0, 24), TotalRecordCount: items.length };
    },
  });
}

/** When a title was last watched; for a next episode, when its show was. */
export function watchedAt(item: BaseItemDto): number {
  const show = (item as { aiostreams?: { showWatchedAt?: unknown } }).aiostreams
    ?.showWatchedAt;
  const at = typeof show === 'string' ? show : item.UserData?.LastPlayedDate;
  return (at && Date.parse(at)) || 0;
}

export function upNextAt(item: BaseItemDto): number {
  const watched = watchedAt(item);
  const aired = Date.parse(item.PremiereDate ?? '') || 0;
  return watched && Math.max(watched, Math.min(aired, Date.now()));
}

/** Most recently watched or aired first; next episodes without times stay after resume points. */
export function mergeRows(
  resume: BaseItemDto[] | null | undefined,
  nextUp: BaseItemDto[] | null | undefined
): BaseItemDto[] {
  const seen = new Set<string>();
  return [...(resume ?? []), ...(nextUp ?? [])]
    .filter((item) => {
      const keys = [item.Id, item.SeriesId].filter((k): k is string => !!k);
      if (keys.some((k) => seen.has(k))) return false;
      keys.forEach((k) => seen.add(k));
      return true;
    })
    .sort((a, b) => upNextAt(b) - upNextAt(a));
}

export type ItemFilter = 'unplayed' | 'played' | 'favorite' | 'resumable';

const FILTERS: Record<ItemFilter, string> = {
  unplayed: 'IsUnplayed',
  played: 'IsPlayed',
  favorite: 'IsFavorite',
  resumable: 'IsResumable',
};

export interface ItemPagesOptions {
  snapshotCount?: number;
  pageSize?: number;
  filter?: ItemFilter;
  types?: string;
  genreId?: string;
  genre?: string;
  recursive?: boolean;
  enabled?: boolean;
  /** Jellyfin's sort names, without which a catalog keeps its own order. */
  sortBy?: string;
  descending?: boolean;
}

/**
 * The items of a library or collection, in the catalog's order. A library is
 * asked for recursively by its types, as a server may keep its movies in folders.
 */
export function useItemPagesOptions(
  parentId: string,
  opts: ItemPagesOptions = {}
) {
  const { client, user } = useSession();
  const pageSize = opts.pageSize ?? PAGE;
  const { hidden } = useHiddenTitles();
  // A stable selector lets TanStack reuse filtered pages while focus moves.
  const select = React.useCallback((data: InfiniteData<BaseItemDtoQueryResult, number>) => {
    if (opts.filter === 'favorite' || !hidden.length) return data;
    return {
      ...data,
      pages: data.pages.map(page => ({
        ...page,
        Items: page.Items?.filter(item => !isHiddenTitle(item, hidden)),
      })),
    };
  }, [opts.filter, hidden]);
  return infiniteQueryOptions({
    queryKey: [
      ...useKey(),
      'items',
      parentId,
      opts.filter,
      opts.types,
      opts.genreId,
      opts.genre,
      opts.recursive,
      pageSize,
      opts.sortBy,
      opts.descending,
      ...(opts.snapshotCount ? [snapshotKey,opts.snapshotCount] : []),
    ],
    meta: { cache: opts.snapshotCount ? undefined : 'home' },
    select,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal, queryKey }) => {
      const epoch = homeEpoch();
      // A dead endpoint must not monopolise the serial idle queue.
      const bounded = opts.snapshotCount ? new AbortController() : undefined;
      const abort = () => bounded?.abort();
      const timer = bounded ? setTimeout(abort,20000) : undefined;
      if (bounded) {
        if (signal.aborted) abort();
        else signal.addEventListener('abort',abort,{once:true});
      }
      const result = await measureRequest('catalog', () => client.get<BaseItemDtoQueryResult>(
        '/Items',
        {
          userId: user.Id,
          ParentId: parentId,
          StartIndex: pageParam,
          Limit: pageParam ? pageSize : opts.snapshotCount ?? Math.min(pageSize, FIRST_PAGE),
          IncludeItemTypes: opts.types,
          GenreIds: opts.genreId,
          Genres: opts.genre,
          Recursive: opts.recursive,
          Filters: opts.filter ? FILTERS[opts.filter] : undefined,
          SortBy: opts.sortBy,
          SortOrder: opts.sortBy
            ? opts.descending
              ? 'Descending'
              : 'Ascending'
            : undefined,
          EnableTotalRecordCount: true,
        },
        bounded?.signal ?? signal
      )).finally(()=>{
        clearTimeout(timer);
        if (bounded) signal.removeEventListener('abort',abort);
      });
      if (!pageParam && opts.snapshotCount && !signal.aborted && validRow(result,opts.snapshotCount))
        persistSnapshot(queryKey,result,epoch);
      return result;
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + (p.Items?.length ?? 0), 0);
      return last.Items?.length && loaded < (last.TotalRecordCount ?? 0)
        ? loaded
        : undefined;
    },
    enabled: opts.enabled ?? true,
    staleTime: 5 * 60_000,
  });
}

export function useItemPages(parentId: string, opts: ItemPagesOptions = {}) {
  const pages = useInfiniteQuery(useItemPagesOptions(parentId, opts));
  const { data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = pages;
  React.useEffect(() => {
    if (opts.enabled === false || !data || !hasNextPage || isFetching || isFetchNextPageError ||
      data.pages.some(p => p.Items?.length)) return;
    void fetchNextPage({ cancelRefetch: false });
  }, [opts.enabled, data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
  return pages;
}

export function useLibraryHeads(views: BaseItemDto[], limit: number) {
  const { client, user } = useSession();
  const key = useKey();
  const queryClient = useQueryClient();
  const genres = useGenresOptions();
  const genreRequired = useFeature('genreRequired');
  const { stock } = useServerInfo();
  return useQueries({
    queries: views.map((view) => ({
      queryKey: [...key, 'head', view.Id, limit],
      meta: { cache: 'home' },
      queryFn: async () => {
        const required = genreRequired && needsGenre(view);
        // A server with the feature flags every library that needs a genre.
        const offered =
          genreRequired && !required
            ? undefined
            : await queryClient.fetchQuery(genres(view.Id!));
        return client.get<BaseItemDtoQueryResult>('/Items', {
          userId: user.Id,
          ParentId: view.Id,
          IncludeItemTypes: libraryTypes(view),
          GenreIds: defaultGenre(offered?.Items, required)?.Id,
          Recursive: true,
          Limit: limit,
          ...(stock && { SortBy: NEWEST, SortOrder: 'Descending' }),
        });
      },
      staleTime: 5 * 60_000,
    })),
  });
}

/**
 * A person's work, newest first. Pages advance by the server's offset, since
 * a title no addon here can open is left out of its page.
 */
export function usePersonItems(personId: string, types: string, credits=false) {
  const { client, user } = useSession();
  return useInfiniteQuery({
    queryKey: [...useKey(), 'person-items', personId, types, credits],
    meta: { cache: 'titles' },
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      client.get<BaseItemDtoQueryResult>('/Items', {
        userId: user.Id,
        PersonIds: personId,
        Fields:credits?'People,Genres,ProviderIds':undefined,
        IncludeItemTypes: types,
        Recursive: true,
        SortBy: 'PremiereDate,ProductionYear,SortName',
        SortOrder: 'Descending',
        StartIndex: pageParam,
        Limit: PAGE,
      }),
    getNextPageParam: (last, pages) => {
      const offset = pages.length * PAGE;
      return offset < (last.TotalRecordCount ?? 0) ? offset : undefined;
    },
    staleTime: 60 * 60_000,
  });
}

/** The next episode of each show the user is caught up on. */
export function useUpcoming(enabled = true) {
  const { client, user } = useSession();
  const { offsets } = useReleaseOffsets();
  const shown = usePageShown();
  const query = useQueryClient();
  return useQuery({
    enabled,
    queryKey: [...useKey(), 'upcoming', ...releaseKey(offsets)],
    meta: { cache: 'home' },
    queryFn: async ({ signal }) => {
      const [result, schedules] = await Promise.all([client.get<BaseItemDtoQueryResult>('/Shows/Upcoming', {
        userId: user.Id, Limit: 24,
      }, signal), loadReleaseSchedules(query, client, user.Id!, offsets)]);
      if (!schedules.length) return result;
      const parents = await releaseParents(client, user.Id!, result.Items ?? [], schedules, signal);
      const items = reconcileReleaseFeed(result.Items ?? [], schedules, parents, 'upcoming', Date.now())
        .sort((a, b) => Date.parse(a.PremiereDate ?? '') - Date.parse(b.PremiereDate ?? ''));
      return { ...result, Items: items.slice(0, 24), TotalRecordCount: items.length };
    },
    staleTime: offsets.length ? 60_000 : 30 * 60_000,
    refetchInterval: shown && offsets.length ? 60_000 : false,
    refetchIntervalInBackground: false,
  });
}

/** The library's episodes airing between two dates, aired ones included. */
export function useCalendar(from: Date, to: Date, enabled = true) {
  const { client, user } = useSession();
  const { offsets } = useReleaseOffsets();
  const query = useQueryClient();
  return useQuery({
    queryKey: [...useKey(), 'calendar', from.getTime(), to.getTime(), ...releaseKey(offsets)],
    meta: { cache: 'home' },
    enabled,
    queryFn: async ({ signal }) => {
      const [result, schedules] = await Promise.all([client.get<BaseItemDtoQueryResult>('/Items', {
        userId: user.Id, IncludeItemTypes: 'Episode,Movie', Recursive: true,
        MinPremiereDate: from.toISOString(), MaxPremiereDate: to.toISOString(),
        SortBy: 'PremiereDate', Limit: 500, Fields: 'Genres,Tags,ProductionLocations,ProviderIds',
      }, signal), loadReleaseSchedules(query, client, user.Id!, offsets)]);
      if (!schedules.length) return result;
      const parents = await releaseParents(client, user.Id!, result.Items ?? [], schedules, signal);
      const items = reconcileReleaseCalendar(result.Items ?? [], schedules, parents, from.getTime(), to.getTime());
      return { ...result, Items: items, TotalRecordCount: items.length };
    },
    staleTime: 30 * 60_000,
  });
}

function useGenresOptions() {
  const { client, user } = useSession();
  const key = useKey();
  return (viewId: string) =>
    queryOptions({
      queryKey: [...key, 'genres', viewId],
      meta: { cache: 'home' },
      queryFn: () =>
        client.get<BaseItemDtoQueryResult>('/Genres', {
          userId: user.Id,
          ParentId: viewId,
        }),
      staleTime: 30 * 60_000,
    });
}

export function useGenres(viewId: string) {
  return useQuery({ ...useGenresOptions()(viewId), enabled: !!viewId });
}

export function needsGenre(view: BaseItemDto | undefined): boolean {
  const extension = view as { aiostreams?: { genreRequired?: boolean } };
  return extension?.aiostreams?.genreRequired === true;
}

/**
 * The genre a library opens with: None where offered, which a catalog that
 * needs a genre reads as all of it, else the first when it needs one.
 */
export function defaultGenre(
  genres: BaseItemDto[] | null | undefined,
  required: boolean
): BaseItemDto | undefined {
  return (
    genres?.find((g) => g.Name === 'None') ??
    (required ? genres?.[0] : undefined)
  );
}

export function useSearch(
  term: string,
  types = 'Movie,Series',
  enabled = true
) {
  const { client, user } = useSession();
  return useQuery({
    queryKey: [...useKey(), 'search', types, term],
    meta: { cache: 'search' },
    queryFn: ({ signal }) =>
      client.get<BaseItemDtoQueryResult>('/Items', {
        userId: user.Id,
        SearchTerm: term,
        Recursive: true,
        IncludeItemTypes: types,
        Limit: 48,
      }, signal),
    enabled: enabled && term.length >= 2,
    placeholderData: keepPreviousData,
  });
}

export function useSearchSuggestions(
  term: string,
  limit: number,
  enabled = true
) {
  const { client, user } = useSession();
  return useQuery({
    queryKey: [...useKey(), 'search-suggestions', term, limit],
    queryFn: ({ signal }) =>
      client.get<SearchHintResult>('/Search/Hints', {
        userId: user.Id,
        SearchTerm: term,
        IncludeItemTypes: 'Movie,Series',
        Limit: limit,
      }, signal),
    enabled: enabled && term.length >= 2,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
}

/** What the item pages show beyond a row's fields. Jellyfin builds `ExternalUrls` from `ProviderIds`. */
/* eslint-disable lingui/no-unlocalized-strings -- Jellyfin's field names */
const DETAIL_FIELDS = [
  'AirTime',
  'Chapters',
  'ExternalUrls',
  'Genres',
  'Overview',
  'People',
  'PrimaryImageAspectRatio',
  'ProductionLocations',
  'ProviderIds',
  'RemoteTrailers',
  'Studios',
  'Taglines',
  'Trickplay',
].join(',');
/* eslint-enable lingui/no-unlocalized-strings */

/**
 * Looked up by id, not at `/Items/{id}`, which always carries the versions and
 * so makes a server run its addons for every page.
 */
export async function requestItem(
  client: JellyfinClient,
  userId: string,
  itemId: string,
  signal?: AbortSignal
): Promise<BaseItemDto> {
  const { Items } = await client.get<BaseItemDtoQueryResult>(
    '/Items',
    { userId, Ids: itemId, Fields: DETAIL_FIELDS },
    signal
  );
  const item = Items?.[0];
  if (!item) throw new Error(t`This item was not found`);
  return item;
}

/** The lists a query's answer holds: a page of items, pages of them, or items. */
function listsIn(data: unknown): unknown[][] {
  if (Array.isArray(data)) return [data];
  const { Items, pages } = (data ?? {}) as { Items?: unknown; pages?: unknown };
  if (Array.isArray(Items)) return [Items];
  if (Array.isArray(pages)) return pages.flatMap(listsIn);
  return [];
}

// A confirmed card selection can supply its own placeholder without scanning
// the full query cache. This never becomes the authoritative title response.
const pickedCards = new WeakMap<JellyfinClient, {
  user: string | undefined;
  item: BaseItemDto;
  until: number;
}>();
const listedIndexes = new WeakMap<object, Map<string, BaseItemDto>>();

function listedItem(
  cache: QueryCache,
  base: string,
  userId: string | undefined,
  itemId: string
): BaseItemDto | undefined {
  for (const query of cache.getAll()) {
    const [jf, server, user] = query.queryKey;
    if (jf !== 'jf' || server !== base || user !== userId) continue;
    const data = query.state.data;
    if (!data || typeof data !== 'object') continue;
    let index = listedIndexes.get(data);
    if (!index) {
      index = new Map();
      for (const list of listsIn(data)) for (const entry of list) {
        const item = entry as BaseItemDto | null;
        if (item?.Id && !index.has(item.Id)) index.set(item.Id, item);
      }
      listedIndexes.set(data, index);
    }
    const found = index.get(itemId);
    if (found) return found;
  }
  return undefined;
}

/**
 * With `page`, for the title's page: a list already loaded that shows the item
 * stands in until it arrives, and it is asked for as the page starts to draw.
 */
function useItemOptions() {
  const { client, user } = useSession();
  const key = useKey();
  const [minutes] = useSetting(settings.performance.metadataMinutes);
  const staleTime = metadataFreshness(tvPerformance() ? minutes : 0, 'title');
  return React.useCallback(
    (itemId: string) =>
      queryOptions<BaseItemDto>({
        queryKey: [...key, 'item', itemId],
        // A metadata miss during a hover must not suppress a later retry for
        // the entire title freshness window.
        staleTime: (query) => query.state.data && lacksDetails(query.state.data) ? 0 : staleTime,
        meta: {
          cache: 'titles',
          keep: (item) => !lacksDetails(item as BaseItemDto),
        },
        // Dropped once nothing shows it, as the hero asks for each card it passes.
        queryFn: ({ signal }) => measureRequest('title', () => requestItem(client, user.Id!, itemId, signal)),
      }),
    [client, user.Id, key, staleTime]
  );
}

export function useFetchItem() {
  const queryClient = useQueryClient();
  const options = useItemOptions();
  const { offsets } = useReleaseOffsets();
  const { client, user } = useSession();
  return async (itemId: string) => {
    const item = await queryClient.fetchQuery(options(itemId));
    const offset = item.Type === 'Episode' && item.SeriesId
      ? await offsetForSeries(client, user.Id!, item.SeriesId, offsets, undefined, queryClient) : undefined;
    return offset ? adjustEpisode(item, offset.days) : adjustKnownEpisode(item, offsets);
  };
}

export function useItem(itemId: string, opts: { page?: boolean } = {}) {
  const { client, user } = useSession();
  const queryClient = useQueryClient();
  const itemOptions = useItemOptions();
  const options = React.useMemo(() => itemOptions(itemId), [itemOptions, itemId]);
  const listed = React.useMemo(() => {
    if (!opts.page || !itemId || queryClient.getQueryData(options.queryKey)) return;
    const picked = pickedCards.get(client);
    if (picked && picked.user === user.Id && picked.item.Id === itemId &&
        picked.until >= performance.now()) return picked.item;
    return listedItem(queryClient.getQueryCache(), client.base, user.Id, itemId);
  }, [opts.page, queryClient, client, user.Id, itemId, options.queryKey]);
  if (opts.page && itemId && !queryClient.getQueryState(options.queryKey))
    void queryClient.prefetchQuery(options);
  const { offsets } = useReleaseOffsets();
  return useQuery({ ...options, placeholderData: listed, enabled: !!itemId,
    select: item => adjustKnownEpisode(item, offsets),
  });
}

function useShowOptions() {
  const { client, user } = useSession();
  const key = useKey();
  const [minutes] = useSetting(settings.performance.metadataMinutes);
  const freshness = tvPerformance() ? minutes : 0;
  const { offsets } = useReleaseOffsets();
  const query = useQueryClient();
  return React.useMemo(
    () => ({
      seasons: (seriesId: string) =>
        queryOptions({
          queryKey: [...key, 'seasons', seriesId],
          staleTime: metadataFreshness(freshness, 'seasons'),
          meta: { cache: 'titles' },
          queryFn: ({ signal }) =>
            measureRequest('seasons', () => client.get<BaseItemDtoQueryResult>(
              `/Shows/${seriesId}/Seasons`,
              {
                userId: user.Id,
              },
              signal
            )),
        }),
      episodes: (seriesId: string, seasonId: string | undefined) =>
        queryOptions({
          queryKey: [...key, 'episodes', seriesId, seasonId, ...releaseKey(offsets)],
          staleTime: metadataFreshness(freshness, 'episodes'),
          meta: { cache: 'titles' },
          queryFn: async ({ signal }) => {
            const result = await measureRequest('episodes', () => loadEpisodePages(
              client, seriesId, { userId: user.Id, SeasonId: seasonId }, signal
            ));
            const offset = await offsetForSeries(client, user.Id!, seriesId, offsets, signal, query);
            return offset ? { ...result, Items: result.Items?.map(e => adjustEpisode(e, offset.days)) } : result;
          },
        }),
      nextUp: (seriesId: string) =>
        queryOptions({
          queryKey: [...key, 'next-up', seriesId, ...releaseKey(offsets)],
          meta: { cache: 'titles' },
          queryFn: async ({ signal }) => {
            const offset = await offsetForSeries(client, user.Id!, seriesId, offsets, signal, query);
            if (offset) {
              const [schedule] = await loadReleaseSchedules(query, client, user.Id!, [offset]);
              if (schedule) {
                const item = releaseNext(schedule, Date.now(), false);
                return { Items: item ? [item] : [], TotalRecordCount: item ? 1 : 0 } as BaseItemDtoQueryResult;
              }
            }
            return client.get<BaseItemDtoQueryResult>('/Shows/NextUp', {
              userId: user.Id, SeriesId: seriesId, Limit: 1,
            }, signal);
          },
        }),
    }),
    [client, user.Id, key, freshness, offsets, query]
  );
}

export function useSeasons(seriesId: string, enabled: boolean) {
  return useQuery({ ...useShowOptions().seasons(seriesId), enabled });
}

export function useEpisodes(seriesId: string, seasonId: string | undefined) {
  return useQuery({
    ...useShowOptions().episodes(seriesId, seasonId),
    enabled: !!seasonId,
  });
}

/** The episode a show continues with. */
export function useNextUpFor(seriesId: string, enabled: boolean) {
  return useQuery({ ...useShowOptions().nextUp(seriesId), enabled });
}

/** Waits for the episode a show continues with, sharing a request already on its way. */
export function useFetchNextUp() {
  const queryClient = useQueryClient();
  const show = useShowOptions();
  return (seriesId: string) =>
    queryClient.fetchQuery(show.nextUp(seriesId)).then((res) => res.Items?.[0]);
}

/** The season a show's page opens on: the first with something left, skipping specials. */
export function openingSeason(seasons: BaseItemDto[]): BaseItemDto | undefined {
  const regular = seasons.filter((s) => (s.IndexNumber ?? 1) > 0);
  return regular.find((s) => !s.UserData?.Played) ?? regular[0] ?? seasons[0];
}

/**
 * Asks for a show's next episode, seasons and opening episodes as its page
 * starts to draw, rather than each once the page has drawn the one before.
 */
export function useShowAhead(
  seriesId: string,
  isShow: boolean,
  seasonId: string | undefined
) {
  const queryClient = useQueryClient();
  const show = useShowOptions();
  const shown = usePageShown();
  React.useEffect(() => {
    if (!isShow || !shown) return;
    const controller = new AbortController();
    void queryClient.prefetchQuery(show.nextUp(seriesId));
    void prepareSeason(
      seasonId,
      async () => {
        const result = await queryClient.fetchQuery(show.seasons(seriesId));
        return openingSeason(result.Items ?? [])?.Id ?? undefined;
      },
      id => queryClient.prefetchQuery(show.episodes(seriesId, id)),
      controller.signal
    ).catch(() => {});
    return () => controller.abort();
  }, [queryClient, show, seriesId, isShow, seasonId, shown]);
}

/** Focus speculation shares the exact foreground query keys. Each network request
 * takes one queue slot, not a nested chain holding one while waiting for another. */
function warmTitleArt(server: JellyfinClient, item: BaseItemDto, signal: AbortSignal) {
  for (const url of [
    backdropUrl(server, item, { maxWidth: 1920 }),
    logoUrl(server, item, { maxWidth: 416 }),
  ]) if (url) void background.enqueue('art:' + url, 4, signal, () => preloadImage(url, signal));
}

function warmEpisodes(server: JellyfinClient, items: BaseItemDto[], episode: string | undefined, signal: AbortSignal) {
  for (const item of episodeWindow(items, episode, upToIndex)) {
    const url = landscapeUrl(server, item, { maxWidth: 320 });
    if (url) void background.enqueue('art:' + url, 4, signal, () => preloadImage(url, signal));
  }
}

function warmShow(
  client: QueryClient,
  server: JellyfinClient,
  show: ReturnType<typeof useShowOptions>,
  target: NonNullable<ReturnType<typeof titleTarget>>,
  priority: number,
  signal: AbortSignal
) {
  const seasons = show.seasons(target.id);
  return prepareSeason(target.season, async () => {
    await background.enqueue(JSON.stringify(seasons.queryKey), priority, signal,
      () => client.prefetchQuery(seasons));
    if (signal.aborted || target.season) return;
    return openingSeason(client.getQueryData(seasons.queryKey)?.Items ?? [])?.Id ?? undefined;
  }, async (season) => {
    const episodes = show.episodes(target.id, season);
    await background.enqueue(JSON.stringify(episodes.queryKey), priority, signal,
      () => client.prefetchQuery(episodes));
    if (!signal.aborted && getLimits().artwork >= 8)
      warmEpisodes(server, client.getQueryData(episodes.queryKey)?.Items ?? [], target.episode, signal);
  }, signal);
}

/** Warm only a small number of watched titles after Home has settled. */
export function useWatchedTitleWarmup(items: BaseItemDto[]) {
  const queryClient = useQueryClient();
  const { client: server } = useSession();
  const itemOptions = useItemOptions();
  const show = useShowOptions();
  const shown = usePageShown();
  const limits = useLimits();
  const targets = React.useMemo(() => {
    const seen = new Set<string>();
    return items.filter((item) => {
      const id = item.Type === 'Episode' ? item.SeriesId : item.Id;
      if (!id || seen.has(id) || !['Series', 'Episode', 'Movie'].includes(item.Type ?? '')) return false;
      seen.add(id);
      return true;
    }).slice(0, limits.homeTitles);
  }, [items, limits.homeTitles]);
  React.useEffect(() => {
    if (!tvPerformance() || !shown || !targets.length) return;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;
    let completed = false;
    const run = () => {
      controller = new AbortController();
      const { signal } = controller;
      const work: Promise<void>[] = [];
      for (const target of targets) {
        const plan = titleTarget(target);
        if (!plan) continue;
        const info = itemOptions(plan.id);
        work.push(background.enqueue(JSON.stringify(info.queryKey), 3, signal, () =>
          queryClient.prefetchQuery(info)
        ).then(() => {
          if (signal.aborted || !getLimits().artwork) return;
          const data = queryClient.getQueryData(info.queryKey);
          if (data) warmTitleArt(server, data, signal);
        }));
        if (plan.show) work.push(warmShow(queryClient, server, show, plan, 3, signal));
      }
      void Promise.allSettled(work).then(() => {
        if (!signal.aborted) completed = true;
      });
    };
    const idle = () => {
      clearTimeout(timer);
      controller?.abort();
      if (!completed) timer = setTimeout(run, 1500);
    };
    idle();
    window.addEventListener('keydown', idle, true);
    window.addEventListener('pointerdown', idle, true);
    return () => {
      clearTimeout(timer);
      controller?.abort();
      window.removeEventListener('keydown', idle, true);
      window.removeEventListener('pointerdown', idle, true);
    };
  }, [shown, targets, queryClient, itemOptions, show, server]);
}

/** Predict the next titles in a focused catalog, not their streams or every season. */
export function usePredictiveTitles(
  items: readonly BaseItemDto[], index: number, direction: -1 | 1, shown: boolean, count: number
) {
  const client = useQueryClient();
  const options = useItemOptions();
  const [enabled] = useSetting(settings.performance.focus);
  const [delay] = useSetting(settings.performance.delay);
  const [adaptive] = useSetting(settings.performance.adaptive);
  React.useEffect(() => {
    if (!tvPerformance() || !shown || !enabled || index < 0 || !count) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      for (const next of predictionIndices(index, items.length, direction, count)) {
        const plan = titleTarget(items[next]);
        if (!plan) continue;
        const query = options(plan.id);
        void background.enqueue(JSON.stringify(query.queryKey), 2, controller.signal,
          () => client.prefetchQuery(query));
      }
    // The current card gets first use of the queue, even on slower presets.
    }, Math.max(250, focusDwell(delay, 0, adaptive) + 50));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [items, index, direction, shown, enabled, count, client, options, delay, adaptive]);
}

export function useFocusedTitlePrefetch() {
  const client = useQueryClient();
  const { client: server, user } = useSession();
  const item = useItemOptions();
  const show = useShowOptions();
  const [enabled] = useSetting(settings.performance.focus);
  const [delay] = useSetting(settings.performance.delay);
  const [adaptive] = useSetting(settings.performance.adaptive);
  const lastFocus = React.useRef(-Infinity);
  const pending = React.useRef<{
    timer: ReturnType<typeof setTimeout>;
    controller: AbortController;
    owner: HTMLElement;
  } | null>(null);
  const cancel = React.useCallback((owner?: HTMLElement) => {
    const work = pending.current;
    if (!work || (owner && work.owner !== owner)) return;
    clearTimeout(work.timer);
    work.controller.abort();
    pending.current = null;
  }, []);
  React.useEffect(() => () => cancel(), [cancel, item, show, enabled, delay]);
  const focus = React.useCallback(
    (target: BaseItemDto, owner: HTMLElement) => {
      cancel();
      if (!tvPerformance() || !enabled || !target.Id) return;
      const plan = titleTarget(target);
      if (!plan) return;
      const { id } = plan;
      const now = performance.now();
      const dwell = focusDwell(delay, now - lastFocus.current, adaptive);
      lastFocus.current = now;
      const controller = new AbortController();
      const { signal } = controller;
      const timer = setTimeout(() => {
        if (
          signal.aborted ||
          !owner.isConnected ||
          owner.closest('[inert]') ||
          !owner.contains(document.activeElement)
        )
          return;
        const details = item(id);
        void background.enqueue(
          JSON.stringify(details.queryKey),
          0,
          signal,
          () => client.prefetchQuery(details)
        ).then(() => {
          if (signal.aborted || getLimits().artwork < 8) return;
          const info = client.getQueryData(details.queryKey);
          if (info) warmTitleArt(server, info, signal);
        });
        if (!plan.show) return;
        void warmShow(client, server, show, plan, 0, signal);
        const next = show.nextUp(id);
        void background.enqueue(JSON.stringify(next.queryKey), 1, signal, () =>
          client.prefetchQuery(next)
        );
      }, dwell);
      pending.current = { timer, controller, owner };
    },
    [cancel, client, delay, adaptive, enabled, item, show, server]
  );
  // A confirmed title link is a foreground request. A rapid Select need not
  // wait for dwell, navigation or an available speculative queue slot.
  const open = React.useCallback((target: BaseItemDto) => {
    if (!tvPerformance()) return;
    const plan = titleTarget(target);
    if (!plan) return;
    if (target.Id === plan.id && !lacksDetails(target))
      pickedCards.set(server, { user: user.Id, item: target, until: performance.now() + 1500 });
    void client.prefetchQuery(item(plan.id));
    if (!plan.show) return;
    void client.prefetchQuery(show.seasons(plan.id));
    if (plan.season) void client.prefetchQuery(show.episodes(plan.id, plan.season));
    void client.prefetchQuery(show.nextUp(plan.id));
  }, [client, item, server, show, user.Id]);
  return React.useMemo(() => ({ focus, cancel, open }), [focus, cancel, open]);
}

/** The active season remains foreground; the nearest siblings are speculative. */
export function useAdjacentSeasons(
  seriesId: string,
  seasons: BaseItemDto[],
  selected: string | undefined
) {
  const client = useQueryClient();
  const show = useShowOptions();
  const shown = usePageShown();
  const [count] = useSetting(settings.performance.adjacent);
  const limits = useLimits();
  const ids = adjacentIds(seasons, selected ?? '', limits.concurrency === 0 ? 0 : Math.min(count, limits.concurrency >= 4 ? 4 : 2)).join(',');
  React.useEffect(() => {
    if (!tvPerformance() || !shown || !ids) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      for (const id of ids.split(',')) {
        const options = show.episodes(seriesId, id);
        void background.enqueue(
          JSON.stringify(options.queryKey),
          3,
          controller.signal,
          () => client.prefetchQuery(options)
        );
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [client, show, seriesId, ids, shown]);
}

export function useSimilar(itemId: string, enabled: boolean, genres=false) {
  const { client, user } = useSession();
  return useQuery({
    queryKey: [...useKey(), 'similar', itemId, genres],
    meta: { cache: 'titles' },
    queryFn: ({signal}) =>
      client.get<BaseItemDtoQueryResult>(`/Items/${itemId}/Similar`, {
        userId: user.Id,
        Fields:genres?'Genres,ProviderIds':undefined,
        Limit: 20,
      }, signal),
    enabled,
    staleTime: 30 * 60_000,
  });
}

function useSkippedMarks() {
  const marked = useFeature('fillers');
  const [skipFillers] = useSetting(settings.next.skipFillers);
  const [skipRecaps] = useSetting(settings.next.skipRecaps);
  return { fillers: marked && skipFillers, recaps: marked && skipRecaps };
}

function isSkipped(
  episode: BaseItemDto,
  skip: { fillers: boolean; recaps: boolean }
): boolean {
  return episodeMarks(episode).some((m) =>
    m === 'filler' ? skip.fillers : skip.recaps
  );
}

/**
 * The episodes either side of this one, past the fillers and recaps the user
 * skips. A server that ignores `AdjacentTo` sends the whole show, so the
 * neighbours are found by position.
 */
export function useAdjacentEpisodes(item: BaseItemDto, enabled = true) {
  const { client, user } = useSession();
  const seriesId = item.Type === 'Episode' ? item.SeriesId : undefined;
  const skip = useSkippedMarks();
  const { fillers, recaps } = skip;
  const [unaired] = useSetting(settings.next.markUnaired);
  const { offsets } = useReleaseOffsets();
  const query = useQueryClient();
  return useQuery({
    queryKey: [
      ...useKey(),
      'adjacent-episodes',
      item.Id,
      fillers,
      recaps,
      unaired,
      ...releaseKey(offsets),
    ],
    meta: { cache: 'titles' },
    queryFn: async () => {
      const skipped = (e: BaseItemDto) =>
        e.Id !== item.Id && isSkipped(e, skip);
      const episodes = (query: Record<string, string>) =>
        client
          .get<BaseItemDtoQueryResult>(`/Shows/${seriesId}/Episodes`, {
            userId: user.Id,
            ...query,
          })
          .then((res) => res.Items ?? []);
      let items = await episodes({ AdjacentTo: item.Id! });
      // A run of skipped episodes needs the rest of the show.
      if (items.some(skipped) && seriesId) items = (await loadEpisodePages(client, seriesId, { userId: user.Id })).Items ?? [];
      const offset = seriesId && await offsetForSeries(client, user.Id!, seriesId, offsets, undefined, query);
      if (offset) items = items.map(e => adjustEpisode(e, offset.days));
      const at = items.findIndex((e) => e.Id === item.Id);
      const along = (step: 1 | -1) => {
        for (
          let i = at + step;
          at >= 0 && i >= 0 && i < items.length;
          i += step
        ) {
          if (!pickable(items[i])) return null;
          if (!skipped(items[i])) return items[i];
        }
        return null;
      };
      return { previous: along(-1), next: along(1) };
    },
    enabled: enabled && !!seriesId,
    staleTime: offsets.length ? 0 : 10 * 60_000,
    refetchInterval: offsets.length ? 60_000 : false,
    refetchIntervalInBackground: false,
  });
}

const EPISODES_AFTER = 100;

export function useEpisodesAfter() {
  const { client, user } = useSession();
  const skip = useSkippedMarks();
  const { offsets } = useReleaseOffsets();
  const query = useQueryClient();
  return async (item: BaseItemDto): Promise<BaseItemDto[]> => {
    if (item.Type !== 'Episode' || !item.SeriesId) return [];
    // A long show's whole list stops short of its later episodes.
    const { Items = [] } = await client.get<BaseItemDtoQueryResult>(
      `/Shows/${item.SeriesId}/Episodes`,
      {
        userId: user.Id,
        StartItemId: item.Id!,
        Limit: String(EPISODES_AFTER + 1),
      }
    );
    const at = Items.findIndex((e) => e.Id === item.Id);
    if (at < 0) return [];
    const after: BaseItemDto[] = [];
    const offset = await offsetForSeries(client, user.Id!, item.SeriesId, offsets, undefined, query);
    for (const raw of Items.slice(at + 1)) {
      const episode = offset ? adjustEpisode(raw, offset.days) : raw;
      if (!pickable(episode)) break;
      if (!isSkipped(episode, skip)) after.push(episode);
    }
    return after;
  };
}
