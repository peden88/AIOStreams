import type { BaseItemDto } from './types';

type Schedule = { series: BaseItemDto; episodes: BaseItemDto[] };
type Response = { schedules: (Schedule & { id: string })[] };

/** Batch only cache misses in this invocation. An old server after rollback,
 * a missing row or incomplete metadata falls through to normal Jellyfin. */
export function scheduleBatch(read: (ids: string[]) => Promise<Response>) {
  let waiting = new Map<string, (value?: Schedule) => void>();
  async function flush() {
    const batch = waiting;
    waiting = new Map();
    try {
      const { schedules } = await read([...batch.keys()]);
      for (const { id, series, episodes } of schedules) {
        if (!series?.Id || series.Type !== 'Series' || !Array.isArray(episodes) ||
          !episodes.length || !episodes.every(e => e?.Id)) continue;
        batch.get(id)?.({ series, episodes: episodes.map(e => ({
          ...e, Type: 'Episode', SeriesId: series.Id, SeriesName: series.Name,
          SeriesPrimaryImageTag: series.ImageTags?.Primary,
          ParentBackdropItemId: series.Id, ParentBackdropImageTags: series.BackdropImageTags,
          ParentLogoItemId: series.Id, ParentLogoImageTag: series.ImageTags?.Logo,
          ParentId: e.SeasonId,
        })) });
      }
    } catch { /* Fall back independently, including after an image swap. */ }
    finally { for (const resolve of batch.values()) resolve(); }
  }
  return (id: string) => new Promise<Schedule | undefined>(resolve => {
    if (!waiting.size) queueMicrotask(flush);
    const previous = waiting.get(id);
    waiting.set(id, value => { previous?.(value); resolve(value); });
  });
}
