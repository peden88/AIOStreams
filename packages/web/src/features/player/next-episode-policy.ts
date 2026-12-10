/** Pure continuation policy: metadata candidates are not playback sources. */
type Candidate = { Id?: string | null; Type?: string | null; aiostreams?: { bingeGroup?: string | null } };
export type ContinuationDecision<T> =
  | { kind: 'play'; source: T }
  | { kind: 'unavailable' }
  | { kind: 'selection-required' };

export function continuationDecision<T extends Candidate>(
  candidates: readonly T[], bingeGroup: string | null | undefined, fallbackFirst: boolean
): ContinuationDecision<T> {
  const sources = candidates.filter(s => !!s.Id && s.Type !== 'Placeholder');
  if (!sources.length) return { kind: 'unavailable' };
  const same = bingeGroup ? sources.find(s => s.aiostreams?.bingeGroup === bingeGroup) : undefined;
  const source = same ?? (sources.length === 1 || fallbackFirst ? sources[0] : undefined);
  return source ? { kind: 'play', source } : { kind: 'selection-required' };
}

/** Don't strand a completed episode on an unbounded availability lookup. */
export function withAvailabilityDeadline<T>(request: Promise<T>, ms = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Next episode availability timed out')), ms);
    request.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

/** Next transport controls must never promise a future episode. A date offset
 * has already been applied by the episode metadata layer. Explicit episode
 * selections and existing local downloads retain their separate behaviour. */
export function continuationEligible(item: {
  Id?: string | null; Type?: string | null; PremiereDate?: string | null;
  LocationType?: string | null;
}, now = Date.now()): boolean {
  if (!item.Id || item.LocationType === 'Virtual') return false;
  const release = Date.parse(item.PremiereDate ?? '');
  return item.Type !== 'Episode' || !Number.isFinite(release) || release <= now;
}

export type EpisodeAvailability = 'upcoming' | 'unavailable' | 'unverified' |
  'awaiting-sources' | 'temporarily-failed' | 'available';

export function episodeAvailability<T extends Candidate>(
  item: Parameters<typeof continuationEligible>[0] | null,
  result: { status: 'pending' | 'success' | 'error'; sources: readonly T[] },
  now = Date.now()
): EpisodeAvailability {
  if (!item?.Id) return 'unavailable';
  const date = Date.parse(item.PremiereDate ?? '');
  if (item.Type === 'Episode' && Number.isFinite(date) && date > now) return 'upcoming';
  if (!continuationEligible(item, now)) return 'unavailable';
  if (result.status === 'error') return 'temporarily-failed';
  if (result.status !== 'success') return 'unverified';
  return continuationDecision(result.sources, undefined, true).kind === 'play'
    ? 'available' : 'awaiting-sources';
}

/** Explicit selection can show an empty picker; Next transport cannot. */
export function continuationShowsPicker(
  decision: ContinuationDecision<Candidate>, automatic: boolean, explicitSelection: boolean
): boolean {
  return !automatic && (decision.kind === 'selection-required' ||
    (explicitSelection && decision.kind === 'unavailable'));
}
