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
