import React from 'react';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { memoryLevel } from './policy';
import { getMemory } from './resources';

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
export function usePlaybackMemory(started: boolean) {
  React.useEffect(() => {
    const bridge = appBridge();
    if (!started || !bridge || !androidTvPlayback()) return;
    const stop = bridge.subscribe(message => {
      if (message.type !== 'performance-memory') return;
      pressure = memoryLevel(message) === 'pressure';
    });
    const sample = () => {
      if (!document.hidden) bridge.send({ type: 'performance-memory' });
    };
    sample();
    const timer = setInterval(sample, 15_000);
    return () => {
      clearInterval(timer);
      stop();
      pressure = undefined;
    };
  }, [started]);
}
