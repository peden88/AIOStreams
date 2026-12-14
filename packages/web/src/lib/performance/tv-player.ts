import type { BaseItemDto } from '../jellyfin/types';
import { deduplicateContinueItems, futurePremiere } from '../jellyfin/continue-watching.ts';
import { isHiddenTitle } from '../jellyfin/hidden-titles.ts';

export function launcherItems(items: BaseItemDto[], hidden: readonly BaseItemDto[], now: number) {
  const visible = items.filter(item => item.Id &&
    (item.Type === 'Movie' || item.Type === 'Episode') &&
    item.LocationType !== 'Virtual' && !futurePremiere(item, now) &&
    !isHiddenTitle(item,hidden));
  return deduplicateContinueItems(visible,new Map());
}

export function trackDetail(label: string, detail?: string) {
  const seen = new Set([label.trim().toLowerCase()]);
  return detail?.split(/\s+·\s+/).map(s => s.trim()).filter(part => {
    const id = part.toLowerCase();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).join(' · ');
}

export function fitId(item: BaseItemDto) {
  if (item.Type === 'Episode' && item.SeriesId) return 'series:' + item.SeriesId;
  if (item.Type === 'Movie' && item.Id) return 'movie:' + item.Id;
}
