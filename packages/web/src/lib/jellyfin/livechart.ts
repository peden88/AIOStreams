import type { BaseItemDto } from './types';

export const DEFAULT_LIVECHART_URL = 'https://livechart.peden88.stream/schedule.json';
interface Entry {
  anilistId: number | null;
  malId: number | null;
  mappedEpisode: number;
  airingAt: number;
  releaseKind: 'broadcast' | 'streaming';
}
interface Feed {
  schemaVersion: 2;
  source: 'livechart';
  stale: false;
  fetchedAt: number;
  expiresAt: number;
  events: Entry[];
}
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
export function parseLiveChart(body: unknown, now: number): Feed | undefined {
  if (!body || typeof body !== 'object') return;
  const f = body as Feed;
  if (f.schemaVersion !== 2 || f.source !== 'livechart' || f.stale !== false ||
      !positive(f.fetchedAt) || !positive(f.expiresAt) || f.fetchedAt * 1000 > now + 300000 ||
      f.expiresAt * 1000 <= now || f.expiresAt <= f.fetchedAt ||
      !Array.isArray(f.events) || f.events.length > 5000) return;
  if (!f.events.every(e => e && (e.anilistId === null || positive(e.anilistId)) &&
      (e.malId === null || positive(e.malId)) && (e.anilistId !== null || e.malId !== null) &&
      positive(e.mappedEpisode) && positive(e.airingAt) && e.airingAt <= f.expiresAt &&
      (e.releaseKind === 'broadcast' || e.releaseKind === 'streaming'))) return;
  return f;
}
export function liveChartTime(item: BaseItemDto, season: BaseItemDto | undefined, feed: Feed | undefined, now: number) {
  if (!feed || feed.expiresAt * 1000 <= now || !season || !item.SeasonId ||
      season.Id !== item.SeasonId || season.IndexNumber !== item.ParentIndexNumber ||
      !(item.ParentIndexNumber! > 0) || !positive(item.IndexNumber)) return;
  const day = Math.floor(Date.parse(item.PremiereDate ?? '') / 86400000);
  if (!Number.isFinite(day)) return;
  const matches = feed.events.filter(e => {
    const pairs = [[season.ProviderIds?.AniList, e.anilistId], [season.ProviderIds?.MyAnimeList, e.malId]]
      .filter(([ours, theirs]) => ours && theirs);
    return pairs.length > 0 && pairs.every(([ours, theirs]) => String(ours) === String(theirs)) &&
      e.mappedEpisode === item.IndexNumber;
  });
  if (matches.length !== 1) return;
  const time = matches[0].airingAt * 1000;
  if (time > now && Math.floor(time / 86400000) === day) return time;
}
export function liveChartUrl(value: string | undefined): string | undefined {
  try {
    const url = new URL(value?.trim() || DEFAULT_LIVECHART_URL);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.hash) return url.href;
  } catch { /* invalid configuration */ }
}
const pending = new Map<string, Promise<Feed | undefined>>();
const memory = new Map<string, { feed: Feed; saved: number }>();
const cooldown = new Map<string, number>();
export function loadLiveChart(url: string): Promise<Feed | undefined> {
  const existing = pending.get(url);
  if (existing) return existing;
  const now = Date.now();
  const key = 'aiostreams-livechart-feed:' + url;
  let cached = memory.get(url);
  if (!cached) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || 'null');
      const feed = parseLiveChart(raw?.feed, now);
      if (feed && typeof raw.saved === 'number' && raw.saved <= now) cached = { feed, saved: raw.saved };
    } catch { /* storage unavailable */ }
  }
  const valid = cached && parseLiveChart(cached.feed, now);
  if (valid && now - cached!.saved < 60 * 60_000) return Promise.resolve(valid);
  if ((cooldown.get(url) ?? 0) > now) return Promise.resolve(valid || undefined);
  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal, redirect: 'error' });
      if (!response.ok) throw new Error('LiveChart unavailable');
      const raw = await response.text();
      if (raw.length > 2_000_000) throw new Error('LiveChart feed too large');
      const feed = parseLiveChart(JSON.parse(raw), Date.now());
      if (!feed) throw new Error('Invalid LiveChart feed');
      const record = { feed, saved: Date.now() };
      memory.set(url, record);
      try { localStorage.setItem(key, JSON.stringify(record)); } catch { /* storage unavailable */ }
      return feed;
    } catch {
      cooldown.set(url, Date.now() + 15 * 60_000);
      return cached && parseLiveChart(cached.feed, Date.now());
    } finally { clearTimeout(timer); pending.delete(url); }
  })();
  pending.set(url, task);
  return task;
}
