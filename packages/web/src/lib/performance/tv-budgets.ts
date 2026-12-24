import React from 'react';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { playbackNow, subscribePlayback } from '@/lib/playback/session';
import { setDrawnBudget } from '@/lib/artwork/drawn';
import { suspendHomeArtwork } from '@/lib/artwork/shrink';
import { setSavedImageLimit } from '@/lib/cache/images';
import { background } from '@/lib/performance';
import { suspendHomeWork } from './home-idle';
import { artworkBudget, artworkPressure, type MemoryLevel } from './policy';

let pressure = false;
export const artworkConstrained = () => pressure;

export function useTvBudgets(adaptive: boolean, priority: boolean) {
  React.useLayoutEffect(() => {
    if (!adaptive && !priority) return;
    const root = document.documentElement;
    const bridge = adaptive ? appBridge() : undefined;
    const read = artworkPressure();
    let level: MemoryLevel = 'unknown';
    let previous: boolean | undefined;
    function apply(playing: boolean, reset = false) {
      const suspended = !reset && priority && playing;
      suspendHomeWork(suspended);
      suspendHomeArtwork(suspended);
      background.refresh();
      const useMemory = adaptive && !reset;
      pressure = useMemory && level === 'pressure';
      const budget = artworkBudget(useMemory ? level : 'normal', useMemory && playing);
      setDrawnBudget(budget.bytes);
      setSavedImageLimit(budget.urls, useMemory);
    }
    const unsubscribe = bridge?.subscribe(message => {
      if (message.type !== 'performance-memory') return;
      const next = read(message);
      if (next !== level) {
        level = next;
        // Only remember samples during playback. Avoid eviction on decoder startup.
        if (!previous) apply(false);
        else pressure = adaptive && level === 'pressure';
      }
    });
    function update() {
      const playing = document.hidden || !!playbackNow() || root.classList.contains('playing');
      if (previous === playing) return;
      previous = playing;
      // Suspend immediately, but do not trim artwork at playback entry.
      // The browsing monitor samples memory; this observer does not poll again.
      if (playing) {
        suspendHomeWork(priority);
        suspendHomeArtwork(priority);
        background.refresh();
      } else apply(false);
    }
    const stopPlayback = subscribePlayback(update);
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
      stopPlayback();
      unsubscribe?.();
      apply(false, true);
    };
  }, [adaptive, priority]);
}
