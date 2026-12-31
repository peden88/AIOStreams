import type { Playhead } from '../playback/playhead';

type BufferSample = Pick<Playhead, 'positionMs' | 'buffered'>;

/** Ignore cached islands beyond a gap. Native ranges are in timeline order. */
export function bufferedAhead({ positionMs, buffered }: BufferSample) {
  let end = positionMs;
  for (const range of buffered) {
    if (range.startMs <= end && range.endMs > end) end = range.endMs;
  }
  return Math.max(0, end - positionMs);
}

export type Preparation = 'none' | 'list' | 'open';

/** Hysteresis prevents repeatedly opening the same engine near a threshold. */
export function preparation(head: BufferSample, durationMs: number, rate: number,
  previous: Preparation, constrained: boolean): Preparation {
  if (!head.buffered.length) return 'list';
  const speed = Math.max(0.25, rate || 1);
  const ahead = bufferedAhead(head) / speed;
  const left = (durationMs - head.positionMs) / speed;
  const complete = left > 0 && ahead > 0 && ahead + 250 >= left;
  if (!complete && ahead < (previous === 'none' ? 5000 : 3000)) return 'none';
  if (constrained) return 'list';
  return complete || ahead >= (previous === 'open' ? 8000 : 15_000) ? 'open' : 'list';
}
