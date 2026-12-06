import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from './session';
import { useServerInfo } from './server-info';
import { mergeRows, useKey, useNextUp, useResume } from './queries';
import type { BaseItemDto, BaseItemDtoQueryResult } from './types';
import {
  deduplicateContinueItems,
  PREMIERE_DAYS,
  recentPremieres,
  retainedRows,
  selectPremieres,
} from './continue-watching';

const EMPTY: BaseItemDto[] = [];
interface ContinueRow { item: BaseItemDto; premiere: boolean }

export function useContinueWatching(
  resume: ReturnType<typeof useResume>,
  nextUp: ReturnType<typeof useNextUp>,
  mergeNextUp: boolean,
  showPremieres: boolean
) {
  const { client, user } = useSession();
  const key = useKey();
  const { stock } = useServerInfo();
  const scope = JSON.stringify([...key, mergeNextUp, showPremieres]);
  const resumed = resume.data?.Items ?? EMPTY;
  const next = mergeNextUp || showPremieres ? nextUp.data?.Items ?? EMPTY : EMPTY;
  // The existing calendar endpoint already limits AIO results to followed
  // shows. No server upgrade or per-title episode requests are needed.
  const premieres = useQuery({
    queryKey: [...key, 'continue-premieres'],
    enabled: showPremieres,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const now = Date.now();
      const result = await client.get<BaseItemDtoQueryResult>('/Items', {
        userId: user.Id,
        IncludeItemTypes: 'Episode',
        Fields: 'ProviderIds',
        Recursive: true,
        MinPremiereDate: new Date(now - PREMIERE_DAYS * 86_400_000).toISOString(),
        MaxPremiereDate: new Date(now).toISOString(),
        SortBy: 'PremiereDate',
        SortOrder: 'Descending',
        Limit: 500,
      }, signal);
      return recentPremieres(result.Items ?? EMPTY, now).slice(0, 36);
    },
  });
  const candidates = showPremieres ? premieres.data ?? EMPTY : EMPTY;
  // One bounded metadata lookup, not one request per card. Episode provider
  // IDs are not series IDs: compare parent identities across namespaces.
  const ids = React.useMemo(() => [...new Set(
    [...resumed, ...next, ...candidates].flatMap((item) =>
      item.Type === 'Episode' && item.SeriesId ? [item.SeriesId] : []
    )
  )].sort().slice(0, 200), [resumed, next, candidates]);
  const parents = useQuery<BaseItemDtoQueryResult>({
    queryKey: [...key, 'continue-series', ids],
    enabled: ids.length > 1 || (ids.length > 0 && candidates.length > 0),
    staleTime: 5 * 60_000,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === client.base && previousQuery?.queryKey[2] === user.Id
        ? previous : undefined,
    queryFn: ({ signal }) => client.get<BaseItemDtoQueryResult>('/Items', {
      userId: user.Id,
      Ids: ids.join(','),
      Fields: 'ProviderIds,ChildCount',
      Limit: ids.length,
    }, signal),
  });
  const series = React.useMemo(() => new Map(
    (parents.data?.Items ?? EMPTY).flatMap((item) => item.Id && item.Type === 'Series'
      ? [[item.Id, item] as const] : [])
  ), [parents.data]);
  const rows = React.useMemo(() => {
    const all = deduplicateContinueItems([...resumed, ...next], series);
    const current = mergeRows(deduplicateContinueItems(
      [...resumed, ...(mergeNextUp ? next : EMPTY)], series
    ), null);
    return [
      ...current.map((item) => ({ item, premiere: false })),
      ...selectPremieres(candidates, all, series, stock).map((item) => ({ item, premiere: true })),
    ];
  }, [resumed, next, candidates, mergeNextUp, series, stock]);

  const pending = resume.isFetching || ((mergeNextUp || showPremieres) && nextUp.isFetching) ||
    (showPremieres && premieres.isFetching) || parents.isFetching;
  const [previous, setPrevious] = React.useState<{ scope: string; rows: ContinueRow[] }>();
  // Save only settled snapshots; never carry one across users or options.
  if (!pending && (previous?.scope !== scope || previous.rows !== rows))
    setPrevious({ scope, rows });
  const retained = retainedRows(previous, scope, rows, pending);
  const items = React.useMemo(() => retained.map((row) => row.item), [retained]);
  const premiereIds = React.useMemo(() => new Set(
    retained.filter((row) => row.premiere).map((row) => row.item.Id)
  ), [retained]);
  return {
    items,
    loading: !items.length && (resume.isLoading || (mergeNextUp && nextUp.isLoading) ||
      (showPremieres && (premieres.isLoading || parents.isLoading))),
    premiereIds,
  };
}
