import { artworkFrameBudget } from './render-pass.ts';
/** Keep low-priority work out of overlapping compositor scroll animations. */
let movingUntil = 0;
export const noteCatalogMotion = (duration: number) => {
  movingUntil = Math.max(movingUntil, performance.now() + duration);
};
export const catalogMoving = () => performance.now() < movingUntil;

/** A continuous held key must not retain offscreen rows without a bound. */
export function afterCatalogMotion(work: () => void, maxWait = 750) {
  const deadline = performance.now() + maxWait;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    const now = performance.now();
    const wait = Math.min(movingUntil, deadline) - now;
    if (wait <= 0) work();
    else timer = setTimeout(check, wait);
  };
  check();
  return () => clearTimeout(timer);
}

interface Artwork {
  work(): void;
  priority(): boolean;
  budget: number;
}
const artwork = new Set<Artwork>();
let frame = 0;
function flush() {
  frame = 0;
  if (!artwork.size) return;
  // Promotion can change between frames. Only keep ordinary jobs that can
  // fit this frame, even when a large shelf arrives at once.
  const urgent: Artwork[] = [];
  const ordinary: Artwork[] = [];
  let budget = Infinity;
  for (const job of artwork) {
    budget = Math.min(budget, Math.max(1, job.budget));
    if (job.priority()) urgent.push(job);
    else if (ordinary.length < budget) ordinary.push(job);
  }
  const lean = typeof document !== 'undefined' &&
    document.documentElement.dataset.host === 'android-app' && document.documentElement.hasAttribute('data-tv');
  if (lean) budget = artworkFrameBudget(budget, catalogMoving());
  for (const job of urgent) if (artwork.delete(job)) job.work();
  for (let i = 0; i < ordinary.length && i + urgent.length < budget; i++) {
    const job = ordinary[i];
    if (artwork.delete(job)) job.work();
  }
  if (artwork.size && !frame) frame = requestAnimationFrame(flush);
}

/** Publish resolved images in small bursts, with the focused card first. */
export function paceArtwork(work: () => void, priority: () => boolean, budget: number) {
  if (priority()) { work(); return () => {}; }
  const job = { work, priority, budget };
  artwork.add(job);
  if (!frame) frame = requestAnimationFrame(flush);
  return () => {
    artwork.delete(job);
    if (!artwork.size && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}
