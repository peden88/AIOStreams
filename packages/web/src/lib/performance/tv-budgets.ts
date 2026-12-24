import React from 'react';
import { appBridge } from '@/lib/hosts/shell/bridge';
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
    let timer: ReturnType<typeof setInterval> | undefined;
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
      if (next !== level) { level = next; apply(!!previous); }
    });
    const sample = () => bridge?.send({ type: 'performance-memory' });
    function update() {
      const playing = document.hidden || root.classList.contains('playing');
      if (previous === playing) return;
      previous = playing;
      clearInterval(timer);
      apply(playing);
      if (bridge && !document.hidden) {
        sample();
        if (!playing) timer = setInterval(sample, 10_000);
      }
    }
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
      clearInterval(timer);
      unsubscribe?.();
      apply(false, true);
    };
  }, [adaptive, priority]);
}
