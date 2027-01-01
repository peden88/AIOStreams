import { useQueries, useQuery } from '@tanstack/react-query';
import { airTime } from '@/lib/format';
import { settings, useSetting } from '@/lib/settings';
import { liveChartTime, loadLiveChart } from './livechart';
import { currentHost } from '@/lib/hosts';
import { usePageShown } from '@/lib/page-shown';
import { animeSeasonId, loadAirtimes, matchedAirtime } from './anime-airtimes';
import { isAnime } from './anime';
import { useShowOptions } from './queries';
import type { BaseItemDto } from './types';

const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/** Supplement display dates only. Playback and release offsets stay server-driven. */
export function useAnimeAirtimes(items: readonly BaseItemDto[], parents?: ReadonlyMap<string, BaseItemDto>) {
  const [liveChart] = useSetting(settings.interface.liveChartFallback);
  const shown = usePageShown();
  const options = useShowOptions();
  const now = Date.now();
  const day = Math.floor(now / 86400000);
  const candidates = shown && currentHost().name === 'android-app' ? items.filter(item =>
    item.Type === 'Episode' && item.SeriesId && item.SeasonId &&
    Math.floor(Date.parse(item.PremiereDate ?? '') / 86400000) >= day &&
    (isAnime(item) || isAnime(parents?.get(item.SeriesId)))
  ) : [];
  const series = [...new Set(candidates.map(item => item.SeriesId!))];
  const queries = useQueries({ queries: series.map(id => options.seasons(id)) });
  const seasons = new Map(queries.flatMap(q => (q.data?.Items ?? []).map(s => [s.Id, s] as const)));
  const entries = candidates.flatMap(item => {
    const id = animeSeasonId(item, seasons.get(item.SeasonId!));
    return id ? [{ id, item }] : [];
  });
  const ids = unique(entries.map(e => e.id));
  const numbers = unique(entries.map(e => e.item.IndexNumber!));
  const end = entries.reduce((max, { item }) => Math.max(max,
    (Math.floor(Date.parse(item.PremiereDate!) / 86400000) + 1) * 86400), 0);
  const start = day * 86400 - 1;
  const schedule = useQuery({
    queryKey: ['anilist-airtimes', ids, numbers, start, end],
    enabled: ids.length > 0 && queries.every(q => !q.isPending),
    staleTime: 15 * 60_000, retry: false,
    refetchInterval: shown && ids.length ? 15 * 60_000 : false,
    queryFn: ({ signal }) => loadAirtimes(ids, numbers, start, end, signal),
  });
  const matches = new Map<string, number>();
  for (const { item } of entries) {
    const time = matchedAirtime(item, seasons.get(item.SeasonId!), schedule.data ?? [], now);
    if (item.Id && time) matches.set(item.Id, time);
  }
  const missing = liveChart ? candidates.flatMap(item => {
    if (!item.Id || matches.has(item.Id) || !item.PremiereDate || airTime(item.PremiereDate)) return [];
    const season = seasons.get(item.SeasonId!);
    if (!season?.ProviderIds?.MyAnimeList && !season?.ProviderIds?.AniList) return [];
    if (animeSeasonId(item, season) && schedule.isPending) return [];
    const term = (item.SeriesName || parents?.get(item.SeriesId!)?.Name)?.trim();
    return term ? [{ item, season, term }] : [];
  }) : [];
  const terms = [...new Set(missing.map(entry => entry.term))];
  const fallback = useQueries({ queries: terms.map(term => ({
    queryKey: ['livechart-release-schedules', term],
    queryFn: ({ signal }: { signal: AbortSignal }) => loadLiveChart(term, signal),
    staleTime: 30 * 60_000, refetchInterval: 30 * 60_000, retry: false as const,
  })) });
  const byTitle = new Map(terms.map((term, i) => [term, fallback[i].data ?? []]));
  for (const { item, season, term } of missing) {
    const time = liveChartTime(item, season, byTitle.get(term) ?? [], now);
    if (time) matches.set(item.Id!, time);
  }
  return matches;
}
