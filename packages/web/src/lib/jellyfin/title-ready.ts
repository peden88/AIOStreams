import type { BaseItemDto } from './types';

/** The detail route for an episode belongs to its series. Never infer a
 * season from a display number or send a channel to the title endpoints. */
export function titleTarget(item: BaseItemDto) {
  if (!item.Id) return;
  if (item.Type === 'Episode' && item.SeriesId)
    return { id: item.SeriesId, show: true, season: item.SeasonId || undefined, episode: item.Id };
  if (item.Type === 'Series' || item.Type === 'Movie')
    return { id: item.Id, show: item.Type === 'Series', season: undefined, episode: undefined };
}

/** Use the same starting point as the episode row. Keep the total bounded,
 * including when the last episode of a very long season is selected. */
export function episodeWindow(items: BaseItemDto[], selected: string | undefined, fallback: (items: BaseItemDto[]) => number) {
  const count = 6;
  if (items.length <= count) return items;
  const index = selected ? items.findIndex(item => item.Id === selected) : -1;
  const start = Math.max(0, Math.min(index < 0 ? fallback(items) : index, items.length - count));
  return items.slice(start, start + count);
}

/** Start both queries when a route specifies a season. Otherwise only the
 * season list can tell us which episodes the page will show. */
export async function prepareSeason(
  explicit: string | undefined,
  list: () => Promise<string | undefined>,
  episodes: (id: string) => Promise<void>,
  signal: AbortSignal
) {
  if (signal.aborted) return;
  const opening = list();
  if (explicit) {
    await Promise.all([opening, episodes(explicit)]);
    return;
  }
  const id = await opening;
  if (id && !signal.aborted) await episodes(id);
}
