import { useHiddenTitles } from './use-hidden-titles';
import { isHiddenTitle } from './hidden-titles';
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useReleaseOffsets, releaseKey, loadReleaseSchedules, releaseParents } from './use-release-offsets';
import { reconcileReleaseCalendar } from './release-offsets';
import { useSession } from './session';
import { useServerInfo } from './server-info';
import { mergeRows, useKey, useNextUp, useResume } from './queries';
import type { BaseItemDto, BaseItemDtoQueryResult } from './types';
import type { JellyfinClient } from './client';
import { settings, useSetting } from '@/lib/settings';
import { usePageShown } from '@/lib/page-shown';
import {
  CALENDAR_PAGE, calendarPageOffsets, capPremieres, deduplicateContinueItems,
  premierePlacement, recentPremieres, retainedRows, selectPremieres, nextUpDropSeriesId, premiereEpisodeCount,
  withoutPromotedPremieres,
  type ActivePremierePlacement, type PremiereOptions,
} from './continue-watching';

const EMPTY: BaseItemDto[] = [];
const DAY_MS = 86_400_000;
interface ContinueRow { item: BaseItemDto; row: 'resume' | 'next-up' | 'premieres'; premiere: boolean; dropSeriesId?: string }

export function usePremierePreferences() {
  const [legacy] = useSetting(settings.interface.continuePremieres);
  const [placement] = useSetting(settings.interface.premierePlacement);
  const [days] = useSetting(settings.interface.premiereWindow);
  const [types] = useSetting(settings.interface.premiereTypes);
  const [limit] = useSetting(settings.interface.premiereLimit);
  const [upcoming] = useSetting(settings.interface.premiereUpcoming);
  return { placement: premierePlacement(placement, legacy), options: { days, types, limit, upcoming } };
}

/** Read a bounded number of pages of the existing calendar API. The AIO
 * endpoint sorts ascending; when reading aired dates pick its newest pages. */
async function calendarRange(
  client: JellyfinClient, userId: string | undefined | null, from: number, to: number,
  newest: boolean, stock: boolean, signal: AbortSignal,
): Promise<BaseItemDto[]> {
  const page = (start: number) => client.get<BaseItemDtoQueryResult>('/Items', {
    userId, IncludeItemTypes: 'Episode', Fields: 'ProviderIds', Recursive: true,
    MinPremiereDate: new Date(from).toISOString(), MaxPremiereDate: new Date(to).toISOString(),
    SortBy: 'PremiereDate', SortOrder: newest ? 'Descending' : 'Ascending',
    Limit: CALENDAR_PAGE, StartIndex: start,
  }, signal);
  const first = await page(0);
  const items = [...(first.Items ?? EMPTY)];
  if (items.length < CALENDAR_PAGE) return items;
  const total = first.TotalRecordCount;
  const offsets = calendarPageOffsets(total && total >= items.length ? total : 4 * CALENDAR_PAGE, newest && !stock && !!total);
  for (const start of offsets) {
    if (signal.aborted) break;
    const result = await page(start);
    const found = result.Items ?? EMPTY;
    items.push(...found);
    // Last page of the reverse scan can be short; continue towards the past.
    if (found.length < CALENDAR_PAGE && !(newest && !stock && total)) break;
  }
  return items;
}

export function useContinueWatching(
  resume: ReturnType<typeof useResume>,
  nextUp: ReturnType<typeof useNextUp>,
  mergeNextUp: boolean,
  placement: ActivePremierePlacement,
  options: PremiereOptions,
) {
  const { client, user } = useSession();
  const key = useKey();
  const query = useQueryClient();
  const { offsets } = useReleaseOffsets();
  const { hidden } = useHiddenTitles();
  const { stock } = useServerInfo();
  const shown = usePageShown();
  const { days, types, limit, upcoming } = options;
  const showPremieres = placement !== 'off';
  const scope = JSON.stringify([...key, mergeNextUp, placement, days, types, limit, upcoming, ...releaseKey(offsets), hidden.map(i => i.Id)]);
  const resumed = resume.data?.Items ?? EMPTY;
  const rawNext = nextUp.data?.Items ?? EMPTY;
  const next = mergeNextUp || showPremieres ? rawNext : EMPTY;
  const premieres = useQuery({
    queryKey: [...key, 'continue-premieres', days, types, limit, upcoming, stock, ...releaseKey(offsets)],
    enabled: showPremieres,
    staleTime: 5 * 60_000,
    // Air dates can pass while Home is left open. No interval on a hidden page.
    refetchInterval: shown ? (offsets.length ? 60_000 : 15 * 60_000) : false,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const now = Date.now();
      const [aired, future] = await Promise.all([
        calendarRange(client, user.Id, now - days * DAY_MS, now, true, stock, signal),
        upcoming ? calendarRange(client, user.Id, now + 1, now + days * DAY_MS, false, stock, signal) : EMPTY,
      ]);
      const raw = [...aired, ...future].filter(item => item.Type === 'Episode' && (item.IndexNumber ?? 0) > 0 && (item.ParentIndexNumber ?? 0) > 0);
      const schedules = await loadReleaseSchedules(query, client, user.Id!, offsets);
      const parents = await releaseParents(client, user.Id!, raw.filter(item => item.IndexNumber === 1), schedules, signal);
      const items = schedules.length ? reconcileReleaseCalendar(raw, schedules, parents, now - days * DAY_MS, now + (upcoming ? days * DAY_MS : 0)) : raw;
      return capPremieres(recentPremieres(items, now, { days, types, limit, upcoming }), limit * 3, now)
        .map(item => {
          const count = premiereEpisodeCount(item, items, now);
          return count > 1 ? { ...item, aiostreams: { ...(item as BaseItemDto & { aiostreams?: object }).aiostreams, premiereEpisodeCount: count } } as BaseItemDto : item;
        });
    },
  });
  const candidates = showPremieres ? premieres.data ?? EMPTY : EMPTY;
  // Up to 144 premiere candidates plus 48 resume/next-up titles. Each batch
  // respects even a server with the minimum 100-item browse limit.
  const ids = React.useMemo(() => [...new Set(
    [...resumed, ...next, ...candidates].flatMap(item => item.Type === 'Episode' && item.SeriesId ? [item.SeriesId] : [])
  )].slice(0, 200).sort(), [resumed, next, candidates]);
  const parents = useQuery<BaseItemDtoQueryResult>({
    queryKey: [...key, 'continue-series', ids],
    enabled: ids.length > 1 || (ids.length > 0 && candidates.length > 0),
    staleTime: 5 * 60_000,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === client.base && previousQuery?.queryKey[2] === user.Id
        ? previous : undefined,
    queryFn: async ({ signal }) => {
      const items: BaseItemDto[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const result = await client.get<BaseItemDtoQueryResult>('/Items', {
          userId: user.Id, Ids: batch.join(','), Fields: 'ProviderIds,ChildCount', Limit: batch.length,
        }, signal);
        items.push(...(result.Items ?? EMPTY));
      }
      return { Items: items };
    },
  });
  const series = React.useMemo(() => new Map(
    (parents.data?.Items ?? EMPTY).flatMap(item => item.Id && item.Type === 'Series' ? [[item.Id, item] as const] : [])
  ), [parents.data]);
  const rows = React.useMemo<ContinueRow[]>(() => {
    const visible = (item: BaseItemDto) => !isHiddenTitle(item, hidden) &&
      !(item.SeriesId && series.has(item.SeriesId) && isHiddenTitle(series.get(item.SeriesId)!, hidden));
    const selected = showPremieres ? selectPremieres(candidates, resumed, series, stock, next, limit) : EMPTY;
    const remainingNext = showPremieres ? withoutPromotedPremieres(next, selected, series) : next;
    const current = mergeRows(deduplicateContinueItems([...resumed, ...(mergeNextUp ? remainingNext : EMPTY)], series), null);
    return [
      ...current.map((item): ContinueRow => ({ item, row: 'resume', premiere: false, dropSeriesId: nextUpDropSeriesId(item, next, series) })),
      ...(!mergeNextUp && showPremieres ? remainingNext.map((item): ContinueRow => ({ item, row: 'next-up', premiere: false, dropSeriesId: item.SeriesId ?? undefined })) : []),
      ...selected.map((item): ContinueRow => ({ item, row: placement === 'row' ? 'premieres' : 'resume', premiere: true, dropSeriesId: nextUpDropSeriesId(item, next, series) })),
    ].filter(row => visible(row.item));
  }, [resumed, next, candidates, mergeNextUp, series, stock, showPremieres, placement, limit, hidden]);

  const pending = resume.isFetching || ((mergeNextUp || showPremieres) && nextUp.isFetching) ||
    (showPremieres && premieres.isFetching) || parents.isFetching;
  const [previous, setPrevious] = React.useState<{ scope: string; rows: ContinueRow[] }>();
  // One snapshot for all three rows, so promotion never briefly duplicates a
  // title or drops a row while the calendar and watch-state queries refresh.
  if (!pending && (previous?.scope !== scope || previous.rows !== rows))
    setPrevious({ scope, rows });
  const retained = retainedRows(previous, scope, rows, pending);
  const result = React.useMemo(() => ({
    items: retained.filter(row => row.row === 'resume').map(row => row.item),
    premiereItems: retained.filter(row => row.row === 'premieres').map(row => row.item),
    selectedPremieres: retained.filter(row => row.premiere).map(row => row.item),
    nextItems: showPremieres && !mergeNextUp ? retained.filter(row => row.row === 'next-up').map(row => row.item) : rawNext.filter(item => !isHiddenTitle(item, hidden)),
    premiereIds: new Set(retained.filter(row => row.premiere).map(row => row.item.Id)),
    dropSeriesIds: new Map<string, string>([
      ...(!showPremieres && !mergeNextUp
        ? rawNext.flatMap(item => item.Id && item.SeriesId ? [[item.Id, item.SeriesId] as const] : [])
        : []),
      ...retained.flatMap(row => row.item.Id && row.dropSeriesId ? [[row.item.Id, row.dropSeriesId] as const] : []),
    ]),
  }), [retained, rawNext, showPremieres, mergeNextUp, hidden]);
  const premiereLoading = showPremieres && (premieres.isLoading || parents.isLoading || resume.isLoading || nextUp.isLoading);
  return {
    ...result, series,
    loading: !result.items.length && (resume.isLoading || (mergeNextUp && nextUp.isLoading) || (placement === 'continue' && premiereLoading)),
    premieresLoading: !result.premiereItems.length && premiereLoading,
    nextLoading: !result.nextItems.length && nextUp.isLoading,
  };
}
