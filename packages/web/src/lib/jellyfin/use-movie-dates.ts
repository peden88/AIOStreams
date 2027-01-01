import React from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '@lingui/core/macro';
import { currentHost } from '@/lib/hosts';
import { ask } from '@/lib/hosts/shell/bridge';
import { usePageShown } from '@/lib/page-shown';
import { usePlayback } from '@/lib/playback/session';
import { smartRequestGate } from '@/lib/performance/smart-request-gate';
import { storage } from '@/lib/storage';
import { settings, useSetting } from '@/lib/settings';
import { useSession } from './session';
import { hiddenProfileKey, isHiddenTitle } from './hidden-titles';
import type { BaseItemDto, BaseItemDtoQueryResult } from './types';
import {
  classify,
  DAY,
  movieId,
  offsetsFrom,
  type Dates,
  type Kind,
} from './movie-dates';

export const supportsDates = () => currentHost().name === 'android-app';
export function releaseLabel(kind: Kind) {
  switch (kind) {
    case 'digital':
      return t`Digital`;
    case 'cinema':
      return t`Cinema`;
    case 'physical':
      return t`Disc`;
    case 'tv':
      return t`TV`;
  }
}
let serial = 0;
function request(action: string, args: Record<string, string> = {}) {
  const id = String(++serial);
  return ask(
    { type: 'movie-dates', request: id, action, ...args },
    'movie-dates-result',
    { timeoutMs: 19_000, matches: (m) => m.request === id }
  );
}
const statusKey = ['movie-dates-status'] as const;
export function useMovieCredential() {
  const cache = useQueryClient();
  const status = useQuery({
    queryKey: statusKey,
    enabled: supportsDates(),
    staleTime: Infinity,
    retry: false,
    queryFn: async () => (await request('status')).configured,
  });
  async function update(value: string | null) {
    const result = await (value === null
      ? request('clear')
      : request('save', { credential: value.trim() }));
    if (result.status === 200) {
      cache.setQueryData(statusKey, result.configured);
      void cache.cancelQueries({ queryKey: ['movie-release'] }).then(() => {
        if (result.configured)
          void cache.invalidateQueries({ queryKey: ['movie-release'] });
      });
    }
    return result.status;
  }
  return { configured: status.data === true, update };
}

const gate = smartRequestGate(2);
type CacheEntry = { rows: string[]; time: number };
const cacheName = 'tmdb:release-days:v1';
let local: Record<string, CacheEntry> | undefined;
function saved() {
  return (local ??= storage.get<Record<string, CacheEntry>>(cacheName) ?? {});
}
async function readDates(id: string, signal: AbortSignal) {
  const last = saved()[id];
  if (last && Array.isArray(last.rows) && Date.now() - last.time < DAY)
    return last.rows;
  return gate(signal, async () => {
    const result = await request('lookup', { id });
    if (!result.dates || result.status !== 200) {
      if (last && Array.isArray(last.rows) && Date.now() - last.time < 7 * DAY)
        return last.rows;
      throw new Error('TMDB ' + result.status);
    }
    const entries = Object.entries(saved())
      .filter(([key]) => key !== id)
      .sort((a, b) => b[1].time - a[1].time)
      .slice(0, 399);
    local = {
      ...Object.fromEntries(entries),
      [id]: { rows: result.dates, time: Date.now() },
    };
    storage.set(cacheName, local);
    return result.dates;
  });
}

export function useMovieDates(
  items: BaseItemDto[],
  enabled = true,
  includeFavourites = true
) {
  const { client, user } = useSession();
  const shown = usePageShown();
  const playing = usePlayback();
  const { configured } = useMovieCredential();
  const prefs = settings.interface;
  const [tracking] = useSetting(prefs.movieDatesEnabled);
  const [region] = useSetting(prefs.movieDatesRegion);
  const [preferred] = useSetting(prefs.movieDatesPreferred);
  const [discs] = useSetting(prefs.movieDatesDisc);
  const [tv] = useSetting(prefs.movieDatesTv);
  const [hide] = useSetting(prefs.movieDatesHide);
  const [raw, setRaw] = useSetting(prefs.movieDatesOffsets);
  const offsets = React.useMemo(() => offsetsFrom(raw), [raw]);
  const active = configured && tracking && enabled;
  const run = active && shown && !playing;
  const fav = useQuery({
    queryKey: [
      'jf',
      client.base,
      user.Id,
      'items',
      '',
      'favorite',
      'Movie',
      'movie-dates-favourites',
    ],
    enabled: run && includeFavourites,
    retry: 1,
    staleTime: 60_000,
    refetchInterval: run && includeFavourites ? 300_000 : false,
    queryFn: async ({ signal }) => {
      const movies: BaseItemDto[] = [];
      for (let start = 0; start < 150; start += 50) {
        const page = await client.get<BaseItemDtoQueryResult>(
          '/Items',
          {
            userId: user.Id,
            Filters: 'IsFavorite',
            IncludeItemTypes: 'Movie',
            Recursive: true,
            Fields: 'ProviderIds,Genres,Tags',
            SortBy: 'PremiereDate',
            SortOrder: 'Descending',
            StartIndex: start,
            Limit: 50,
            EnableTotalRecordCount: true,
          },
          signal
        );
        movies.push(
          ...(page.Items ?? []).filter(
            (item) => item.Type === 'Movie' && !!item.Id
          )
        );
        if (
          (page.Items?.length ?? 0) < 50 ||
          start + 50 >= (page.TotalRecordCount ?? Infinity)
        )
          break;
      }
      return movies;
    },
  });
  const hidden = active
    ? storage.get<BaseItemDto[]>(hiddenProfileKey(client.base, user.Id!))
    : null;
  const favourites =
    active && includeFavourites
      ? (fav.data ?? []).filter(
          (item) =>
            !item.UserData?.Played &&
            item.UserData?.IsFavorite !== false &&
            !(Array.isArray(hidden) && isHiddenTitle(item, hidden))
        )
      : [];
  const ids = active
    ? [
        ...new Set(
          [...items, ...favourites]
            .map(movieId)
            .filter((id): id is string => !!id)
        ),
      ].slice(0, 200)
    : [];
  const answers = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['movie-release', id],
      enabled: run,
      retry: false,
      staleTime: 30 * 60_000,
      refetchInterval: run ? 60 * 60_000 : (false as const),
      queryFn: ({ signal }: { signal: AbortSignal }) => readDates(id, signal),
    })),
  });
  const table = new Map<string, Dates>();
  answers.forEach((answer, index) => {
    if (Array.isArray(answer.data))
      table.set(ids[index], classify(answer.data, region));
  });
  function setOffset(id: string, days: number) {
    const next = { ...offsets };
    delete next[id];
    if (days) next[id] = days;
    setRaw(JSON.stringify(offsetsFrom(JSON.stringify(next))));
  }
  return {
    active,
    favourites,
    table,
    policy: { region, preferred, discs, tv, hide, offsets },
    setOffset,
    failed: answers.some((a) => a.isError),
    profile: JSON.stringify([client.base, user.Id]),
  };
}
