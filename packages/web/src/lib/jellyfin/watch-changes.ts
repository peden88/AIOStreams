import type { BaseItemDto } from './types';

type Cached = { queryKey: readonly unknown[]; state: { data: unknown } };
type Change = { ItemId?: string | null; Played?: boolean; IsFavorite?: boolean;
  PlaybackPositionTicks?: number; PlayCount?: number };
export type Changes = Map<string, Change>;

// A missing/ambiguous change must retain the conservative refresh.
export function addChanges(pending: Changes | null, data: unknown, userId?: string): Changes | null {
  const message = data as { UserId?: string; UserDataList?: Change[] };
  if (message?.UserId && message.UserId !== userId) return pending;
  if (!pending || !Array.isArray(message?.UserDataList) || !message.UserDataList.length) return null;
  for (const row of message.UserDataList) {
    if (typeof row?.ItemId !== 'string' || !row.ItemId) return null;
    pending.set(row.ItemId, row);
    if (pending.size > 128) return null;
  }
  return pending;
}

function* cards(data: unknown): Generator<BaseItemDto> {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) {
    for (const item of data) yield* cards(item);
    return;
  }
  const value = data as BaseItemDto & { Items?: unknown; pages?: unknown; episodes?: unknown; series?: unknown };
  if (value.Id) yield value;
  else {
    for (const list of [value.Items, value.pages, value.episodes, value.series]) {
      if (list) yield* cards(list);
    }
  }
}

const fixed = new Set(['head', 'home-first', 'search', 'person-items', 'similar']);
const single = new Set(['item', 'release-parent', 'release-schedule', 'episodes', 'seasons', 'adjacent-episodes']);

export function watchPlan(cache: Cached[], changes: Changes, parents: string[] = []) {
  const ids = new Set([...changes.keys(), ...parents]);
  const known = new Set<string>();
  for (const query of cache) {
    for (const card of cards(query.state.data)) {
      if (card.Id && changes.has(card.Id)) {
        known.add(card.Id);
        if (card.SeriesId) ids.add(card.SeriesId);
        if (card.SeasonId) ids.add(card.SeasonId);
      }
    }
  }
  // An unseen episode may affect any parent. Do not guess which show owns it.
  if (!parents.length && known.size !== changes.size) return undefined;
  return (query: Cached) => {
    const [, , , kind, id, filter] = query.queryKey;
    if (kind === 'views' || kind === 'genres' || kind === 'search-suggestions') return false;
    if (single.has(String(kind)) || (kind === 'next-up' && id && id !== 'release-offsets')) {
      if (ids.has(String(id))) return true;
      if (kind !== 'adjacent-episodes') return false;
    }
    // A filtered or personal collection can gain an item it didn't have.
    if (fixed.has(String(kind)) || (kind === 'items' && id && !filter)) {
      if (!query.state.data) return true;
      for (const card of cards(query.state.data)) {
        if ((card.Id && ids.has(card.Id)) || (card.SeriesId && ids.has(card.SeriesId))) return true;
      }
      return false;
    }
    return true;
  };
}
