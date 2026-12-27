import React from 'react';
import { appBridge, ask } from '@/lib/hosts/shell/bridge';
import { settings } from '@/lib/settings';
import { memoryLevel } from './policy';
import { getMemory } from './resources';
import { playbackTrace, type PlaybackTrace } from './playback-sample';

export function androidTvPlayback() {
  const bridge = appBridge();
  return bridge?.platform === 'android' && bridge.tv === true;
}

let pressure: boolean | undefined;
export function lowPlaybackMemory() {
  return pressure ?? (getMemory().level === 'pressure');
}

/** The browsing monitor sleeps in playback. Reuse its bridge at a lower rate
 * after first frame. No frame polling, screen reads or persistent storage. */
export function usePlaybackMemory(started: boolean, trace?: PlaybackTrace) {
  React.useEffect(() => {
    const bridge = appBridge();
    if (!started || !bridge || !androidTvPlayback() ||
        (!trace && !settings.performance.adaptiveNext.read() &&
         !settings.performance.boundTrickplay.read())) return;
    const stop = bridge.subscribe(message => {
      if (message.type !== 'performance-memory') return;
      pressure = memoryLevel(message) === 'pressure';
      trace?.heap(message.heap);
    });
    const sample = () => {
      if (!document.hidden) bridge.send({ type: 'performance-memory' });
    };
    sample();
    let active = true;
    // One native sample after the first frame. No continuous stats overlay.
    if (trace) void ask({ type: 'player-stats' }, 'player-stats', { timeoutMs: 5000 })
      .then(({ stats }) => {
        if (!active || stats.engine !== 'exoplayer') return;
        const { videoInitMs, audioInitMs, subtitleSetupMs } = stats;
        if (typeof videoInitMs === 'number') trace.sample.videoDecoder ??= videoInitMs;
        if (typeof audioInitMs === 'number') trace.sample.audioDecoder ??= audioInitMs;
        if (typeof subtitleSetupMs === 'number') trace.sample.subtitleSetup ??= subtitleSetupMs;
      }).catch(() => {});
    const timer = setInterval(sample, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
      stop();
      pressure = undefined;
    };
  }, [started, trace]);
}

// A short-lived navigation marker. Never put item IDs or URLs in the sample.
let pending: { item: string; at: number; next: boolean } | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
export function notePlayRequest(item: string, next = false) {
  if (!androidTvPlayback() || !settings.performance.playbackMetrics.read()) return;
  clearTimeout(expiry);
  pending = { item, at: performance.now(), next };
  expiry = setTimeout(() => { pending = undefined; }, 120_000);
}

export function startPlaybackTrace(item: string) {
  if (!androidTvPlayback() || !settings.performance.playbackMetrics.read()) return;
  const request = pending?.item === item ? pending : undefined;
  return playbackTrace(request?.at ?? performance.now(), !!request?.next);
}

export function consumePlayRequest() {
  clearTimeout(expiry);
  pending = undefined;
}
