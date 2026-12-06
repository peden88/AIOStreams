/** Optional, bounded capture; no titles, server addresses or query keys are stored. */
type Kind = 'catalog' | 'title' | 'seasons' | 'episodes';
interface Samples {
  id: number;
  until: number;
  frames: number[];
  requests: Record<Kind, number[]>;
  failures: Record<Kind, number>;
  peakRows: number;
}
let capture: Samples | undefined;
let serial = 0;
let frame = 0;

export function summary(values: readonly number[]) {
  if (!values.length) return { count: 0, p50Ms: null, p95Ms: null };
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p: number) => Math.round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] * 10) / 10;
  return { count: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

export function startCapture() {
  cancelAnimationFrame(frame);
  const current: Samples = {
    id: ++serial, until: performance.now() + 60_000, frames: [],
    requests: { catalog: [], title: [], seasons: [], episodes: [] },
    failures: { catalog: 0, title: 0, seasons: 0, episodes: 0 },
    peakRows: 0,
  };
  capture = current;
  let previous = 0;
  let checked = -Infinity;
  let browsing = false;
  const step = (now: number) => {
    if (capture !== current || now >= current.until) return;
    if (now - checked >= 500) {
      checked = now;
      const page = document.querySelector('[data-page]:not([inert])');
      browsing = !!page && page.getAttribute('data-page') !== 'settings';
      if (page && browsing && !document.hidden)
        current.peakRows = Math.max(current.peakRows, page.querySelectorAll('[data-ui=media-row]').length);
    }
    if (browsing && !document.hidden && !document.documentElement.classList.contains('playing')) {
      if (previous && current.frames.length < 10_000) current.frames.push(now - previous);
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
    framesOver33ms: capture.frames.filter((ms) => ms > 33.4).length,
    peakRows: capture.peakRows,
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
