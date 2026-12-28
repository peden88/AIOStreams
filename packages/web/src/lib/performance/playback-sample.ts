/** Only numeric readings for the most recent in-app video survive unmount. */
export interface PlaybackSample {
  source?: number;
  load?: number;
  loaded?: number;
  tracks?: number;
  videoDecoder?: number;
  audioDecoder?: number;
  subtitleSetup?: number;
  frame?: number;
  transition?: number;
  reusedStream?: boolean;
  episodeBytes?: number;
  episodeClockMs?: number;
  peakHeap?: number;
  stalls: number;
  stalledMs: number;
}
let recent: PlaybackSample | undefined;
export const playbackSample = () => recent;
export function clearPlaybackSample() { recent = undefined; }

export function playbackTrace(start: number, next = false) {
  const sample: PlaybackSample = { stalls: 0, stalledMs: 0 };
  let waitingAt: number | undefined;
  return {
    sample,
    publish() { recent = sample; },
    mark(key: 'source' | 'load' | 'loaded' | 'tracks' | 'frame', now: number) {
      sample[key] ??= Math.max(0, Math.round(now - start));
      if (key === 'frame' && next) sample.transition = sample.frame;
    },
    heap(bytes?: number) {
      if (bytes && bytes > 0) sample.peakHeap = Math.max(bytes, sample.peakHeap ?? 0);
    },
    waiting(active: boolean, now: number) {
      if (active && waitingAt === undefined) {
        waitingAt = now;
        sample.stalls++;
      } else if (!active && waitingAt !== undefined) {
        sample.stalledMs += Math.max(0, Math.round(now - waitingAt));
        waitingAt = undefined;
      }
    },
  };
}
export type PlaybackTrace = ReturnType<typeof playbackTrace>;
