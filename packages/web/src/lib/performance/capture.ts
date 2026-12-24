/** Optional, bounded capture; no titles, server addresses or query keys are stored. */
type Kind = 'catalog' | 'title' | 'seasons' | 'episodes';
interface Samples {
  id: number;
  until: number;
  frames: number[];
  motion: { X: number[]; Y: number[] };
  glide?: { axis: 'X'|'Y'; until: number };
  requests: Record<Kind, number[]>;
  failures: Record<Kind, number>;
  hits: number; lookups: number; peakArtwork: number;
  peakRows: number;
  peakElements: number;
  interactions: Record<InteractionKind, number[]>;
  cacheHits: Record<RenderKind, number>;
  longTasks: number[];
}
type RenderKind = 'title' | 'episodes';
type InteractionKind = RenderKind | 'focus';
let capture: Samples | undefined;
let renderStart: Partial<Record<InteractionKind, { at: number; wall: number; id: number }>> = {};
let longObserver: PerformanceObserver | undefined;
let stopVisibility: (() => void) | undefined;
let captureTimer: ReturnType<typeof setTimeout> | undefined;

export function beginRender(kind: InteractionKind) {
  if (!capture || performance.now() >= capture.until) return;
  if (kind === 'title') delete renderStart.episodes;
  renderStart[kind] = { at: performance.now(), wall: Date.now(), id: capture.id };
}
export function recordRendered(kind: InteractionKind, updatedAt?: number) {
  const current = capture;
  const start = renderStart[kind];
  delete renderStart[kind];
  if (!current || !start || start.id !== current.id || performance.now() - start.at > 15_000) return;
  requestAnimationFrame((now) => {
    if (capture !== current || now >= current.until) return;
    if (current.interactions[kind].length >= 1000) return;
    current.interactions[kind].push(Math.max(0, now - start.at));
    if (kind !== 'focus' && updatedAt !== undefined && updatedAt > 0 && updatedAt < start.wall) current.cacheHits[kind]++;
  });
}
export const recordFocusMove = () => recordRendered('focus');
let serial = 0;
let frame = 0;

export function slowFrameShare(values: readonly number[]) {
  const valid = values.filter(ms => Number.isFinite(ms) && ms > 0);
  return valid.length ? Math.round(valid.filter(ms => ms > 33.4).length / valid.length * 1000) / 10 : null;
}

export function summary(values: readonly number[]) {
  if (!values.length) return { count: 0, p50Ms: null, p95Ms: null };
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p: number) => Math.round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] * 10) / 10;
  return { count: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

export function recordGlide(axis: 'X'|'Y', duration: number) {
  if (!capture) return;
  const now = performance.now();
  if (now < capture.until) capture.glide = {axis,until:now+duration};
}

export function recordArtwork(hit: boolean, outstanding: number) {
  if (!capture || performance.now() >= capture.until) return;
  capture.lookups++;
  if (hit) capture.hits++;
  capture.peakArtwork = Math.max(capture.peakArtwork, outstanding);
}

export function stopCapture() {
  cancelAnimationFrame(frame);
  longObserver?.disconnect();
  clearTimeout(captureTimer);
  stopVisibility?.();
  stopVisibility = undefined;
  if (capture) capture.until = performance.now();
}

export function startCapture() {
  cancelAnimationFrame(frame);
  longObserver?.disconnect();
  clearTimeout(captureTimer);
  stopVisibility?.();
  renderStart = {};
  const current: Samples = {
    id: ++serial, until: performance.now() + 60_000, frames: [], motion:{X:[], Y:[]},
    requests: { catalog: [], title: [], seasons: [], episodes: [] },
    failures: { catalog: 0, title: 0, seasons: 0, episodes: 0 },
    hits: 0, lookups: 0, peakArtwork: 0,
    peakRows: 0, peakElements: 0,
    interactions: { focus: [], title: [], episodes: [] },
    cacheHits: { title: 0, episodes: 0 }, longTasks: [],
  };
  capture = current;
  // Optional API: unsupported WebViews still provide frame and request stats.
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    longObserver = new PerformanceObserver((list) => {
      if (capture !== current || document.hidden || document.documentElement.classList.contains('playing')) return;
      if (!document.querySelector('[data-page]:not([inert]):not([data-page=settings])')) return;
      for (const entry of list.getEntries()) {
        if (entry.startTime < current.until && current.longTasks.length < 1000) current.longTasks.push(entry.duration);
      }
    });
    longObserver.observe({ entryTypes: ['longtask'] });
  }
  let previous = 0;
  let checked = -Infinity;
  let browsing = false;
  const resetClock = () => {
    previous = 0;
    checked = -Infinity;
    current.glide = undefined;
  };
  document.addEventListener('visibilitychange', resetClock);
  stopVisibility = () => document.removeEventListener('visibilitychange', resetClock);
  captureTimer = setTimeout(() => {
    longObserver?.disconnect();
    stopVisibility?.();
    stopVisibility = undefined;
  }, 60_000);
  const step = (now: number) => {
    if (capture !== current || now >= current.until) return;
    if (now - checked >= 500) {
      checked = now;
      const page = document.querySelector('[data-page]:not([inert])');
      browsing = !!page && page.getAttribute('data-page') !== 'settings';
      if (page && browsing && !document.hidden) {
        current.peakRows = Math.max(current.peakRows, page.querySelectorAll('[data-ui=media-row]').length);
        current.peakElements = Math.max(current.peakElements, page.getElementsByTagName?.('*')?.length ?? 0);
      }
    }
    if (browsing && !document.hidden && !document.documentElement.classList.contains('playing')) {
      if (previous && current.frames.length < 10_000) {
        const elapsed = now - previous;
        current.frames.push(elapsed);
        if (current.glide && previous < current.glide.until)
          current.motion[current.glide.axis].push(elapsed);
      }
      previous = now;
    } else previous = 0;
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

export function captureStats() {
  if (!capture) return null;
  return {
    active: performance.now() < capture.until,
    secondsRemaining: Math.max(0, Math.ceil((capture.until - performance.now()) / 1000)),
    frameIntervals: summary(capture.frames),
    horizontalGlides: summary(capture.motion.X),
    verticalGlides: summary(capture.motion.Y),
    framesOver33ms: capture.frames.filter((ms) => ms > 33.4).length,
    slowFrameShare: slowFrameShare(capture.frames),
    peakArtwork: capture.peakArtwork,
    artworkHits: capture.hits,
    artworkLookups: capture.lookups,
    peakRows: capture.peakRows,
    peakElements: capture.peakElements,
    focusToFrame: summary(capture.interactions.focus),
    titleToFrame: summary(capture.interactions.title),
    episodesToFrame: summary(capture.interactions.episodes),
    cachedFirstRenders: { ...capture.cacheHits },
    longTasks: summary(capture.longTasks),
    catalog: summary(capture.requests.catalog),
    title: summary(capture.requests.title),
    seasons: summary(capture.requests.seasons),
    episodes: summary(capture.requests.episodes),
    failures: { ...capture.failures },
  };
}

/** Measure actual query-function latency (not cache lookup or end-to-end page time). */
export function measureRequest<T>(kind: Kind, work: () => Promise<T>): Promise<T> {
  const current = capture;
  if (!current || performance.now() >= current.until) return work();
  const start = performance.now();
  const note = (failed: boolean) => {
    if (capture !== current || performance.now() >= current.until) return;
    if (failed) current.failures[kind]++;
    else if (current.requests[kind].length < 1000)
      current.requests[kind].push(performance.now() - start);
  };
  return work().then(
    (data) => { note(false); return data; },
    (error: unknown) => { note(true); throw error; }
  );
}
