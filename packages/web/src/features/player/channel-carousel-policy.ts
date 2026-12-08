import type { BaseItemDto } from '@/lib/jellyfin/types';

/** Wrap the lineup without starting a stream. */
export function channelStep(index: number, sign: number, count: number) {
  return count > 0 ? ((index + sign) % count + count) % count : -1;
}

/** A bounded circular window, with the selected channel near the middle. */
export function carouselIndices(index: number, count: number, size = 5) {
  if (index < 0 || count < 1) return [];
  const length = Math.min(count, size);
  return Array.from({ length }, (_, n) =>
    channelStep(index, n - Math.floor(length / 2), count)
  );
}

/** Derive both programme slots from the already fetched EPG window. Ignore
 * malformed timings, old CurrentProgram snapshots, and non-chronological data. */
export function carouselProgrammeInfo(
  programmes: readonly BaseItemDto[],
  fallback: BaseItemDto | null | undefined,
  now: number
): { current?: BaseItemDto; next?: BaseItemDto; remainingMinutes?: number } {
  const start = (p: BaseItemDto) => Date.parse(p.StartDate ?? '');
  const end = (p: BaseItemDto) => Date.parse(p.EndDate ?? '');
  const valid = (p: BaseItemDto) => Number.isFinite(start(p)) && end(p) > start(p);
  const onNow = (p: BaseItemDto) => valid(p) && start(p) <= now && now < end(p);
  const current = programmes.find(onNow) ?? (fallback && onNow(fallback) ? fallback : undefined);
  const next = programmes.reduce<BaseItemDto | undefined>((earliest, p) =>
    valid(p) && start(p) > now && (!earliest || start(p) < start(earliest)) ? p : earliest, undefined);
  return { current, next, remainingMinutes: current ? Math.ceil((end(current) - now) / 60_000) : undefined };
}

/** Recent history records channels only after playback starts; ignore the
 * currently playing one even before the latest history write commits. */
export function lastDistinctChannel(recent: readonly string[], current: string): string | undefined {
  return recent.find(id => !!id && id !== current);
}
