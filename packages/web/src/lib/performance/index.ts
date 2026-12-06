import { currentHost } from '@/lib/hosts';
import { settings, useSetting } from '@/lib/settings';
import { BackgroundQueue } from './queue';

export const background = new BackgroundQueue(() =>
  settings.performance.concurrency.read()
);
export const tvPerformance = () => !!currentHost().tv;

export function usePerformance() {
  const [rows, setRows] = useSetting(settings.performance.rows);
  const [artwork, setArtwork] = useSetting(settings.performance.artwork);
  const [concurrency, setConcurrency] = useSetting(
    settings.performance.concurrency
  );
  const [ratio, setRatio] = useSetting(settings.performance.ratio);
  const [effects, setEffects] = useSetting(settings.performance.effects);
  const [virtualize, setVirtualize] = useSetting(
    settings.performance.virtualize
  );
  const [focus, setFocus] = useSetting(settings.performance.focus);
  const [delay, setDelay] = useSetting(settings.performance.delay);
  const [adjacent, setAdjacent] = useSetting(settings.performance.adjacent);
  return {
    values: {
      rows,
      artwork,
      concurrency,
      ratio,
      effects,
      virtualize,
      focus,
      delay,
      adjacent,
    },
    setters: {
      rows: setRows,
      artwork: setArtwork,
      concurrency: setConcurrency,
      ratio: setRatio,
      effects: setEffects,
      virtualize: setVirtualize,
      focus: setFocus,
      delay: setDelay,
      adjacent: setAdjacent,
    },
  };
}
