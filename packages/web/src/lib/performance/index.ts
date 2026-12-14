import { currentHost } from '@/lib/hosts';
import { settings, useSetting } from '@/lib/settings';
import { homeMoving } from './home-idle';
import { BackgroundQueue } from './queue';
import { getLimits, subscribeResources } from './resources';

let startupHold = false;
let startupTimer: ReturnType<typeof setTimeout> | undefined;
export const background = new BackgroundQueue(
  () => startupHold || homeMoving() ? 0 : getLimits().concurrency,
  () => getLimits().pending
);
subscribeResources(() => background.refresh());
/** Only speculative work waits; foreground catalogue queries and playback do not. */
export function deferStartupBackground() {
  if (currentHost().name !== 'android-app' || !currentHost().tv) return;
  startupHold = true;
  clearTimeout(startupTimer);
  startupTimer = setTimeout(() => { startupHold = false; background.refresh(); }, 1500);
}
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
  const [cacheMb, setCacheMb] = useSetting(settings.performance.cacheMb);
  const [renderMargin, setRenderMargin] = useSetting(settings.performance.renderMargin);
  const [homeTitles, setHomeTitles] = useSetting(settings.performance.homeTitles);
  const [fastNavigation, setFastNavigation] = useSetting(settings.performance.fastNavigation);
  const [compactRows, setCompactRows] = useSetting(settings.performance.compactRows);
  const [progressiveDetails, setProgressiveDetails] = useSetting(settings.performance.progressiveDetails);
  const [predictiveTitles, setPredictiveTitles] = useSetting(settings.performance.predictiveTitles);
  const [metadataMinutes, setMetadataMinutes] = useSetting(settings.performance.metadataMinutes);
  const [adaptive, setAdaptive] = useSetting(settings.performance.adaptive);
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
      cacheMb, renderMargin, homeTitles,
      fastNavigation, compactRows, progressiveDetails, predictiveTitles, metadataMinutes, adaptive,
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
      cacheMb: setCacheMb, renderMargin: setRenderMargin, homeTitles: setHomeTitles,
      fastNavigation: setFastNavigation, compactRows: setCompactRows, progressiveDetails: setProgressiveDetails,
      predictiveTitles: setPredictiveTitles, metadataMinutes: setMetadataMinutes, adaptive: setAdaptive,
    },
  };
}
