import type { BaseItemDto } from './types';

interface Release {
  numberRange?: { minNumber?: number; size?: number };
  date?: string;
  timeIsApproximate?: boolean;
}
interface Entry {
  anilistUrl?: string | null;
  malUrl?: string | null;
  releaseSchedules?: { nodes?: { releaseState?: { nextRelease?: Release | null } | null }[] };
}

function externalId(value: string | null | undefined, pattern: RegExp) {
  return typeof value === 'string' ? pattern.exec(value)?.[1] : undefined;
}

export function liveChartTime(item: BaseItemDto, season: BaseItemDto | undefined, nodes: readonly Entry[], now: number) {
  if (!season || !item.SeasonId || season.Id !== item.SeasonId || season.IndexNumber !== item.ParentIndexNumber ||
      !(item.ParentIndexNumber! > 0) || !Number.isInteger(item.IndexNumber) || !(item.IndexNumber! > 0)) return;
  const day = Math.floor(Date.parse(item.PremiereDate ?? '') / 86400000);
  if (!Number.isFinite(day)) return;
  const matches = nodes.filter(node => {
    if (!node) return false;
    const pairs = [
      [season.ProviderIds?.AniList, externalId(node.anilistUrl, /^https?:\/\/(?:www\.)?anilist\.co\/anime\/(\d+)(?:[/?#]|$)/i)],
      [season.ProviderIds?.MyAnimeList, externalId(node.malUrl, /^https?:\/\/(?:www\.)?myanimelist\.net\/anime\/(\d+)(?:[/?#]|$)/i)],
    ].filter(([ours, theirs]) => ours && theirs);
    return pairs.length > 0 && pairs.every(([ours, theirs]) => ours === theirs);
  });
  if (matches.length !== 1 || !Array.isArray(matches[0].releaseSchedules?.nodes)) return;
  let earliest = Infinity;
  for (const schedule of matches[0].releaseSchedules.nodes) {
    const release = schedule?.releaseState?.nextRelease;
    if (release?.timeIsApproximate !== false || release.numberRange?.size !== 1 ||
        release.numberRange.minNumber !== item.IndexNumber || typeof release.date !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(release.date)) continue;
    const time = Date.parse(release.date);
    if (Number.isFinite(time)) earliest = Math.min(earliest, time);
  }
  if (earliest > now && Math.floor(earliest / 86400000) === day) return earliest;
}

// Community schema: Metro420yt/livechart.me-api, graphql/schema.graphql.
// Titles find candidates. Only season-specific provider IDs establish identity.
const query = `query($term: String!) {
  anime(term: $term) { nodes { anilistUrl malUrl releaseSchedules { nodes {
    releaseState { nextRelease { date timeIsApproximate numberRange { minNumber size } } }
  } } } }
}`;

let queue = Promise.resolve();
let pauseUntil = 0;
export function loadLiveChart(term: string, signal: AbortSignal): Promise<Entry[]> {
  const task = queue.then(async () => {
    if (signal.aborted) throw new Error('Cancelled');
    if (Date.now() < pauseUntil) return [];
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 8000);
    try {
      const response = await fetch('https://www.livechart.me/graphql', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: { term } }),
      });
      if (!response.ok) {
        const retry = Number(response.headers.get('Retry-After'));
        pauseUntil = Date.now() + Math.max(30 * 60, Number.isFinite(retry) ? retry : 0) * 1000;
        return [];
      }
      const body = await response.json();
      if (body?.errors?.length || !Array.isArray(body?.data?.anime?.nodes)) throw new Error('Invalid LiveChart schedule');
      return body.data.anime.nodes as Entry[];
    } catch (error) {
      if (signal.aborted) throw error;
      pauseUntil = Date.now() + 30 * 60_000;
      return [];
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  });
  queue = task.then(() => {}, () => {});
  return task;
}
