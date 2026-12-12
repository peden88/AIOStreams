import type { BaseItemDto } from '../jellyfin/types';
import { sameProviders } from '../jellyfin/continue-watching.ts';
import { isHiddenTitle, hiddenIdentity } from '../jellyfin/hidden-titles.ts';

export const SMART_LIMITS = [10, 20, 30, 50] as const;
export const SMART_FILTERS = ['all', 'unwatched', 'released', 'upcoming'] as const;
export const SMART_SORTS = ['source', 'release', 'added', 'name', 'rating'] as const;
export const MAX_SMART_ROWS = 6;
export const SMART_SAMPLE_LIMIT = 50;
export type SmartRow = {
  id: string; name: string; source: string;
  filter: typeof SMART_FILTERS[number]; sort: typeof SMART_SORTS[number];
  limit: typeof SMART_LIMITS[number]; enabled: boolean; placement: 'before' | 'after';
};
export function parseSmartRows(value: unknown): SmartRow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: SmartRow[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(raw.id) || seen.has(raw.id) ||
      typeof raw.name !== 'string' || !raw.name.trim() ||
      typeof raw.source !== 'string' || !(raw.source === 'favourites' || raw.source === 'pinned' || raw.source === 'followed' ||
      /^status:(planned|watching|completed|on-hold|dropped)$/.test(raw.source) ||
      /^(view|collection|list):.{1,250}$/.test(raw.source))) continue;
    seen.add(raw.id);
    out.push({ id: raw.id, name: raw.name.trim().slice(0, 80), source: raw.source,
      filter: SMART_FILTERS.includes(raw.filter) ? raw.filter : 'all',
      sort: SMART_SORTS.includes(raw.sort) ? raw.sort : 'source',
      limit: SMART_LIMITS.includes(raw.limit) ? raw.limit : 20,
      enabled: raw.enabled !== false, placement: raw.placement === 'before' ? 'before' : 'after' });
    if (out.length >= MAX_SMART_ROWS) break;
  }
  return out;
}
const date = (value?: string | null) => {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : undefined;
};
const movieOrSeries = (item: BaseItemDto) => !!item.Id && (item.Type === 'Movie' || item.Type === 'Series');
const same = (a: BaseItemDto, b: BaseItemDto) => a.Type === b.Type &&
  (a.Id === b.Id || sameProviders(a, b));
export function smartRowItems(items: readonly BaseItemDto[], row: SmartRow, hidden: readonly BaseItemDto[], now: number) {
  const out: BaseItemDto[] = [];
  for (const item of items) {
    if (!movieOrSeries(item) || isHiddenTitle(item, hidden) || out.some(other => same(other, item))) continue;
    const release = date(item.PremiereDate);
    if (row.filter === 'unwatched' && item.UserData?.Played !== false) continue;
    if (row.filter === 'released' && (release === undefined || release > now || item.LocationType === 'Virtual')) continue;
    if (row.filter === 'upcoming' && (release === undefined || release <= now)) continue;
    out.push(item);
  }
  const number = (n?: number | null) => typeof n === 'number' && Number.isFinite(n) ? n : -Infinity;
  if (row.sort === 'release') out.sort((a,b) => number(date(b.PremiereDate)) - number(date(a.PremiereDate)));
  if (row.sort === 'added') out.sort((a,b) => number(date(b.DateCreated)) - number(date(a.DateCreated)));
  if (row.sort === 'rating') out.sort((a,b) => number(b.CommunityRating) - number(a.CommunityRating));
  if (row.sort === 'name') out.sort((a,b) => (a.SortName ?? a.Name ?? '').localeCompare(b.SortName ?? b.Name ?? ''));
  return out.slice(0, row.limit);
}
export function recommendationSeeds(history: readonly BaseItemDto[], hidden: readonly BaseItemDto[]) {
  const seeds: BaseItemDto[] = [];
  for (const item of history) {
    const title = hiddenIdentity(item);
    if (!title || isHiddenTitle(title, hidden) || seeds.some(other => same(other, title))) continue;
    seeds.push(title);
    if (seeds.length === 2) break;
  }
  return seeds;
}
export function recommendationItems(lists: readonly (readonly BaseItemDto[])[], known: readonly BaseItemDto[], hidden: readonly BaseItemDto[], now: number) {
  const out: BaseItemDto[] = [];
  const exclude = known.flatMap(item => hiddenIdentity(item) ?? []);
  for (let i = 0; i < Math.max(0, ...lists.map(list => list.length)); i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item || !movieOrSeries(item) || item.UserData?.Played === true ||
        (item.UserData?.PlaybackPositionTicks ?? 0) > 0 || isHiddenTitle(item, hidden) ||
        item.LocationType === 'Virtual' || (date(item.PremiereDate) ?? 0) > now ||
        exclude.some(other => same(other, item)) || out.some(other => same(other, item))) continue;
      out.push(item);
      if (out.length === 20) return out;
    }
  }
  return out;
}

/** Explicit feedback takes precedence; then diversify by title type instead of
 * picking two episodes from the same recent binge. The request budget stays at two. */
export function diverseRecommendationSeeds(preferred: readonly BaseItemDto[], history: readonly BaseItemDto[], hidden: readonly BaseItemDto[]) {
  const explicit = recommendationSeeds(preferred, hidden);
  const candidates = recommendationSeeds([...history], hidden);
  const all: BaseItemDto[] = [];
  for (const raw of history.slice(0, 200)) {
    const title = hiddenIdentity(raw);
    if (title && !isHiddenTitle(title, hidden) && !all.some(other => same(other, title))) all.push(title);
  }
  const seeds = [...explicit];
  if (!seeds.length && candidates[0]) seeds.push(candidates[0]);
  if (seeds.length < 2) {
    const eligible = all.filter(title => !seeds.some(other => same(other, title)));
    const next = eligible.find(title => title.Type !== seeds[0]?.Type) ?? eligible[0];
    if (next) seeds.push(next);
  }
  return seeds;
}
