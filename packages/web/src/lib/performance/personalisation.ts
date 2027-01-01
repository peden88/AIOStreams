import type { BaseItemDto } from '../jellyfin/types';
import { sameProviders } from '../jellyfin/continue-watching.ts';
import { isHiddenTitle, hiddenIdentity } from '../jellyfin/hidden-titles.ts';

export const SMART_LIMITS = [10, 20, 30, 50] as const;
export const SMART_FILTERS = ['all', 'unwatched', 'released', 'upcoming'] as const;
export const SMART_SORTS = ['source', 'release', 'soonest', 'added', 'name', 'rating', 'ready'] as const;
export const SMART_KINDS = ['all', 'Movie', 'Series', 'Episode'] as const;
export const SMART_WATCH = ['any', 'unwatched', 'watched', 'resume'] as const;
export const SMART_WINDOWS = ['any', 'today', 'last7', 'last30', 'next7', 'next30'] as const;
export const SMART_READY = [0, 1, 3, 5] as const;
export const SMART_RATINGS = [0, 6, 7, 8, 9] as const;
export const smartRowsKey = (base: string, user: string) =>
  'aiostreams-smart-rows:' + JSON.stringify([base, user]);
export const MAX_SMART_ROWS = 6;
export const SMART_SAMPLE_LIMIT = 50;
export const SMART_SAMPLE_PAGES = 2;
export type SmartRow = {
  id: string; name: string; source: string;
  filter: typeof SMART_FILTERS[number]; sort: typeof SMART_SORTS[number];
  limit: typeof SMART_LIMITS[number]; enabled: boolean; placement: 'before' | 'after';
  kind: typeof SMART_KINDS[number]; watch: typeof SMART_WATCH[number];
  window: typeof SMART_WINDOWS[number]; genre: string;
  minimumRating: typeof SMART_RATINGS[number]; minimumReady: typeof SMART_READY[number];
};
export function parseSmartRows(value: unknown): SmartRow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: SmartRow[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(raw.id) || seen.has(raw.id) ||
      typeof raw.name !== 'string' || !raw.name.replace(/[\x00-\x1f]/g, '').trim() ||
      typeof raw.source !== 'string' || /[\x00-\x1f]/.test(raw.source) || !(raw.source === 'favourites' || raw.source === 'pinned' || raw.source === 'followed' || raw.source === 'calendar' ||
      /^status:(planned|watching|completed|on-hold|dropped)$/.test(raw.source) ||
      /^(view|collection|list):.{1,250}$/.test(raw.source))) continue;
    seen.add(raw.id);
    out.push({ id: raw.id, name: raw.name.replace(/[\x00-\x1f]/g, '').trim().slice(0, 80), source: raw.source,
      filter: SMART_FILTERS.includes(raw.filter) ? raw.filter : 'all',
      sort: SMART_SORTS.includes(raw.sort) ? raw.sort : 'source',
      limit: SMART_LIMITS.includes(raw.limit) ? raw.limit : 20,
      enabled: raw.enabled !== false, placement: raw.placement === 'before' ? 'before' : 'after',
      kind: SMART_KINDS.includes(raw.kind) ? raw.kind : 'all',
      watch: SMART_WATCH.includes(raw.watch) ? raw.watch : 'any',
      window: SMART_WINDOWS.includes(raw.window) && (raw.source !== 'calendar' || raw.window !== 'any')
        ? raw.window : raw.source === 'calendar' ? 'today' : 'any',
      genre: typeof raw.genre === 'string' ? raw.genre.replace(/[\x00-\x1f]/g, '').trim().slice(0, 80) : '',
      minimumRating: SMART_RATINGS.includes(raw.minimumRating) ? raw.minimumRating : 0,
      minimumReady: raw.source === 'pinned' && SMART_READY.includes(raw.minimumReady) ? raw.minimumReady : 0,
    });
    if (out.length >= MAX_SMART_ROWS) break;
  }
  return out;
}
const date = (value?: string | null) => {
  const ms = Date.parse(value?.length === 10 ? value + 'T00:00:00' : value ?? '');
  return Number.isFinite(ms) ? ms : undefined;
};
const movieOrSeries = (item: BaseItemDto) => !!item.Id && (item.Type === 'Movie' || item.Type === 'Series');
const same = (a: BaseItemDto, b: BaseItemDto) => a.Type === b.Type &&
  (a.Id === b.Id || sameProviders(a, b));
export function smartDateRange(window: SmartRow['window'], now: number): [number, number] | undefined {
  if (window === 'any') return;
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const until = new Date(from);
  if (window === 'last7' || window === 'last30') {
    from.setDate(from.getDate() - (window === 'last7' ? 6 : 29));
    return [from.getTime(), now + 1];
  }
  until.setDate(until.getDate() + (window === 'next7' ? 7 : window === 'next30' ? 30 : 1));
  return [window.startsWith('next') ? now + 1 : from.getTime(), until.getTime()];
}

export function smartRowItems(items: readonly BaseItemDto[], row: SmartRow, hidden: readonly BaseItemDto[], now: number,
  ready: ReadonlyMap<string, number> = new Map()) {
  const out: BaseItemDto[] = [];
  const range = smartDateRange(row.window, now);
  const genre = row.genre.toLowerCase();
  for (const item of items) {
    const episode = item.Type === 'Episode' && !!item.SeriesId;
    if (!item.Id || (!movieOrSeries(item) && !episode) ||
      (row.kind !== 'all' && row.kind !== item.Type) || isHiddenTitle(item, hidden) ||
      out.some(other => episode ? other.Id === item.Id : same(other, item))) continue;
    const release = date(item.PremiereDate);
    const played = item.UserData?.Played;
    if ((row.filter === 'unwatched' || row.watch === 'unwatched') && played !== false) continue;
    if (row.watch === 'watched' && played !== true) continue;
    if (row.watch === 'resume' && (played === true || !((item.UserData?.PlaybackPositionTicks ?? 0) > 0))) continue;
    if (row.filter === 'released' && (release === undefined || release > now || item.LocationType === 'Virtual')) continue;
    if (row.filter === 'upcoming' && (release === undefined || release <= now)) continue;
    if (range && (release === undefined || release < range[0] || release >= range[1])) continue;
    if (genre && ![...(item.Genres ?? []), ...(item.Tags ?? [])].some(g => g.toLowerCase() === genre)) continue;
    if (row.minimumRating && !(typeof item.CommunityRating === 'number' && item.CommunityRating >= row.minimumRating)) continue;
    if (row.minimumReady && (ready.get(item.Id) ?? 0) < row.minimumReady) continue;
    out.push(item);
  }
  const number = (n?: number | null) => typeof n === 'number' && Number.isFinite(n) ? n : -Infinity;
  if (row.sort === 'release') out.sort((a,b) => number(date(b.PremiereDate)) - number(date(a.PremiereDate)));
  if (row.sort === 'soonest') out.sort((a,b) => (date(a.PremiereDate) ?? Infinity) - (date(b.PremiereDate) ?? Infinity));
  if (row.sort === 'added') out.sort((a,b) => number(date(b.DateCreated)) - number(date(a.DateCreated)));
  if (row.sort === 'rating') out.sort((a,b) => number(b.CommunityRating) - number(a.CommunityRating));
  if (row.sort === 'name') out.sort((a,b) => (a.SortName ?? a.Name ?? '').localeCompare(b.SortName ?? b.Name ?? ''));
  if (row.sort === 'ready') out.sort((a,b) => (ready.get(b.Id!) ?? 0) - (ready.get(a.Id!) ?? 0));
  return out.slice(0, row.limit);
}

/** Move within the chosen Home section; each row retains its stable identity. */
export function moveSmartRow(rows: SmartRow[], id: string, direction: -1 | 1): SmartRow[] {
  const from = rows.findIndex(row => row.id === id);
  if (from < 0) return rows;
  let to = from + direction;
  while (to >= 0 && to < rows.length && rows[to].placement !== rows[from].placement) to += direction;
  if (to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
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
