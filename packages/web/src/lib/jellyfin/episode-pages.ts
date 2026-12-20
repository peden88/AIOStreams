import type { BaseItemDto, BaseItemDtoQueryResult } from './types';
import type { JellyfinClient, Query } from './client';

const PAGE_SIZE = 1000;

/** Use the raw page length for the cursor even when some episode IDs repeat. */
export async function collectEpisodePages(
  page: (start: number, limit: number) => Promise<BaseItemDtoQueryResult>,
  signal?: AbortSignal,
  limit = PAGE_SIZE
): Promise<BaseItemDtoQueryResult> {
  const items: BaseItemDto[] = [];
  const seen = new Set<string>();
  let start = 0;
  let last: BaseItemDtoQueryResult = {};
  while (!signal?.aborted) {
    last = await page(start, limit);
    const raw = last.Items ?? [];
    let added = 0;
    for (const item of raw) {
      if (!item.Id || seen.has(item.Id)) continue;
      seen.add(item.Id);
      items.push(item);
      added++;
    }
    start += raw.length;
    // Also stop on a server that ignores pagination.
    if (!raw.length || !added ||
      (last.TotalRecordCount != null ? start >= last.TotalRecordCount : raw.length < limit)) break;
  }
  signal?.throwIfAborted();
  return { ...last, Items: items, TotalRecordCount: items.length, StartIndex: 0 };
}

export function loadEpisodePages(client: JellyfinClient, seriesId: string,
  params: Query, signal?: AbortSignal) {
  return collectEpisodePages((start, limit) => client.get<BaseItemDtoQueryResult>(
    `/Shows/${seriesId}/Episodes`, { ...params, StartIndex: start, Limit: limit }, signal
  ), signal);
}
