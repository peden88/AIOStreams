import React from 'react';
import { loadEpisodePages } from './episode-pages';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSession } from './session';
import { storage } from '@/lib/storage';
import { createLive, useLive, type LiveWriter } from '@/lib/live-value';
import type { JellyfinClient } from './client';
import type { BaseItemDto, BaseItemDtoQueryResult } from './types';
import { findOffset, sameReleaseSeries, validOffset, seriesOf, releaseProfileKey, readReleaseOffsets, updateReleaseOffsets, type ReleaseOffset, type ReleaseSchedule } from './release-offsets';

const stores = new Map<string, LiveWriter<ReleaseOffset[]>>();

function forProfile(base: string, user: string) {
  const key = releaseProfileKey(base, user);
  let live = stores.get(key);
  if (!live) {
    const saved = readReleaseOffsets(storage.get<unknown>(key));
    live = createLive(saved);
    stores.set(key, live);
  }
  const saved = readReleaseOffsets(storage.get<unknown>(key));
  if (JSON.stringify(saved) !== JSON.stringify(live.get())) live.set(saved);
  return { key, live };
}

export function useReleaseOffsets() {
  const { client, user } = useSession();
  const query = useQueryClient();
  const profile = React.useMemo(() => forProfile(client.base, user.Id!), [client.base, user.Id]);
  const offsets = useLive(profile.live);
  React.useEffect(() => {
    const receive = (event: Event) => {
      if ((event as CustomEvent).detail !== profile.key) return;
      profile.live.set(readReleaseOffsets(storage.get<unknown>(profile.key)));
      void query.invalidateQueries({ queryKey: ['jf', client.base, user.Id] });
    };
    window.addEventListener('aiostreams-app-sync-profile-data', receive);
    return () => window.removeEventListener('aiostreams-app-sync-profile-data', receive);
  }, [profile, query, client.base, user.Id]);
  const set = React.useCallback((series: BaseItemDto, days: number) => {
    if (!series.Id || series.Type !== 'Series' || !validOffset(days)) return;
    const next = updateReleaseOffsets(profile.live.get(), series, days);
    storage.set(profile.key, next);
    profile.live.set(next);
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
    // Existing adjacent-episode and title queries may have cached selections.
    void query.invalidateQueries({ queryKey: ['jf', client.base, user.Id] });
  }, [profile, query, client.base, user.Id]);
  return { offsets, set };
}

export function releaseKey(offsets: readonly ReleaseOffset[]) {
  return offsets.length ? ['release-offsets', offsets.map(o => [o.series.Id, o.days])] : [];
}

export function loadReleaseSeries(client: JellyfinClient, userId: string, id: string, signal?: AbortSignal) {
  return client.get<BaseItemDtoQueryResult>('/Items', { userId, Ids: id, Fields: 'ProviderIds' }, signal)
    .then(r => r.Items?.find(i => i.Type === 'Series'));
}

/** AIO's default episode page stops at 1,000. Long-running series still
 * need the final watched anchor and their current episode, not just season one. */
export async function loadReleaseEpisodes(client: JellyfinClient, userId: string, id: string, signal?: AbortSignal) {
  const result = await loadEpisodePages(client, id, { userId, Fields: 'ProviderIds' }, signal);
  return result.Items ?? [];
}

/** Shared, short-lived raw watch-state queries: all shelves reuse them. */
export async function loadReleaseSchedules(
  query: QueryClient, client: JellyfinClient, userId: string, offsets: readonly ReleaseOffset[], dedupe = true,
): Promise<ReleaseSchedule[]> {
  const schedules: ReleaseSchedule[] = [];
  const queue = [...offsets];
  const worker = async () => {
    for (let offset = queue.shift(); offset; offset = queue.shift()) {
      const current = offset;
      try {
        const loaded = await query.fetchQuery({
          queryKey: ['jf', client.base, userId, 'release-schedule', current.series.Id],
          staleTime: 60_000,
          queryFn: async ({ signal }) => {
            const [series, episodes] = await Promise.all([
              loadReleaseSeries(client, userId, current.series.Id!, signal),
              loadReleaseEpisodes(client, userId, current.series.Id!, signal),
            ]);
            if (!series) throw new Error('Series not found');
            return { series, episodes };
          },
        });
        schedules.push({ offset: current, ...loaded });
      } catch {
        // A failed per-title lookup must not suppress that title's server result.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
  // Concurrent requests finish out of order. Last explicitly set offset wins
  // if newly loaded provider IDs have since revealed two stored aliases.
  if (!dedupe) return schedules;
  return schedules.sort((a, b) => offsets.indexOf(b.offset) - offsets.indexOf(a.offset))
    .filter((s, i, all) => !all.slice(0, i).some(previous => sameReleaseSeries(previous.series, s.series)));

}

/** Identify possible aliases only for the actual results being reconciled. */
export async function releaseParents(
  client: JellyfinClient, userId: string, items: readonly BaseItemDto[], schedules: readonly ReleaseSchedule[], signal?: AbortSignal,
): Promise<Map<string, BaseItemDto>> {
  const parents = new Map(schedules.flatMap(s => [[s.series.Id!, s.series] as const, [s.offset.series.Id!, s.series] as const]));
  if (!schedules.length) return parents;
  const ids = [...new Set(items.flatMap(i => {
    const id = seriesOf(i);
    return id && !parents.has(id) ? [id] : [];
  }))];
  for (let start = 0; start < ids.length; start += 100) {
    try {
      const batch = ids.slice(start, start + 100);
      const r = await client.get<BaseItemDtoQueryResult>('/Items', { userId, Ids: batch.join(','), Fields: 'ProviderIds', Limit: batch.length }, signal);
      for (const item of r.Items ?? []) if (item.Id && item.Type === 'Series') parents.set(item.Id, item);
    } catch { /* Exact IDs still work when parent metadata is unavailable. */ }
  }
  return parents;
}

/** A title page opened under another identifier can reuse a verified parent match. */
export async function offsetForSeries(client: JellyfinClient, userId: string, id: string, offsets: readonly ReleaseOffset[], signal?: AbortSignal, query?: QueryClient) {
  if (!offsets.length) return undefined;
  const direct = findOffset(offsets, id);
  if (direct) return direct;
  try {
    const series = query
      ? await query.fetchQuery({
          queryKey: ['jf', client.base, userId, 'release-parent', id],
          staleTime: 5 * 60_000,
          queryFn: async ({ signal: inner }) => await loadReleaseSeries(client, userId, id, inner) ?? null,
        })
      : await loadReleaseSeries(client, userId, id, signal);
    return series ? findOffset(offsets, series) : undefined;
  } catch { return undefined; }
}
