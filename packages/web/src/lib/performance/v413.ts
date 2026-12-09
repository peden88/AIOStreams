/** Preview gain is separate from the user's saved movie/TV volume. */
export const TRAILER_VOLUME_STEPS = Array.from({ length: 21 }, (_, index) => index * 5);
export function previewVolume(normal: number, percent: number) {
  const base = Number.isFinite(normal) ? Math.max(0, normal) : 1;
  const gain = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 25;
  return base * gain / 100;
}

/** Only an already advancing clock can be diagnosed as frozen. Never use
 * elapsed wall time alone after resuming, seeking or switching channels. */
export interface LiveClockSample {
  position: number;
  at: number;
  lastAdvance: number;
  advancing: boolean;
}
export function liveClockSample(previous: LiveClockSample | undefined, position: number, at: number): LiveClockSample {
  if (!previous || !Number.isFinite(position) || !Number.isFinite(at) ||
      at <= previous.at || at - previous.at > 3500 || position < previous.position - 250)
    return { position, at, lastAdvance: at, advancing: false };
  if (position > previous.position + 1)
    return { position, at, lastAdvance: at, advancing: true };
  return { ...previous, position, at };
}
export function liveClockFrozen(sample: LiveClockSample) {
  return sample.advancing && sample.at - sample.lastAdvance >= 10_000;
}
