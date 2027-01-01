import type { BaseItemDto } from './types';

export interface Airing { mediaId: number; episode: number; airingAt: number }

export function animeSeasonId(item: BaseItemDto, season?: BaseItemDto) {
  if (!season || !item.SeasonId || item.SeasonId !== season.Id ||
      item.ParentIndexNumber !== season.IndexNumber || !(season.IndexNumber! > 0) ||
      !Number.isInteger(item.IndexNumber) || !(item.IndexNumber! > 0)) return;
  const raw = Object.entries(season.ProviderIds ?? {}).find(([k]) => k.toLowerCase() === 'anilist')?.[1];
  if (raw && /^[1-9]\d*$/.test(raw) && Number(raw) <= 2147483647) return Number(raw);
}

export function matchedAirtime(item: BaseItemDto, season: BaseItemDto | undefined, rows: readonly Airing[], now: number) {
  const id = animeSeasonId(item, season);
  if (!id || !item.PremiereDate) return;
  const day = Math.floor(Date.parse(item.PremiereDate) / 86400000);
  const match = rows.find(r => r.mediaId === id && r.episode === item.IndexNumber &&
    r.airingAt * 1000 > now && Math.floor(r.airingAt / 86400) === day);
  return match && match.airingAt * 1000;
}

const query = `query($ids:[Int], $episodes:[Int], $start:Int, $end:Int, $page:Int) {
  Page(page:$page, perPage:50) {
    pageInfo { hasNextPage }
    airingSchedules(mediaId_in:$ids, episode_in:$episodes, airingAt_greater:$start, airingAt_lesser:$end) {
      mediaId episode airingAt
    }
  }
}`;

let retryAfter = 0;
export async function loadAirtimes(ids: number[], episodes: number[], start: number, end: number, signal: AbortSignal) {
  const rows: Airing[] = [];
  for (let page = 1; ; page++) {
    if (Date.now() < retryAfter) throw new Error('AniList rate limit');
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST', credentials: 'omit', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { ids, episodes, start, end, page } }),
    });
    if (response.status === 429) retryAfter = Date.now() + (Number(response.headers.get('Retry-After')) || 60) * 1000;
    if (!response.ok) throw new Error('AniList schedule unavailable');
    const body = await response.json();
    const result = body.data?.Page;
    if (body.errors?.length || !Array.isArray(result?.airingSchedules)) throw new Error('Invalid AniList schedule');
    rows.push(...result.airingSchedules.filter((r: Airing | null) => r && Number.isInteger(r.airingAt)));
    if (!result.pageInfo?.hasNextPage) return rows;
  }
}
